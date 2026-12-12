import { personalMessage } from './personal-message.mjs';
import { appointment } from './turno.mjs';
import { services } from './google.mjs';

const norm = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[¿?¡!.,;:]/g,'').replace(/\s+/g,' ').trim();
const menus={
  home:'1 · Preparar un mensaje\n2 · Probar con un ejemplo\n3 · Mis conexiones\n4 · Escuchar un texto',
  connections:'1 · Google (correo, calendario, contactos)\n2 · Cómo me responde MIMO\n3 · Otros accesos\n0 · Volver',
  google:'1 · Correo sin leer\n2 · Próximo evento\n3 · Buscar contacto\n4 · Elegir permisos\n5 · Desconectar Google\n0 · Volver',
  scopes:'1 · Correo\n2 · Calendario\n3 · Contactos\n4 · Los tres\n0 · Volver',
  audio:'1 · Audio y texto\n2 · Sólo texto\n0 · Volver',
  revoke:'1 · Sí, desconectar\n2 · Mantener mi conexión'
};
const numbers={
  home:['pedido','prueba','conexiones','leer'],connections:['google','modo','otros'],
  google:['correo','calendario','contactos','permisos','desconectar'],
  scopes:['permiso correo','permiso calendario','permiso contactos','permiso todos'],
  audio:['audio','texto'],revoke:['si','no']
};
const aliases=new Map(Object.entries({
  'hola':'menu','ayuda':'menu','inicio':'menu','opciones':'menu','que puedo hacer':'menu','que podes hacer':'menu',
  'mis conexiones':'conexiones','ver mis conexiones':'conexiones','configurar conexiones':'conexiones','ajustes':'conexiones',
  'quiero conectar google':'google','conectar google':'google','mi google':'google',
  'mi correo':'correo','correo sin leer':'correo','ver mi correo':'correo','gmail':'correo',
  'mi calendario':'calendario','proximo evento':'calendario','mi proximo evento':'calendario',
  'mis contactos':'contactos','buscar contacto':'contactos','conectar calendario':'permiso calendario',
  'conectar correo':'permiso correo','conectar gmail':'permiso correo','conectar contactos':'permiso contactos',
  'elegir permisos':'permisos','conectar los tres':'permiso todos','los tres':'permiso todos',
  'mis ajustes':'conexiones','preparar mi pedido':'pedido','probar':'prueba','ejemplo':'prueba','probar con un ejemplo':'prueba',
  'uno':'1','dos':'2','tres':'3','cuatro':'4','cinco':'5','cero':'0','atras':'volver','salir':'listo',
  'desconectar google':'desconectar','solo texto':'texto','audio y texto':'audio','otros accesos':'otros',
  'navegador':'otros','safari':'otros','chrome':'otros','icloud':'otros','outlook':'otros','microsoft':'otros'
}));
const googleQuestion='¿Querés conectar Google? Respondé sí o no. En Google elegís si querés compartir correo, calendario o contactos.';
const choice='¿Cómo querés que te responda? Decí «audio» o «texto». También podés mandar 1 para audio o 2 para texto. Si mandás una nota de voz, OpenAI la transcribe.';
const welcome='Te doy la bienvenida a MIMO. '+choice;
const intro='Podés dictar un mensaje para quien elijas. Por ejemplo, decí «quiero escribirle a mi hija». Vas a poder revisarlo antes de reenviarlo. Con Google también podés consultar tu próximo evento, correo sin leer o contactos. También podés decir «leeme esto» y pegar un texto para escucharlo. Para cambiar cómo te respondo, decí «cambiar formato».';
function preference(words) {
  if (/^(?:1|uno|una)$/.test(words)) return 'audio';
  if (/^(?:2|dos)$/.test(words)) return 'texto';
  const match=/^(?:(?:yo )?(?:prefiero|quiero|elijo) |respondeme |hablame )?(?:que me respondas )?(?:(?:por|en|con) )?(audio|voz|texto)(?: por favor)?$/.exec(words);
  return match ? (match[1]==='texto'?'texto':'audio') : null;
}
const example='Para Ana: ¿Me acompañás al banco el jueves? Quiero ir con vos.';

