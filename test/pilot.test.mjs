import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPilot } from '../src/pilot.mjs';

test('only the invited inbound chat can transcribe, review and prepare a response once', async()=>{
  const sent=[], line='test-line', chat=randomUUID();
  let audioCount=0;
  const pilot=createPilot({path:':memory:',key:'ab'.repeat(32),invite:'TEST1234',line,
    send:async(chat,text,id)=>sent.push({chat,text,id}),
    transcribe:async()=>{audioCount++;return 'Tengo turno el martes. Sólo puedo el jueves.';}});
  function event(text,chatId=chat) {
    return {event_type:'message.received',data:{id:randomUUID(),direction:'inbound',service:'iMessage',
      sender_handle:{is_me:false},chat:{id:chatId,is_group:false,owner_handle:{handle:line}},parts:[{type:'text',value:text}]}};
  }
  const receive=async e=>{pilot.accept(e);await pilot.drain();};
  try {
    await receive(event('hola'));assert.equal(sent.length,0);
    await receive(event('START TEST1234'));assert.match(sent.at(-1).text,/audio/);
    await receive(event('texto'));
    const audio=event('');audio.data.parts=[{type:'media',mime_type:'audio/mp4',url:'https://cdn.linqapp.com/example.m4a'}];
    await receive({...audio,data:{...audio.data,chat:{...audio.data.chat,id:randomUUID()}}});assert.equal(audioCount,0);
    await receive(audio);await receive(audio);assert.equal(audioCount,1);assert.match(sent.at(-1).text,/jueves/);
    await receive(event('CAMBIAR'));await receive(event('¿Me pueden ofrecer el viernes?'));
    const yes=event('CONFIRMAR');await receive(yes);await receive(yes);
    assert.equal(sent.at(-1).text,'¿Me pueden ofrecer el viernes?');
    await receive(event('Podemos el viernes a las 16.'));assert.match(sent.at(-1).text,/qué querés preguntar/);
    await receive(event('Me sirve el viernes a las 16.'));assert.match(sent.at(-1).text,/CONFIRMAR/);
    await receive(event('CANCELAR'));assert.match(sent.at(-1).text,/Cancelé/);
    assert.equal(new Set(sent.map(x=>x.id)).size,sent.length);assert.ok(sent.every(x=>x.chat===chat));
  } finally {pilot.close();}
});
