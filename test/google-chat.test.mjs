import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPilot } from '../src/pilot.mjs';
import { createPreparationServer } from '../src/server.mjs';
import { services } from '../src/google.mjs';

function fixture(t,granted=[services.calendario]) {
  const line='+12025550100', sent=[], calls=[];
  let stamp=Date.UTC(2026,11,12), failRefresh=false;
  const config={id:'test.apps.example',secret:'test-client',origin:'https://mimo.example'};
  const pilot=createPilot({path:':memory:',key:'ab'.repeat(32),line,now:()=>stamp,googleConfig:config,
    send:async(chat,text)=>sent.push({chat,text}),transcribe:async()=> 'opción tres',
    googleRequest:async(raw,options)=>{
      const url=new URL(raw);calls.push({url,options});
      if (url.pathname==='/token') {
        if (failRefresh) return Response.json({error:'invalid_grant'},{status:400});
        return Response.json({refresh_token:'example-refresh',access_token:'example-access',expires_in:3600,scope:granted.join(' ')});
      }
      if (url.pathname.endsWith('userinfo')) return Response.json({sub:'fake-user',email:'demo@example.com',email_verified:true});
      if (url.pathname.endsWith('/events')) return Response.json({items:[{summary:'Ejemplo',start:{date:'2027-01-01'}}]});
      if (url.pathname.endsWith('/labels/INBOX')) return Response.json({messagesUnread:7});
      if (url.pathname.endsWith('/people:searchContacts')) return Response.json({results:url.searchParams.get('query')==='Ana'?[{person:{names:[{displayName:'Ana Ejemplo'}]}}]:[]});
      if (url.pathname==='/revoke') return Response.json({});
      throw new Error('Unexpected request');
    }});
  t.after(()=>pilot.close());
  async function say(chat,text) {
    const parts=typeof text==='string'?[{type:'text',value:text}]:text;
    pilot.accept({event_type:'message.received',data:{id:randomUUID(),direction:'inbound',service:'iMessage',sender_handle:{is_me:false},chat:{id:chat,is_group:false,owner_handle:{handle:line}},parts}});
    await pilot.drain();return sent.at(-1).text;
  }
  const a=randomUUID(),b=randomUUID();
  const paramsFrom=reply=>new URL(pilot.googleAuthorize(new URL(reply).pathname.split('/').pop())).searchParams;
  return {a,b,pilot,line,calls,say,paramsFrom,advance(ms){stamp+=ms;},expire(){failRefresh=true;}};
}
test('Google reads stay scoped, expired access has a recovery, cancelling invalidates its handoff',async t=>{
  const {a,pilot,say,paramsFrom,advance,expire}=fixture(t,Object.values(services));
  await say(a,'START');await say(a,'texto');
  const first=paramsFrom(await say(a,'permiso todos'));
  await say(a,'CANCELAR');
  await assert.rejects(pilot.googleCallback(new URLSearchParams({state:first.get('state'),code:'test'})));
  const params=paramsFrom(await say(a,'permiso todos'));
  const receipt=await pilot.googleCallback(new URLSearchParams({state:params.get('state'),code:'test'}));
  await say(a,'VINCULAR '+receipt.confirm);
  assert.match(await say(a,'correo'),/7 mensajes sin leer/);
  await say(a,'3');
  assert.match(await say(a,'Ana'),/Ana Ejemplo/);
  advance(3600001);expire();
  assert.match(await say(a,'calendario'),/permiso de Google venció/);
  assert.match(await say(a,'conexiones'),/permiso venció/i);
});
test('interactive menus start Google consent, verify chat ownership and scope, consult and revoke',async t=>{
  const {a,b,pilot,say,paramsFrom,calls}=fixture(t);
  assert.match(await say(a,'START'),/Cómo querés que te responda/);
  assert.match(await say(a,'texto'),/Querés conectar Google/);
  await say(b,'START');await say(b,'texto');
  assert.match(await say(a,'no gracias'),/3 · Mis conexiones/);
  assert.match(await say(a,[{type:'media',mime_type:'audio/m4a'}]),/Querés conectar Google/);
  const link=await say(a,'sí');
  assert.match(link,/^https:\/\/mimo\.example\/conectar\/[\w-]{43}$/);
  const params=paramsFrom(link);
  assert.equal(params.get('code_challenge_method'),'S256');
  assert.equal(params.get('redirect_uri'),'https://mimo.example/oauth/google/callback');
  assert.ok(Object.values(services).every(s=>params.get('scope').split(' ').includes(s)));
  const callback=new URLSearchParams({code:'example',state:params.get('state')});
  const receipt=await pilot.googleCallback(callback);
  await assert.rejects(pilot.googleCallback(callback));
  assert.deepEqual(receipt.enabled,['calendario']);
  assert.match(await say(b,'VINCULAR '+receipt.confirm),/otro chat/);
  assert.match(await say(a,'VINCULAR '+receipt.confirm),/Permisos activos: calendario/);
  assert.match(await say(a,'2'),/próximo evento: Ejemplo/);
  assert.match(await say(a,'5'),/Sí, desconectar/);
  assert.match(await say(a,'2'),/sigue activa/);
  await say(a,'desconectar google');
  assert.match(await say(a,'1'),/confirmó la revocación/);
  assert.equal(calls.filter(x=>x.url.pathname==='/revoke').length,1);
  assert.match(await say(a,'mis conexiones'),/Querés conectar Google/);
});
test('expired, cancelled or superseded links never become active accounts; menus preserve a draft',async t=>{
  const {a,pilot,say,paramsFrom,advance,calls}=fixture(t);
  await say(a,'START');await say(a,'texto');
  await say(a,'Tengo turno el viernes y sólo puedo ir el lunes.');
  const first=paramsFrom(await say(a,'quiero conectar mi agenda'));
  const second=paramsFrom(await say(a,'conectar mi calendario'));
  await assert.rejects(pilot.googleCallback(new URLSearchParams({state:first.get('state'),code:'old'})));
  await assert.rejects(pilot.googleCallback(new URLSearchParams({state:second.get('state'),error:'access_denied'})));
  const third=paramsFrom(await say(a,'conectar correo'));
  advance(600001);
  await assert.rejects(pilot.googleCallback(new URLSearchParams({code:'late',state:third.get('state')})));
  assert.equal(calls.length,0);
  await say(a,'MENÚ');assert.match(await say(a,'1'),/viernes/);
});
test('callback only returns a chat confirmation after the OAuth exchange, unclaimed grants stay inactive',async t=>{
  const {a,pilot,say,paramsFrom,line}=fixture(t);
  await say(a,'START');await say(a,'texto');
  const params=paramsFrom(await say(a,'conectar calendario'));
  const server=createPreparationServer({pilot,phone:line});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  t.after(()=>new Promise(ok=>server.close(ok)));
  const base='http://127.0.0.1:'+server.address().port+'/oauth/google/callback';
  assert.equal((await fetch(base+'?state=bad&code=test')).status,400);
  const result=await fetch(base+'?state='+params.get('state')+'&code=test');
  const html=await result.text();
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.match(html,/Volver a iMessage/);
  assert.match(html,/body=VINCULAR%20/);
  assert.doesNotMatch(html,/example-refresh|example-access|test-client/);
  assert.match(await say(a,'conexiones'),/Querés conectar Google/);
});
test('opening Google from the phone that sent START connects the selected service without a second chat message',async t=>{
  const {pilot,line,a,b,say}=fixture(t);
  const server=createPreparationServer({pilot,phone:line});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  t.after(()=>new Promise(ok=>server.close(ok)));
  const base='http://127.0.0.1:'+server.address().port;
  const landing=await fetch(base);
  const cookie=landing.headers.get('set-cookie').split(';')[0];
  const html=await landing.text();
  const start=new URL(html.match(/class="imessage" href="([^"]+)"/)[1]).searchParams.get('body');
  await say(a,start);
  assert.match(await say(a,'texto'),/Querés conectar Google/);
  async function grant(chat,browserCookie) {
    const link=await say(chat,'sí');
    const redirect=await fetch(base+new URL(link).pathname,{redirect:'manual'});
    assert.equal(redirect.status,302);
    const url=new URL(redirect.headers.get('location'));
    assert.equal(url.origin,'https://accounts.google.com');
    return fetch(base+'/oauth/google/callback?code=test&state='+url.searchParams.get('state'),{headers:{cookie:browserCookie}});
  }
  await say(b,'START');await say(b,'texto');
  const other=await grant(b,cookie);
  assert.match(await other.text(),/body=VINCULAR/);
  const success=await grant(a,cookie);
  const receipt=await success.text();
  assert.match(receipt,/Google conectado/);assert.doesNotMatch(receipt,/VINCULAR/);
  assert.match(await say(a,'calendario'),/próximo evento: Ejemplo/);
  assert.match(await say(b,'conexiones'),/Querés conectar Google/);
});
