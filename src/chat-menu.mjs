import { appointment } from './turno.mjs';
import { services } from './google.mjs';

const norm = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[¿?¡!.,;:]/g,'').replace(/\s+/g,' ').trim();
const menus={
  home:'1 · Preparar mi pedido\n2 · Probar con un ejemplo\n3 · Mis conexiones',
  connections:'1 · Google (correo, calendario, contactos)\n2 · Audio y texto\n3 · Otros accesos\n0 · Volver',
  google:'1 · Correo sin leer\n2 · Próximo evento\n3 · Buscar contacto\n4 · Elegir permisos\n5 · Desconectar Google\n0 · Volver',
  scopes:'1 · Correo\n2 · Calendario\n3 · Contactos\n4 · Los tres\n0 · Volver',
  audio:'1 · Audio y texto\n2 · Sólo texto\n0 · Volver',
  revoke:'1 · Sí, desconectar\n2 · Mantener mi conexión'
};
const numbers={
  home:['pedido','prueba','conexiones'],connections:['google','modo','otros'],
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
const example='Tengo turno el martes. Sólo puedo ir el jueves después de las cuatro.';

export async function chatTurn(who,input,google,owner,notice) {
  const conversation=who.conversation || {stage:'request',draft:''};
  const reply=(text,screen=who.screen)=>{who.screen=screen;return {state:conversation,replies:[text]};};
  if (notice) return reply(notice);
  const text=input.trim();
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
    return reply(title+' Te ayudo a pedir otro turno. Vos revisás y reenviás el mensaje. La secretaría confirma el horario.\n\n'+menus.home+'\n\nCon Google podés consultar correo, calendario y contactos. El piloto no envía correos ni cambia eventos. Respondé con un número o contame tu pedido. OpenAI transcribe los audios.','home');
  }
  if (cmd==='conexiones') {
    const a=google.status(owner);
    return reply('Mis conexiones\niMessage: activo en este chat.\nGoogle: '+(a.expired?'permiso vencido':a.email?a.enabled.join(', '):'sin conectar')+'.\nEntrada: '+(who.mode==='texto'?'sólo texto':'audio y texto')+'.\n\n'+menus.connections,'connections');
  }
  if (cmd==='google') return reply(googleMenu(),'google');
  if (cmd==='permisos') return reply('¿Qué querés consultar desde este chat? Google te pedirá acceso de lectura. En el piloto entran las cuentas de prueba habilitadas.\n'+menus.scopes,'scopes');
  if (who.screen==='scopes' && Object.hasOwn(services,cmd)) cmd='permiso '+cmd;
  if (/^permiso (correo|calendario|contactos|todos)$/.test(cmd)) {
    const service=cmd.slice(8);
    return reply(google.start(owner,service==='todos'?Object.keys(services):[service]),'google');
  }
  if (cmd==='desconectar') {
    if (!google.status(owner).email) return reply(await google.revoke(owner)+' Para empezar de nuevo, elegí permisos.\n'+menus.google,'google');
    return reply('¿Querés quitar el acceso de MIMO a esta cuenta de Google? Afecta correo, calendario y contactos.\n'+menus.revoke,'revoke');
  }
  if (who.screen==='revoke' && ['si','confirmar','si desconectar','no','cancelar','mantener mi conexion'].includes(cmd)) {
    const message=['si','confirmar','si desconectar'].includes(cmd) ? await google.revoke(owner) : 'La conexión sigue activa.';
    return reply(message+'\n'+menus.google,'google');
  }
  if (cmd==='modo') return reply('¿Cómo querés hablar con MIMO? OpenAI transcribe los audios de hasta dos minutos.\n'+menus.audio,'audio');
  if (['audio','texto'].includes(cmd)) {
    who.mode=cmd;
    return reply('Listo. Vas a usar '+(cmd==='texto'?'sólo texto':'audio y texto')+'. Podés seguir con tu pedido o volver al MENÚ.',null);
  }
  if (cmd==='otros') return reply('iCloud, Microsoft y el navegador personal todavía no se pueden conectar. Para elegir a quién enviar tu pedido usás Reenviar en Mensajes.\n\n'+menus.connections,'connections');
  if (cmd==='olvidar') {
    who.screen=null;who.mode='texto';delete who.beforePractice;
    return {state:{stage:'request',draft:''},replies:['Borré el borrador del chat y activé el modo texto. Para quitar una cuenta, entrá en Mis conexiones.']};
  }
  if (cmd==='pedido' || cmd==='listo') {
    const current=who.beforePractice || conversation;
    delete who.beforePractice;who.screen=null;
    const hint={request:'¿Qué turno querés cambiar y cuándo podés ir?',review:'Tu borrador: '+current.draft+'\nRespondé CONFIRMAR, CAMBIAR o CANCELAR.',availability:'¿Qué disponibilidad querés indicar?',office:'Compartime la respuesta de la secretaría.',answer:'¿Qué opción querés aceptar?',edit:'¿Cómo querés que quede el mensaje?'};
    return {state:current,replies:[hint[current.stage] || hint.request]};
  }
  const lookup=/^buscar contacto\s+(.+)$/i.exec(text);
  const lookupName=lookup?.[1] || (who.screen==='search' && !['menu','volver','0','cancelar'].includes(cmd) ? text : '');
  if (lookupName || ['correo','calendario','contactos'].includes(cmd)) {
    const service=lookupName?'contactos':cmd;
    if (!google.status(owner).enabled.includes(service)) return reply(google.start(owner,[service]),'google');
    if (service==='contactos' && !lookupName) return reply('¿Qué nombre querés buscar en tus contactos de Google? Respondé con el nombre o con VOLVER.','search');
    return reply(await google.consult(owner,service,lookupName)+'\n\n'+menus.google,'google');
  }
  if (cmd==='cancelar' && who.screen && who.screen!=='home') {
    google.cancel(owner);
    return reply('Cancelé la configuración en curso. Tu pedido y los permisos anteriores siguen disponibles.\n'+menus.home,'home');
  }
  const isTask=/\b(turno|cita|reprogramar)\b/.test(cmd) || (who.screen==='home' && ['confirmar','cancelar','cambiar'].includes(cmd));
  if (cmd!=='prueba' && who.screen && (cmd==='opcion invalida' || (who.screen!=='home' && !isTask))) {
    return reply('Elegí una opción o escribí MENÚ.\n'+(menus[who.screen] || menus.home));
  }
  who.screen=null;
  const practice=cmd==='prueba';
  if (practice && !who.beforePractice) who.beforePractice=conversation;
  const reviewAction=conversation.stage==='review' ? ({'1':'confirmar','2':'cambiar','3':'cancelar'})[cmd] : null;
  const step=appointment(practice?{stage:'request'}:conversation,practice?example:reviewAction || text);
  const replies=[(practice?'Ensayo con datos ficticios.\n\n':'')+step.reply];
  if (step.state.stage==='office' && conversation.stage==='review') replies.push(step.state.draft);
  return {state:step.state,replies};
}
