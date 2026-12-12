import { DatabaseSync } from 'node:sqlite';
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { appointment } from './turno.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function createPilot({ path, key, invite, line, send, transcribe, now = Date.now }) {
  if (!/^[a-f0-9]{64}$/i.test(key) || !line) throw new Error('Missing pilot configuration');
  const secret = Buffer.from(key, 'hex');
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS pilot (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT, output TEXT, tries INTEGER DEFAULT 0, retry INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS chat_jobs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT, output TEXT, tries INTEGER DEFAULT 0, retry INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS claimed (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS audio_calls (id TEXT PRIMARY KEY, day TEXT NOT NULL);`);
  function seal(data) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', secret, nonce);
    const encoded = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
    return Buffer.concat([nonce,cipher.getAuthTag(),encoded]).toString('base64');
  }
  function open(encoded) {
    const bytes = Buffer.from(encoded, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0,12));
    cipher.setAuthTag(bytes.subarray(12,28));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString());
  }
  const chatKey = chat => createHmac('sha256',secret).update('chat:'+chat).digest('hex');
  function state(owner) {
    const row = db.prepare('SELECT data FROM sessions WHERE id=?').get(owner);
    return row && open(row.data);
  }
  function save(data) {
    db.prepare('INSERT OR REPLACE INTO sessions VALUES (?,?)').run(chatKey(data.chat),seal(data));
  }
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result=work(); db.exec('COMMIT'); return result; }
    catch(error) { db.exec('ROLLBACK'); throw error; }
  }
  if (db.prepare('PRAGMA user_version').get().user_version === 0) {
    transaction(()=>{
      const legacy=db.prepare('SELECT data FROM pilot WHERE id=1').get();
      if (legacy) {
        const old=open(legacy.data);
        save(old);
        const owner=chatKey(old.chat);
        db.prepare('INSERT INTO chat_jobs SELECT id,?,payload,output,tries,retry FROM jobs').run(owner);
        db.exec('UPDATE jobs SET payload=NULL,output=NULL WHERE payload IS NOT NULL OR output IS NOT NULL');
        if (invite) db.prepare('INSERT OR IGNORE INTO claimed VALUES (?,?,0)').run(hash(invite.toUpperCase()),owner);
      }
      db.exec('PRAGMA user_version=1');
    });
  }
  db.exec('CREATE INDEX IF NOT EXISTS active_jobs ON chat_jobs(owner) WHERE payload IS NOT NULL OR output IS NOT NULL');
  const signature = stamp => createHmac('sha256',secret).update('join:'+stamp).digest('hex').slice(0,20).toUpperCase();
  function issueInvite() {
    const expires = Math.floor(now()/1000) + 86400;
    const stamp = expires.toString(36).toUpperCase()+'-'+randomBytes(8).toString('hex').toUpperCase();
    return stamp+'-'+signature(stamp);
  }
  function claim(code,owner) {
    let expires=0;
    if (!invite || code !== invite.toUpperCase()) {
      const match=/^([A-Z0-9]{6,8})-([A-F0-9]{16})-([A-F0-9]{20})$/.exec(code);
      if (!match || signature(match[1]+'-'+match[2])!==match[3]) return false;
      expires=parseInt(match[1],36);
      if (expires<=Math.floor(now()/1000)) return false;
    }
    db.prepare('DELETE FROM claimed WHERE expires>0 AND expires<=?').run(Math.floor(now()/1000));
    const id=hash(code);
    db.prepare('INSERT OR IGNORE INTO claimed VALUES (?,?,?)').run(id,owner,expires);
    return db.prepare('SELECT owner FROM claimed WHERE id=?').get(id)?.owner===owner;
  }
  const localDay = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});
  function reserveAudio(id) {
    const day=localDay.format(now());
    const reserved=db.prepare('INSERT OR IGNORE INTO audio_calls SELECT ?,? WHERE (SELECT count(*) FROM audio_calls WHERE day=?) < 50').run(id,day,day);
    return reserved.changes===1;
  }
  function accept(event) {
    const d = event?.data;
    if (event?.event_type !== 'message.received' || d?.direction !== 'inbound' ||
        d.chat?.is_group !== false || d.chat?.owner_handle?.handle !== line ||
        d.service !== 'iMessage' || d.sender_handle?.is_me !== false ||
        !uuid.test(d.id) || !uuid.test(d.chat?.id) || !Array.isArray(d.parts)) return;
    const text = d.parts.filter(p=>p.type === 'text' && typeof p.value === 'string').map(p=>p.value).join(' ').trim().slice(0,2000);
    const media = d.parts.find(p=>p.type === 'media' && (p.mime_type?.startsWith('audio/') || p.content_type?.startsWith('audio/') || /\.(caf|m4a|wav|mp3|ogg|aac)(?:[?#]|$)/i.test(p.filename || p.url || '')));
    const owner=chatKey(d.chat.id), id=hash(d.id);
    const start=/^START(?:\s+(\S+))?$/i.exec(text);
    transaction(()=>{
      if (db.prepare('SELECT 1 FROM chat_jobs WHERE id=?').get(id)) return;
      const who=state(owner);
      if (!who && !start) return;
      const valid = !start?.[1] || claim(start[1].toUpperCase(),owner);
      if (!valid) {
        const reply='Ese código venció o ya se usó en otro chat. Mandá START para comenzar desde este iMessage.';
        db.prepare('INSERT INTO chat_jobs (id,owner,output) VALUES (?,?,?)').run(id,owner,seal({chat:d.chat.id,replies:[reply]}));
        return;
      }
      if (!who) save({chat:d.chat.id,conversation:null,mode:'audio'});
      const input={text:start ? 'START' : text,media: !start && media ? {url:media.url,id:media.attachment_id || media.id} : null};
      db.prepare('INSERT INTO chat_jobs(id,owner,payload) VALUES (?,?,?)').run(id,owner,seal(input));
    });
  }
  let busy=false;
  async function drain() {
    if (busy) return;
    busy=true;
    try {
      const job=db.prepare(`SELECT j.* FROM chat_jobs j WHERE (j.payload IS NOT NULL OR j.output IS NOT NULL) AND j.retry<=?
        AND NOT EXISTS (SELECT 1 FROM chat_jobs prior WHERE prior.owner=j.owner AND prior.rowid<j.rowid AND (prior.payload IS NOT NULL OR prior.output IS NOT NULL))
        ORDER BY j.rowid LIMIT 1`).get(now());
      if (!job) return;
      const who=state(job.owner);
      let output=job.output && open(job.output);
      if (!output) {
        const input=open(job.payload);
        let text=input.text;
        let notice;
        if (input.media) {
          if (who.mode==='texto') notice='Elegiste usar texto. Para volver a mandar audios, respondé AUDIO.';
          else if (!reserveAudio(job.id)) notice='Hoy ya se reservaron los intentos de audio disponibles, o este audio ya se procesó. Podés continuar por texto.';
          else {
            try { text=await transcribe(input.media); } catch { text=''; }
            if (!text) notice='No pude interpretar ese audio. Probá con un audio más corto o escribí tu pedido.';
          }
        }
        const cmd=text?.trim().toUpperCase();
        const prompt='Contame qué turno querés cambiar y cuándo podés ir. Para ensayar con un ejemplo, escribí PRUEBA.';
        if (!notice && cmd==='START') {
          notice=who.conversation ? 'Ya tenés MIMO en este chat. Podés seguir con tu pedido o escribir AJUSTES.' :
            '¡Te doy la bienvenida a MIMO! '+prompt+' Podés escribir o mandar un audio de hasta dos minutos. OpenAI transcribe los audios. Vos revisás cada pedido. Para cambiar tus preferencias, escribí AJUSTES.';
        } else if (!notice && cmd==='AJUSTES') {
          notice='Estás usando '+(who.mode==='texto' ? 'sólo texto' : 'audio y texto')+'. Respondé TEXTO o AUDIO para cambiar. CONEXIONES muestra los accesos disponibles. OLVIDAR borra el borrador y restablece tus preferencias. LISTO vuelve a tu pedido.';
        } else if (!notice && cmd==='CONEXIONES') {
          notice='iMessage está conectado a este chat. Para compartir un pedido, elegís el contacto al reenviarlo en Mensajes. Correo, calendario y navegador personal todavía están en preparación. Podés hacer tu primera prueba acá: escribí PRUEBA.';
        } else if (!notice && cmd==='OLVIDAR') {
          who.mode='texto';
          who.conversation=null;
          notice='Borré el borrador actual y dejé tu chat en modo texto. Podés empezar un pedido nuevo o responder AUDIO para usar voz.';
        } else if (!notice && ['AUDIO','TEXTO','LISTO'].includes(cmd)) {
          if (cmd!=='LISTO') who.mode=cmd.toLowerCase();
          notice='Listo. '+(who.conversation?.draft ? 'Tu borrador sigue disponible. Podés revisarlo con CAMBIAR.' : prompt);
        }
        if (!who.conversation) who.conversation={stage:'request',draft:''};
        const sample=cmd==='PRUEBA';
        const step=notice ? {state:who.conversation,reply:notice} :
          appointment(sample ? {stage:'request'} : who.conversation,sample ? 'Tengo turno el martes. Sólo puedo ir el jueves después de las cuatro.' : text);
        output={chat:who.chat,replies:[(sample ? 'Ensayo con datos ficticios.\n\n' : '')+step.reply]};
        if (!notice && step.state?.stage==='office' && who.conversation.stage==='review') output.replies.push(step.state.draft);
        db.exec('BEGIN IMMEDIATE');
        try {
          save({...who,conversation:step.state});
          db.prepare('UPDATE chat_jobs SET payload=NULL,output=? WHERE id=?').run(seal(output),job.id);
          db.exec('COMMIT');
        } catch(e) {db.exec('ROLLBACK');throw e;}
      }
      try {
        // A pre-upgrade outbox entry stores only its replies.
        if (Array.isArray(output)) output={chat:who.chat,replies:output};
        for (const [i, reply] of output.replies.entries()) await send(output.chat,reply,job.id+'-'+i);
        db.prepare('UPDATE chat_jobs SET output=NULL WHERE id=?').run(job.id);
      } catch {
        db.prepare('UPDATE chat_jobs SET tries=tries+1,retry=? WHERE id=?').run(now()+Math.min(300000,2000*2**Math.min(job.tries,8)),job.id);
      }
    } finally {busy=false;}
  }
  const interval=setInterval(()=>{drain().catch(()=>{});},750);
  interval.unref();
  return {issueInvite,accept,drain,close(){clearInterval(interval);db.close();}};
}