export async function chatTurn(who,input,google,owner,notice) {
  const conversation=who.conversation || {stage:'request',draft:''};
  const reply=(text,screen=who.screen)=>{who.screen=screen;return {state:conversation,replies:[text]};};
  const text=input.trim();
  const normalized=norm(text);
  if (!who.replyFormat || who.screen==='replyChoice') {
    const selected=preference(normalized.replace(/\b(\w+)(?:[ -]+\1)+\b/g,'$1'));
    if (notice || !selected) return {...reply((notice?notice+' ':'')+welcome,'replyChoice'),format:'both'};
    const first=!who.replyFormat;
    who.replyFormat=selected;
    if (first && google.status(owner).ready && !google.status(owner).email) return reply('Listo. Voy a responderte por '+selected+'. '+googleQuestion,'googleOffer');
    return reply('Listo. Voy a responderte por '+selected+'. '+intro+'\n\n'+menus.home,'home');
  }
  if (notice) return reply(notice);
  const connectLink=(wanted=Object.keys(services))=>({...reply(google.start(owner,wanted),'google'),format:'texto'});
  if (who.screen==='googleOffer') {
    if (/^(?:si|sisi|si si|claro|dale|bueno|acepto|conectar|1|uno)(?: por favor)?$/.test(normalized)) return connectLink();
    if (/^(?:no|no gracias|ahora no|despues|omitir|2|dos)$/.test(normalized)) return reply('Podés conectar Google después. '+intro+'\n'+menus.home,'home');
    who.screen='home';
  }
  const reading=/^(?:leeme|léeme|leé|lee)\s+(?:esto|este texto)\s*[:.,]\s*(.+)$/is.exec(text);
  if (reading || who.screen==='reading' && !['menu','volver','cancelar','0','start'].includes(normalized)) {
    return {...reply(reading?reading[1]:text,'home'),format:'audio'};
  }
  if (['cambiar formato','formato','modo','cambiar voz','cambiar respuesta'].includes(normalized)) {
    return {...reply(choice,'replyChoice'),format:'both'};
  }
  if (['audio','texto'].includes(normalized) || /^(?:respondeme|prefiero) /.test(normalized) && preference(normalized)) {
    who.replyFormat=preference(normalized);
    return reply('Listo. Voy a responderte por '+who.replyFormat+'.');
  }
  if (['desactivar microfono','activar microfono'].includes(normalized)) {
    who.mode=normalized==='activar microfono'?'audio':'texto';
    return reply(who.mode==='audio'?'Podés volver a mandarme notas de voz.':'Desactivé la entrada por voz. Podés escribir ACTIVAR MICRÓFONO para volver a usarla.');
  }
  const ticket=/^VINCULAR ([A-Za-z0-9_-]{43})$/i.exec(text);
  const googleMenu=()=>{
    const a=google.status(owner);
    const status=a.expired ? 'Permiso vencido. Volvé a elegir permisos.' : a.email ? 'Cuenta: '+a.email+'\nPermisos activos: '+a.enabled.join(', ')+'.' : 'Sin cuenta vinculada.';
    return 'Google · '+status+'\n'+menus.google;
  };
  if (ticket) return reply(google.finish(owner,ticket[1])+'\n'+googleMenu(),'google');
  const words=norm(text).replace(/^opcion\s+/,'');
  let cmd=aliases.get(words) || words;
  if (/^(?:ver |mostrar |mostrame |gestionar )?(?:mis |las )?conexiones$|^que conexiones tengo$/.test(words)) cmd='conexiones';
  if (/^que (?:se puede|puedo|podes|no podes) hacer(?: (?:aca|hoy|con mimo))?$/.test(words)) cmd='menu';
  const connect=/^(?:(?:yo )?quiero |podes )?(?:conectar|vincular|conecta|agregar) (?:mi |el |la )?(cuenta de google|google|gmail|correo|calendario|agenda|contactos)$/.exec(words);
  if (connect) {
    const service=({gmail:'correo',agenda:'calendario'})[connect[1]] || connect[1];
    cmd=Object.hasOwn(services,service) ? 'permiso '+service : 'google';
  }
  if (/^[0-9]+$/.test(cmd) && who.screen) cmd=cmd==='0' ? 'volver' : numbers[who.screen]?.[Number(cmd)-1] || 'opcion invalida';
  if (cmd==='volver') cmd=({scopes:'google',search:'google',revoke:'google',google:'conexiones',audio:'conexiones',other:'conexiones'})[who.screen] || 'menu';
  if (cmd==='start' || cmd==='menu') {
    const title=!who.conversation ? '¡Te doy la bienvenida a MIMO!' : 'Estás en MIMO.';
    return reply(title+' '+intro+'\n\n'+menus.home,'home');
  }
  if (cmd==='leer' || ['leeme esto','lee esto','escuchar un texto','leer en voz alta'].includes(cmd)) return reply('Pegá el texto en tu próximo mensaje y te lo leo.','reading');
  if (cmd==='conexiones') {
    const a=google.status(owner);
    if (!a.email || a.expired) return reply((a.expired?'El permiso venció. ':'')+googleQuestion,'googleOffer');
    return reply('Mis conexiones\niMessage: activo en este chat.\nGoogle: '+(a.expired?'permiso vencido':a.email?a.enabled.join(', '):'sin conectar')+'.\nEntrada: '+(who.mode==='texto'?'sólo texto':'audio y texto')+'. Respuestas: '+who.replyFormat+'.\n\n'+menus.connections,'connections');
  }
  if (cmd==='google') {
    const a=google.status(owner);
    return a.email && !a.expired ? reply(googleMenu(),'google') : reply(googleQuestion,'googleOffer');
  }
  if (cmd==='permisos') return connectLink();
  if (who.screen==='scopes' && Object.hasOwn(services,cmd)) cmd='permiso '+cmd;
  if (/^permiso (correo|calendario|contactos|todos)$/.test(cmd)) {
    const service=cmd.slice(8);
    return connectLink(service==='todos'?Object.keys(services):[service]);
  }
  if (cmd==='desconectar') {
    if (!google.status(owner).email) return reply(await google.revoke(owner)+' Para empezar de nuevo, elegí permisos.\n'+menus.google,'google');
    return reply('¿Querés quitar el acceso de MIMO a esta cuenta de Google? Afecta correo, calendario y contactos.\n'+menus.revoke,'revoke');
  }
  if (who.screen==='revoke' && ['si','confirmar','si desconectar','no','cancelar','mantener mi conexion'].includes(cmd)) {
    const message=['si','confirmar','si desconectar'].includes(cmd) ? await google.revoke(owner) : 'La conexión sigue activa.';
    return reply(message+'\n'+menus.google,'google');
  }
  if (cmd==='modo') return {...reply(choice,'replyChoice'),format:'both'};
  if (cmd==='otros') return reply('iCloud, Microsoft y el navegador personal todavía no se pueden conectar. Para elegir a quién enviar tu pedido usás Reenviar en Mensajes.\n\n'+menus.connections,'connections');
  if (cmd==='olvidar') {
    who.screen=null;who.mode='texto';delete who.beforePractice;
    return {state:{stage:'request',draft:''},replies:['Borré el borrador del chat y activé el modo texto. Para quitar una cuenta, entrá en Mis conexiones.']};
  }
  if (cmd==='pedido' || cmd==='listo') {
    const current=who.beforePractice || conversation;
    delete who.beforePractice;who.screen=null;
    const hint={request:'¿A quién querés escribirle? Por ejemplo, decí «quiero escribirle a mi hija».',recipient:'¿A quién va dirigido?',body:'¿Qué querés decirle?',review:'Tu borrador: '+current.draft+'\nRespondé CONFIRMAR, CAMBIAR o CANCELAR.',availability:'¿Qué disponibilidad querés indicar?',office:'Compartime la respuesta de la secretaría.',answer:'¿Qué opción querés aceptar?',edit:'¿Cómo querés que quede el mensaje?'};
    return current.stage==='request' ? {state:{kind:'message',stage:'recipient',draft:''},replies:['¿A quién querés escribirle? Podés decir su nombre o algo como «mi hija».']} : {state:current,replies:[hint[current.stage] || hint.request]};
  }
  const lookup=/^buscar contacto\s+(.+)$/i.exec(text);
  const lookupName=lookup?.[1] || (who.screen==='search' && !['menu','volver','0','cancelar'].includes(cmd) ? text : '');
  if (lookupName || ['correo','calendario','contactos'].includes(cmd)) {
    const service=lookupName?'contactos':cmd;
    if (!google.status(owner).enabled.includes(service)) return connectLink([service]);
    if (service==='contactos' && !lookupName) return reply('¿Qué nombre querés buscar en tus contactos de Google? Respondé con el nombre o con VOLVER.','search');
    return reply(await google.consult(owner,service,lookupName)+'\n\n'+menus.google,'google');
  }
  if (cmd==='cancelar' && who.screen && who.screen!=='home') {
    google.cancel(owner);
    return reply('Cancelé la configuración en curso. Tu pedido y los permisos anteriores siguen disponibles.\n'+menus.home,'home');
  }
  const isTask=/\b(turno|cita|reprogramar|escribirle|mensaje para)\b/.test(cmd) || (who.screen==='home' && ['confirmar','cancelar','cambiar'].includes(cmd));
  if (cmd!=='prueba' && who.screen && (cmd==='opcion invalida' || (who.screen!=='home' && !isTask))) {
    return reply('Elegí una opción o escribí MENÚ.\n'+(menus[who.screen] || menus.home));
  }
  who.screen=null;
  const practice=cmd==='prueba';
  if (practice && !who.beforePractice) who.beforePractice=conversation;
  const reviewAction=conversation.stage==='review' ? ({'1':'confirmar','2':'cambiar','3':'cancelar'})[cmd] : null;
  const value=practice?example:reviewAction || (['confirmar','cambiar','cancelar'].includes(cmd)?cmd:text);
  const continuingAppointment=conversation.kind!=='message' && conversation.stage!=='request';
  const addressed=/^(?:mensaje\s+)?para\s+.+:|(?:escribirle a|mensaje (?:para|a))\s/i.test(text);
  const useAppointment=!practice && (continuingAppointment || (conversation.kind!=='message' && !addressed && /\b(turno|cita|reprogramar)\b/i.test(text)));
  const step=useAppointment ? appointment(practice?{stage:'request'}:conversation,value) : personalMessage(practice?{stage:'request'}:conversation,value);
  const replies=[(practice?'Ensayo con datos ficticios.\n\n':'')+step.reply];
  if (step.state.stage==='office' && conversation.stage==='review') replies.push(step.state.draft);
  if (step.copy) replies.push(step.copy);
  return {state:step.state,replies,copyDraft:replies.length>1};
}
