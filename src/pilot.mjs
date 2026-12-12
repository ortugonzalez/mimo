import { DatabaseSync } from 'node:sqlite';
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chatTurn } from './chat-menu.mjs';
import { googleConnections } from './google.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function createPilot({ path, key, invite, line, send, prepareVoice, sendVoice, transcribe, now = Date.now, googleConfig, googleRequest }) {
  if (!/^[a-f0-9]{64}$/i.test(key) || !line) throw new Error('Missing pilot configuration');
  const secret = Buffer.from(key, 'hex');
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS pilot (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT, output TEXT, tries INTEGER DEFAULT 0, retry INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS chat_jobs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, payload TEXT, output TEXT, tries INTEGER DEFAULT 0, retry INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS claimed (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS voice_delivery (id TEXT PRIMARY KEY, status TEXT NOT NULL);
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
  const google=googleConnections({db,seal,open,now,config:googleConfig,request:googleRequest,ownsBrowser});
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
  function browserProof(code) {
    return createHmac('sha256',secret).update('browser:'+code).digest('hex');
  }
  function ownsBrowser(owner,cookie) {
    if (typeof cookie!=='string' || cookie.length>160) return false;
    const [code,proof]=cookie.split('.');
    if (!code || proof!==browserProof(code)) return false;
    return !!db.prepare('SELECT 1 FROM claimed WHERE id=? AND owner=? AND expires>?').get(hash(code),owner,Math.floor(now()/1000));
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
          if (who.mode==='texto' && who.replyFormat && who.screen!=='replyChoice') notice='Elegiste usar texto como entrada. Para volver a mandar audios, respondé ACTIVAR MICRÓFONO.';
          else if (!reserveAudio(job.id)) notice='Hoy ya se reservaron los intentos de audio disponibles, o este audio ya se procesó. Podés continuar por texto.';
          else {
            try { text=await transcribe(input.media); } catch { text=''; }
            if (!text) notice='No pude interpretar ese audio. Probá con un audio más corto o escribí tu pedido.';
          }
        }
        const step=await chatTurn(who,text,google,job.owner,notice);
        output={chat:who.chat,replies:step.replies,format:step.format || who.replyFormat || 'both',copyDraft:step.copyDraft};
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
        for (const [i, reply] of output.replies.entries()) {
          const id=job.id+'-'+i;
          const voice=output.format==='audio' || output.format==='both';
          const needsText=!voice || output.format==='both' || /https?:\/\//i.test(reply) || (output.copyDraft && i===1);
          if (needsText) await send(output.chat,reply,id);
          if (!voice) continue;
          const status=db.prepare('SELECT status FROM voice_delivery WHERE id=?').get(id)?.status;
          if (status==='sent') continue;
          if (!status && prepareVoice && sendVoice) {
            try {
              const attachment=await prepareVoice(reply);
              // Linq does not guarantee idempotency for native voice memos.
              db.prepare("INSERT INTO voice_delivery VALUES (?,'attempted')").run(id);
              await sendVoice(output.chat,attachment);
              db.prepare("UPDATE voice_delivery SET status='sent' WHERE id=?").run(id);
              continue;
            } catch {
              // Offer the text below if we cannot confirm voice delivery.
            }
          }
          if (!needsText) await send(output.chat,'No pude confirmar el audio. '+reply,id+'-fallback');
        }
        db.prepare('UPDATE chat_jobs SET output=NULL WHERE id=?').run(job.id);
      } catch {
        db.prepare('UPDATE chat_jobs SET tries=tries+1,retry=? WHERE id=?').run(now()+Math.min(300000,2000*2**Math.min(job.tries,8)),job.id);
      }
    } finally {busy=false;}
  }
  const interval=setInterval(()=>{drain().catch(()=>{});},750);
  interval.unref();
  return {issueInvite,browserProof,accept,drain,googleAuthorize:google.authorize,googleCallback:google.callback,close(){clearInterval(interval);db.close();}};
}
