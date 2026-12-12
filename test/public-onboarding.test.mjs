import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPilot } from '../src/pilot.mjs';
import { createPreparationServer } from '../src/server.mjs';

const key = '3c'.repeat(32);
const line = '+12025550100';
const voice = [{ type:'media', mime_type:'audio/m4a', url:'https://cdn.linqapp.com/example.m4a' }];
function input(chat, content) {
  return { event_type:'message.received', data:{id:randomUUID(), direction:'inbound', service:'iMessage',
    chat:{ id:chat, is_group:false, owner_handle:{handle:line} }, sender_handle:{is_me:false},
    parts:typeof content === 'string' ? [{type:'text',value:content}] : content } };
}
function setup(t, overrides={}) {
  const sent=[];
  const pilot=createPilot({path:':memory:',line,key,send:async(chat,text)=>sent.push({chat,text}),transcribe:async()=>'Un turno.',...overrides});
  t.after(()=>pilot.close());
  return {pilot,sent,async receive(chat,content){pilot.accept(input(chat,content));await pilot.drain();return sent.at(-1)?.text;}};
}

test('landing pre-fills independent codes, start claims them only for the initiating chat, drafts stay separate',async t=>{
  let clock=Date.UTC(2026,11,12);
  const {pilot,receive,sent}=setup(t,{now:()=>clock});
  const server=createPreparationServer({phone:line,pilot});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  t.after(()=>new Promise(ok=>server.close(ok)));
  async function landing() {
    const res=await fetch('http://127.0.0.1:'+server.address().port);
    assert.match(res.headers.get('cache-control'),/no-store/);
    const html=await res.text();
    const url=new URL(html.match(/class="imessage" href="([^"]+)"/)[1]);
    assert.equal(url.protocol,'sms:');assert.equal(url.pathname,line);
    return url.searchParams.get('body');
  }
  const first=await landing(), second=await landing(), stale=await landing();
  assert.match(first,/^START \S+$/);assert.notEqual(first,second);
  const a=randomUUID(), b=randomUUID();
  assert.match(await receive(a,first),/bienvenida/);
  assert.match(await receive(b,first),/ya se usó/);
  assert.match(await receive(b,second),/bienvenida/);
  await receive(a,'texto');await receive(b,'texto');
  await receive(a,'Tengo turno el martes. Sólo puedo ir el jueves.');
  await receive(b,'PRUEBA');
  await receive(b,'CAMBIAR');
  await receive(b,'Sólo puedo el domingo.');
  await receive(a,first);
  await receive(a,'CONFIRMAR');
  assert.match(sent.at(-1).text,/jueves/);
  assert.equal(sent.at(-1).chat,a);
  await receive(b,'CONFIRMAR');
  assert.equal(sent.at(-1).text,'Sólo puedo el domingo.');
  clock+=86400001;
  assert.match(await receive(randomUUID(),stale),/venció/);
  assert.match(await receive(randomUUID(),'START'),/bienvenida/);
});

test('text mode, duplicate deliveries and a global 50-attempt audio budget across two chats',async t=>{
  let clock=Date.UTC(2026,11,12,23); let calls=0;
  const {pilot,receive}=setup(t,{now:()=>clock,transcribe:async()=>{calls++;return 'Cambiar turno';}});
  const a=randomUUID(), b=randomUUID();
  await receive(a,'START');await receive(b,'START');
  await receive(a,'TEXTO');await receive(b,'texto');
  await receive(a,'desactivar micrófono');
  assert.match(await receive(a,voice),/Elegiste usar texto/);assert.equal(calls,0);
  await receive(a,'activar micrófono');
  const same=input(a,voice);pilot.accept(same);await pilot.drain();pilot.accept(same);await pilot.drain();
  assert.equal(calls,1);
  for(let i=0;i<49;i++) await receive(i%2?a:b,voice);
  assert.match(await receive(b,voice),/continuar por texto/);
  assert.equal(calls,50);
  assert.match(await receive(a,'PRUEBA'),/Ensayo/);
  clock=Date.UTC(2026,11,13,3);
  await receive(b,voice);assert.equal(calls,51);
});

test('migrates the original encrypted chat, pending replies and legacy email invitation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mimo-migration-'));
  t.after(()=>rmdirSync(dir));
  const path=join(dir,'mimo.sqlite');
  const original=randomUUID();
  function seal(data) {
    const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
    const bytes=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64');
  }
  const old=new DatabaseSync(path);
  old.exec('CREATE TABLE pilot(id INTEGER PRIMARY KEY,data TEXT);CREATE TABLE jobs(id TEXT PRIMARY KEY,payload TEXT,output TEXT,tries INTEGER,retry INTEGER)');
  old.prepare('INSERT INTO pilot VALUES(1,?)').run(seal({chat:original,conversation:{stage:'review',draft:'Viernes'}}));
  old.prepare("INSERT INTO jobs VALUES('legacy',NULL,?,0,0)").run(seal(['Respuesta previa']));
  old.close();
  const sent=[];
  const pilot=createPilot({path,key,line,invite:'legacy',send:async(chat,text)=>sent.push({chat,text})});
  try {
    await pilot.drain();assert.deepEqual(sent.at(-1),{chat:original,text:'Respuesta previa'});
    pilot.accept(input(randomUUID(),'START legacy'));await pilot.drain();assert.match(sent.at(-1).text,/ya se usó/);
    pilot.accept(input(original,'MENÚ'));await pilot.drain();assert.match(sent.at(-1).text,/Cómo querés que te responda/);
    pilot.accept(input(original,'texto'));await pilot.drain();
    pilot.accept(input(original,'CONFIRMAR'));await pilot.drain();assert.deepEqual(sent.at(-1),{chat:original,text:'Viernes'});
  } finally {pilot.close();rmSync(path);}
});
