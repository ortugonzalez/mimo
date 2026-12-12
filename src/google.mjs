import { createHash, randomBytes } from 'node:crypto';

export const services = {
  correo: 'https://www.googleapis.com/auth/gmail.metadata',
  calendario: 'https://www.googleapis.com/auth/calendar.events.readonly',
  contactos: 'https://www.googleapis.com/auth/contacts.readonly'
};
const hash = value => createHash('sha256').update(value).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const lifetime = 10 * 60_000;
const callbackPath = '/oauth/google/callback';
const safeText = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,120);

export function googleConnections({db,seal,open,now,config={},request=fetch,ownsBrowser=()=>false}) {
  db.exec(`CREATE TABLE IF NOT EXISTS google_links(owner TEXT PRIMARY KEY, ticket TEXT UNIQUE, expires INTEGER, data TEXT);
    CREATE TABLE IF NOT EXISTS google_accounts(owner TEXT PRIMARY KEY, data TEXT NOT NULL);`);
  const ready = Boolean(config.id && config.secret && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(config.origin || ''));
  const redirect = config.origin + callbackPath;
  const account = owner => {
    const row=db.prepare('SELECT data FROM google_accounts WHERE owner=?').get(owner);
    return row && open(row.data);
  };
  const save = (owner,value) => db.prepare('INSERT OR REPLACE INTO google_accounts VALUES(?,?)').run(owner,seal(value));
  const clearLinks = () => db.prepare('DELETE FROM google_links WHERE expires<=?').run(now());
  const cancel = owner => db.prepare('DELETE FROM google_links WHERE owner=?').run(owner);
  const form = body => ({method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)});
  async function json(url,options={}) {
    const res=await request(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)});
    const data=await res.json();
    if (!res.ok) {
      const error=new Error('Google request failed');
      error.expired=data.error==='invalid_grant' || res.status===401;
      throw error;
    }
    return data;
  }
  function status(owner) {
    const a=account(owner);
    if (!a) return {ready,enabled:[]};
    return {ready,email:a.email,enabled:a.expired ? [] : a.enabled,expired:Boolean(a.expired)};
  }
  function start(owner,selected) {
    if (!ready) return 'Google todavía no está configurado en este servidor. Podés seguir preparando tu pedido por iMessage.';
    clearLinks();
    const a=account(owner);
    const enabled=[...new Set([...(a?.enabled || []),...selected])];
    const state=random(), verifier=random();
    db.prepare('INSERT OR REPLACE INTO google_links VALUES(?,?,?,?)').run(owner,hash(state),now()+lifetime,seal({stage:'authorize',verifier,enabled}));
    return config.origin+'/conectar/'+state;
  }
  function authorize(state) {
    if (!ready || !/^[\w-]{43}$/.test(state)) return null;
    const row=db.prepare('SELECT data FROM google_links WHERE ticket=? AND expires>?').get(hash(state),now());
    if (!row) return null;
    const {stage,enabled,verifier}=open(row.data);
    if (stage!=='authorize') return null;
    const params=new URLSearchParams({client_id:config.id,redirect_uri:redirect,response_type:'code',state,
      scope:['openid','email',...enabled.map(s=>services[s])].join(' '),access_type:'offline',prompt:'consent',enable_granular_consent:'true',
      code_challenge:hash(verifier),code_challenge_method:'S256'});
    return 'https://accounts.google.com/o/oauth2/v2/auth?'+params;
  }
  async function callback(params,browser) {
    clearLinks();
    const state=params.get('state');
    if (!ready || !state) throw new Error('Invalid state');
    const row=db.prepare('SELECT * FROM google_links WHERE ticket=?').get(hash(state));
    if (!row) throw new Error('Expired link');
    const flow=open(row.data);
    if (flow.stage!=='authorize') throw new Error('Invalid stage');
    // Replace the browser nonce before any await. Another attempt can supersede this one.
    const marker=random();
    db.prepare('UPDATE google_links SET ticket=? WHERE owner=?').run(marker,row.owner);
    if (params.get('error')==='access_denied') throw new Error('Access denied');
    if (params.get('error') || !params.get('code')) throw new Error('No grant');
    const tokens=await json('https://oauth2.googleapis.com/token',form({code:params.get('code'),grant_type:'authorization_code',
      client_id:config.id,client_secret:config.secret,redirect_uri:redirect,code_verifier:flow.verifier}));
    const user=await json('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});
    if (!user.email_verified || !user.email || !user.sub) throw new Error('Incomplete identity');
    const a=account(row.owner);
    if (a && a.sub!==user.sub) throw new Error('Account mismatch');
    const refresh=tokens.refresh_token || (a?.sub===user.sub && a.refresh);
    if (!refresh) throw new Error('Incomplete identity');
    const scopes=String(tokens.scope||'').split(' ');
    const enabled=flow.enabled.filter(s=>scopes.includes(services[s]));
    if (!enabled.length) throw new Error('No service authorized');
    const confirm=random();
    const data={stage:'confirm',account:{sub:user.sub,email:user.email,enabled,refresh,
      access:tokens.access_token,expires:now()+Number(tokens.expires_in)*1000}};
    const result=db.prepare('UPDATE google_links SET ticket=?,expires=?,data=? WHERE owner=? AND ticket=? AND expires>?')
      .run(hash(confirm),now()+lifetime,seal(data),row.owner,marker,now());
    if (!result.changes) throw new Error('Request superseded');
    if (ownsBrowser(row.owner,browser)) {
      finish(row.owner,confirm);
      return {connected:true,email:user.email,enabled};
    }
    return {confirm,email:user.email,enabled};
  }
  function finish(owner,ticket) {
    clearLinks();
    const row=db.prepare('SELECT * FROM google_links WHERE owner=? AND ticket=?').get(owner,hash(ticket));
    if (!row) return 'Este enlace venció o pertenece a otro chat. Volvé a Mis conexiones para generar uno.';
    const flow=open(row.data);
    if (flow.stage!=='confirm') return 'Primero completá el permiso en Google.';
    save(owner,flow.account);
    db.prepare('DELETE FROM google_links WHERE owner=?').run(owner);
    return 'Google conectado a este chat: '+flow.account.email+'. Podés consultar '+flow.account.enabled.join(', ')+'.';
  }
  async function revoke(owner) {
    const a=account(owner);
    db.prepare('DELETE FROM google_links WHERE owner=?').run(owner);
    if (!a) return 'Este chat ya está desconectado.';
    db.prepare('DELETE FROM google_accounts WHERE owner=?').run(owner);
    try {
      const res=await request('https://oauth2.googleapis.com/revoke',{...form({token:a.refresh}),redirect:'error',signal:AbortSignal.timeout(8000)});
      if (res.ok) return 'Desconecté Google y Google confirmó la revocación de los permisos de MIMO.';
    } catch {}
    return 'Borré el acceso de este chat. Google no confirmó la revocación. Podés retirar el permiso en https://myaccount.google.com/connections';
  }
  async function consult(owner,service,query='') {
    const a=account(owner);
    if (!a || a.expired || !a.enabled.includes(service)) return 'Para consultar '+service+', elegí Google en Mis conexiones y autorizá ese servicio.';
    try {
      if (!a.access || a.expires < now()+60000) {
        const token=await json('https://oauth2.googleapis.com/token',form({grant_type:'refresh_token',refresh_token:a.refresh,client_id:config.id,client_secret:config.secret}));
        a.access=token.access_token; a.expires=now()+Number(token.expires_in)*1000;
        save(owner,a);
      }
      const options={headers:{Authorization:'Bearer '+a.access}};
      if (service==='correo') {
        const inbox=await json('https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX?fields=messagesUnread',options);
        return 'Tenés '+(inbox.messagesUnread||0)+' mensajes sin leer en Recibidos.';
      }
      if (service==='calendario') {
        const params=new URLSearchParams({timeMin:new Date(now()).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'1',fields:'items(summary,start),timeZone'});
        const calendar=await json('https://www.googleapis.com/calendar/v3/calendars/primary/events?'+params,options);
        const event=calendar.items?.[0];
        if (!event) return 'No encontré próximos eventos en tu calendario principal.';
        const when=event.start?.date || new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short',timeZone:calendar.timeZone||'UTC'}).format(new Date(event.start.dateTime));
        return 'Tu próximo evento: '+safeText(event.summary || 'Sin título')+' · '+when+'.';
      }
      const searchUrl='https://people.googleapis.com/v1/people:searchContacts?';
      const params=new URLSearchParams({query:'',readMask:'names',pageSize:'5'});
      await json(searchUrl+params,options);
      params.set('query',query);
      const contacts=await json(searchUrl+params,options);
      const names=(contacts.results||[]).map(x=>safeText(x.person?.names?.[0]?.displayName)).filter(Boolean);
      return names.length ? 'Encontré en tus contactos: '+names.join(', ')+'.' : 'No encontré a esa persona en los contactos de Google.';
    } catch(error) {
      if (error.expired) {a.expired=true;save(owner,a);return 'El permiso de Google venció. Volvé a conectar tu cuenta desde Mis conexiones.';}
      return 'Google no pudo completar la consulta. Podés volver a intentarlo o seguir con tu pedido.';
    }
  }
  return {status,start,authorize,callback,finish,revoke,consult,cancel};
}
