import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPilot } from '../src/pilot.mjs';
import { spokenText } from '../src/speech.mjs';

const voice=[{type:'media',mime_type:'audio/mp4'}];
const line='sample';
function event(chat,value) {
  return {event_type:'message.received',data:{id:randomUUID(),direction:'inbound',service:'iMessage',sender_handle:{is_me:false},
    chat:{id:chat,is_group:false,owner_handle:{handle:line}},parts:typeof value==='string'?[{type:'text',value}]:value}};
}
function setup(t,fail=false) {
  const out=[];
  let transcript='audio';
  const pilot=createPilot({path:':memory:',key:'aa'.repeat(32),line,transcribe:async()=>transcript,
    prepareVoice:async text=>text,
    sendVoice:async(chat,text)=>{if (fail) throw Error('unavailable');out.push({kind:'voice',chat,text});},
    send:async(chat,text)=>out.push({kind:'text',chat,text})});
  t.after(()=>pilot.close());
  async function deliver(e) {
    const start=out.length;
    pilot.accept(e);await pilot.drain();return out.slice(start);
  }
  return {deliver,say:(chat,text)=>deliver(event(chat,text)),dictate:text=>{transcript=text;}};
}
test('spoken onboarding, isolated preferences, accessible preview, review and forwardable copy',async t=>{
  const {say,deliver,dictate}=setup(t), a=randomUUID(), b=randomUUID();
  assert.deepEqual((await say(a,'START')).map(x=>x.kind),['text','voice']);
  assert.match((await say(a,'Quiero escribirle a Ana'))[0].text,/audio.*texto/);
  dictate('Audio, audio.');
  assert.deepEqual((await say(a,voice)).map(x=>x.kind),['voice']);
  await say(b,'START');
  assert.deepEqual((await say(b,'dos')).map(x=>x.kind),['text']);
  dictate('Quiero escribirle a mi hija.');
  assert.match((await say(a,voice))[0].text,/mi hija.*Qué querés decirle/);
  dictate('¿Me acompañás al banco el jueves?');
  const e=event(a,voice),preview=await deliver(e);
  assert.equal(preview[0].kind,'voice');assert.match(preview[0].text,/banco.*confirmar/);
  assert.deepEqual(await deliver(e),[]);
  dictate('cambiar');await say(a,voice);
  dictate('Mejor vamos el viernes.');await say(a,voice);
  dictate('uno');
  const ready=await say(a,voice);
  assert.ok(ready.some(x=>x.kind==='text' && x.text==='Mejor vamos el viernes.'));
  assert.match(ready[0].text,/Reenviar/);
  assert.equal((await say(b,'MENÚ'))[0].kind,'text');
  await say(a,'cambiar formato');
  assert.equal((await say(a,'prefiero texto'))[0].kind,'text');
  await say(a,'leeme esto');
  assert.deepEqual(await say(a,'Nos vemos el lunes.'),[{kind:'voice',chat:a,text:'Nos vemos el lunes.'}]);
  assert.equal((await say(a,'MENÚ'))[0].kind,'text');
});
test('a voice delivery failure preserves the answer as text; private authorization links are never narrated',async t=>{
  const {say}=setup(t,true), chat=randomUUID();
  await say(chat,'START');
  const fallback=await say(chat,'1');
  assert.equal(fallback[0].kind,'text');
  assert.match(fallback[0].text,/No pude confirmar el audio/);
  assert.doesNotMatch(spokenText('Abrí https://example.org/?secret=test para continuar'),/secret|example/);
});
test('Linux runtime renders a playable Spanish MP3 and delivers through a private upload and native voice memo', {skip:process.platform!=='linux'}, async t=>{
  const {adapters}=await import('../src/linq.mjs');
  const {execFileSync,spawnSync}=await import('node:child_process');
  assert.match(execFileSync('espeak-ng',['--voices=es'],{encoding:'utf8'}),/\bes\b/);
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,options});
    return String(url).endsWith('/attachments') ? Response.json({attachment_id:'sample',upload_url:'https://files.example/upload',required_headers:{'Content-Type':'audio/mpeg'}}) : new Response(null,{status:204});
  });
  const linq=adapters('sample-key','');
  const attachment=await linq.prepareVoice('¿Cómo querés que te responda?');
  await linq.sendVoice('sample-chat',attachment);
  assert.equal(calls.length,3);
  const bytes=calls[1].options.body;
  assert.equal(JSON.parse(calls[0].options.body).size_bytes,bytes.length);
  assert.ok(bytes.length>1000);
  assert.deepEqual(calls[1].options.headers,{'Content-Type':'audio/mpeg'});
  const decoded=spawnSync('ffmpeg',['-v','error','-i','pipe:0','-f','null','-'],{input:bytes});
  assert.equal(decoded.status,0);
  assert.match(calls[2].url,/\/chats\/sample-chat\/voicememo$/);
  assert.deepEqual(JSON.parse(calls[2].options.body),{attachment_id:'sample'});
});
