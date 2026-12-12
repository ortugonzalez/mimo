const app = document.querySelector('#app');
const landing = app.innerHTML;
const providers = ['Google', 'Microsoft / Outlook', 'iCloud'];
const services = ['Correo', 'Calendario personal', 'Contactos'];
const descriptions = ['Leer, buscar, preparar y enviar correos confirmados.', 'Consultar y cambiar eventos que confirmes.', 'Elegir a quién escribirle.'];
const people = ['Secretaría del centro', 'Recepción del consultorio'];
const storageKey = 'mimo.demo.preferences.v1';
const sample = 'Hola. Necesito cambiar mi turno del martes. ¿Tienen horario el jueves después de las cuatro?';
let state;
let view;
function reset() {
  state = { providers: {}, person: people[0], message: sample, input: 'audio', camera: false, browser: '', calendar: 'Personal', memory: false };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved) {
      state.memory = true;
      if (people.includes(saved.person)) state.person = saved.person;
      if (['Safari', 'Chrome'].includes(saved.browser)) state.browser = saved.browser;
      if (saved.input === 'texto') state.input = 'texto';
    }
  } catch {}
}
reset();
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const button = (action, label, style = '') => `<button type="button" class="${style}" data-action="${action}">${label}</button>`;
const actions = (...items) => '<div class="actions">' + items.join('') + '</div>';
const select = (id, label, options, current) => `<label for="${id}">${label}</label><select id="${id}">${options.map(x => `<option ${x === current ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
const checked = id => document.getElementById(id)?.checked === true;
const val = id => document.getElementById(id).value;
const check = (id, label, on = false) => `<label><input id="${id}" type="checkbox" ${on ? 'checked' : ''}>${label}</label>`;
function panel(step, title, html) {
  app.innerHTML = `<section class="panel"><p class="eyebrow">${step}</p><h2 tabindex="-1">${title}</h2>${html}</section>`;
  app.querySelector('h2').focus();
}
function remember() {
  try {
    if (state.memory) {
      const {person, browser, input} = state;
      localStorage.setItem(storageKey, JSON.stringify({person, browser, input}));
    } else localStorage.removeItem(storageKey);
  } catch {}
}
function show(next) {
  window.speechSynthesis?.cancel();
  view = next;
  switch (view) {
    case 'start':
      return panel('iMessage · Simulación', 'Abrí tu chat con MIMO', '<p>En tu iPhone, este paso abriría Mensajes. Acá podés probarlo en el navegador.</p>' + actions(button('hello','Enviar START de prueba')));
    case 'hello':
      return panel('iMessage · Simulación', 'Hola, soy MIMO', '<p class="bubble own">START</p><p class="bubble">Podés hablarme a tu ritmo. Vamos a preparar un pedido para cambiar un turno.</p><p class="bubble">Primero elegí cómo querés usar MIMO. Después volvemos a este chat.</p>' + actions(button('contact','Preparar el pedido'),button('preferences','Configurar conexiones de ejemplo','alt')));
    case 'preferences':
      return panel('Configuración · Tu forma de comunicarte', '¿Cómo querés empezar?', '<p>Podés probar con un audio de ejemplo o escribir. Siempre vas a poder revisar el mensaje.</p>' +
        select('input','Para mi primer pedido',['Audio de ejemplo','Texto'],state.input === 'audio' ? 'Audio de ejemplo' : 'Texto') +
        check('camera','Probar la opción de cámara en MIMO Live', state.camera) +
        '<p class="note">El micrófono y la cámara están simulados. Tus dispositivos quedan apagados.</p>' +
        actions(button('savePrefs','Continuar'),button('practice','Practicar la confirmación','alt')));
    case 'practice':
      return panel('Ensayo', '¿Así está bien?', '<p>Probá revisar un borrador.</p><blockquote>Hola, ya puedo usar MIMO.</blockquote>' +
        actions(button('preferences','Así está bien'),button('practiceEdit','Cambiar','alt'),button('preferences','Cancelar ensayo','quiet')));
    case 'practiceEdit':
      return panel('Ensayo', 'Probá otra versión', '<label for="practiceText">Mensaje de práctica</label><textarea id="practiceText">Hola, ya puedo usar MIMO.</textarea>' +
        actions(button('practiceReview','Revisar cambio'),button('preferences','Cancelar ensayo','quiet')));
    case 'practiceReview':
      return panel('Ensayo', 'Revisá el cambio', '<blockquote>' + esc(state.practice) + '</blockquote>' + actions(button('preferences','Así está bien'),button('preferences','Cancelar ensayo','quiet')));
    case 'providers': {
      const summaries = providers.filter(p => state.providers[p]?.length).map(p => '<li>' + p + ' · ' + state.providers[p].join(', ') + '</li>').join('');
      return panel('Configuración · Conexiones simuladas', '¿Qué cuenta usás?', '<p>Podés probar correo, calendario personal y contactos, o usar un contacto de muestra sin conectar nada.</p>' +
        '<div class="options">' + providers.map((p,i) => button('provider-' + i,p,'option')).join('') + '</div>' +
        (summaries ? '<ul>' + summaries + '</ul>' : '') + actions(button('toDefaults',summaries ? 'Continuar con mi selección' : 'Seguir sin conectar cuentas','alt')));
    }
    case 'permissions': {
      const current = state.providers[state.provider] || [];
      return panel('Cuenta de ejemplo · ' + state.provider,'¿Qué querés habilitar?', '<p>Elegí los servicios para esta prueba. Podés cambiar la selección después.</p>' +
        services.map((s,i) => '<div class="card">' + check('svc' + i,s,current.includes(s)) + '<small>' + descriptions[i] + '</small></div>').join('') +
        actions(button('authorize','Revisar permisos'),button('all','Elegir los tres','alt'),button('providers','Volver','quiet')));
    }
    case 'authorize':
      return panel('Autorización simulada · ' + state.provider, 'Revisá los permisos', '<p>Una cuenta de ejemplo habilitaría estos servicios.</p><div class="card">' + state.requested.join(' · ') + '</div><p class="note">En el producto, tu proveedor mostraría su propia pantalla de autorización.</p>' +
        actions(button('grant','Aceptar en la demo'),button('providers','Volver sin autorizar','alt')));
    case 'defaults': {
      const calendars = providers.filter(p => state.providers[p]?.includes('Calendario personal')).map(p => 'Personal · ' + p);
      return panel('Configuración · Preferencias', 'Dejalo a tu gusto', (calendars.length ? select('calendar','Mi calendario personal de ejemplo',calendars,state.calendar) : '') +
        select('browser','Mi navegador habitual',['Elegir después','Safari','Chrome'],state.browser) +
        '<p class="note">Esta preferencia no da acceso a tus pestañas.</p>' +
        check('memory','Recordar mis preferencias en este navegador',state.memory) +
        '<p class="note">Se guardan el modo, el navegador y el contacto de ejemplo. Podés borrarlos al terminar.</p>' +
        actions(button('saveDefaults','Volver al chat'),button('providers','Revisar conexiones','quiet')));
    }
    case 'contact':
      return panel('iMessage · Simulación','¿Quién gestiona el turno?', '<p class="bubble">' +
        (Object.values(state.providers).some(s => s.includes('Contactos')) ? 'Estos son tus contactos de la cuenta simulada.' : 'Podés practicar con estos contactos ficticios.') + '</p>' +
        select('person','Destinatario de ejemplo',people,state.person) + actions(button('pick','Usar este contacto'),button('defaults','Volver','quiet')));
    case 'compose':
      return panel('iMessage · Simulación','¿Qué querés decirle?', '<p class="bubble">Vamos a pedir el cambio a ' + esc(state.person) + '.</p>' +
        (state.input === 'audio' ? '<div class="card"><b>Audio de ejemplo</b><audio controls preload="none" src="/mimo-ejemplo.wav" aria-label="Escuchar pedido de ejemplo"></audio><p>“Tengo turno el martes. Sólo puedo ir el jueves después de las cuatro.”</p></div>' : '') +
        (state.input === 'texto' ? '<label for="body">Tu mensaje</label><textarea maxlength="600" id="body">' + esc(state.message) + '</textarea>' : '') +
        actions(button('preview',state.input === 'audio' ? 'Usar este audio de ejemplo' : 'Ver vista previa'),button('toggleInput',state.input === 'audio' ? 'Escribir mi mensaje' : 'Usar audio de ejemplo','alt'),button('contact','Cambiar contacto','quiet')));
    case 'preview': {
      const voice = localSpanishVoice();
      return panel('Primer mensaje · Vista previa','¿Así lo querés decir?', '<div class="card"><p class="to">Para ' + esc(state.person) + '</p><blockquote>' + esc(state.message) + '</blockquote></div>' +
        (voice ? button('listen','Escuchar vista previa','alt') : '') +
        '<p>En un envío real, saldría desde la línea de MIMO en tu nombre.</p><p class="note">En el ensayo podés ver una respuesta ficticia de la secretaría.</p>' +
        actions(button('done','Confirmar en la demo'),button('edit','Cambiar','alt'),button('cancel','Cancelar','quiet')));
    }
    case 'edit':
      return panel('Primer mensaje · Corrección','¿Qué querés cambiar?',select('person','Destinatario',people,state.person) +
        '<label for="body">Mensaje</label><textarea id="body" maxlength="600">' + esc(state.message) + '</textarea>' + actions(button('revise','Revisar cambios'),button('backPreview','Descartar cambios','alt')));
    case 'done':
      return panel('Secretaría de ejemplo · Simulación','La secretaría te ofrece dos horarios','<p class="bubble">El jueves tenemos 16:30 y 17:15. ¿Cuál te sirve?</p>' +
        actions(button('firstSlot','Elegir 16:30'),button('secondSlot','Elegir 17:15','alt'),button('cancel','Cancelar','quiet')));
    case 'slot':
      return panel('Vista previa · Simulación','¿Aceptás este horario?', '<div class="card"><p>Para ' + esc(state.person) + '</p><blockquote>Me sirve el jueves a las ' + state.slot + '. ¿Me confirman el cambio?</blockquote></div>' +
        actions(button('receipt','Confirmar en la demo'),button('done','Elegir otro horario','alt'),button('cancel','Cancelar','quiet')));
    case 'receipt':
      return panel('Respuesta ficticia','Terminaste el ensayo', '<p class="bubble">Confirmado. Tu nuevo turno sería el jueves a las ' + state.slot + '.</p><p>En una gestión real, la secretaría tiene que confirmar el cambio.</p>' +
        actions(button('again','Probar otro pedido'),button('forget','Borrar preferencias y volver al inicio','quiet')));
    case 'cancel':
      return panel('Fin de la prueba',view === 'done' ? 'Confirmaste tu borrador' : 'Cancelaste el mensaje','<p>El ensayo terminó sin enviar mensajes.</p>' +
        actions(button('again','Probar otro mensaje'),button('providers','Gestionar conexiones','alt'),button('forget','Borrar preferencias y volver al inicio','quiet')));
  }
}
function localSpanishVoice() {
  return window.speechSynthesis?.getVoices().find(v => v.localService && /^es\b/i.test(v.lang));
}
localSpanishVoice();
app.addEventListener('click', event => {
  const control = event.target.closest('button[data-action]');
  if (!control) return;
  const action = control.dataset.action;
  if (action.startsWith('provider-')) {
    state.provider = providers[Number(action.slice(9))];
    return show('permissions');
  }
  switch (action) {
    case 'listen': {
      const voice = localSpanishVoice();
      if (!voice) return;
      window.speechSynthesis.cancel();
      const speech = new SpeechSynthesisUtterance('Para ' + state.person + '. ' + state.message);
      speech.voice = voice;
      speech.lang = voice.lang;
      window.speechSynthesis.speak(speech);
      return;
    }
    case 'savePrefs':
    case 'practice':
      state.input = val('input') === 'Texto' ? 'texto' : 'audio';
      state.camera = checked('camera');
      return show(action === 'practice' ? 'practice' : 'providers');
    case 'practiceReview':
      state.practice = val('practiceText').trim();
      return show(state.practice ? 'practiceReview' : 'practiceEdit');
    case 'all':
      services.forEach((_,i) => { document.getElementById('svc' + i).checked = true; });
      return;
    case 'authorize':
      state.requested = services.filter((_,i) => checked('svc' + i));
      if (!state.requested.length) {
        state.providers[state.provider] = [];
        return show('providers');
      }
      return show('authorize');
    case 'grant':
      state.providers[state.provider] = state.requested;
      return show('providers');
    case 'toDefaults': return show('defaults');
    case 'saveDefaults':
      state.browser = val('browser');
      if (document.getElementById('calendar')) state.calendar = val('calendar');
      state.memory = checked('memory');
      remember();
      return show('contact');
    case 'pick':
      state.person = val('person');
      remember();
      return show('compose');
    case 'toggleInput':
      state.input = state.input === 'audio' ? 'texto' : 'audio';
      return show('compose');
    case 'preview':
    case 'revise': {
      const field = document.getElementById('body');
      if (field && !field.value.trim()) {
        field.setCustomValidity('Escribí el mensaje que querés revisar.');
        field.reportValidity();
        field.addEventListener('input', () => field.setCustomValidity(''), {once:true});
        return;
      }
      state.message = field ? field.value.trim() : sample;
      if (action === 'revise') state.person = val('person');
      return show('preview');
    }
    case 'backPreview': return show('preview');
    case 'done': remember(); return show('done');
    case 'firstSlot':
    case 'secondSlot':
      state.slot = action === 'firstSlot' ? '16:30' : '17:15';
      return show('slot');
    case 'again': state.message = sample; return show('contact');
    case 'forget':
      state.memory = false;
      remember();
      reset();
      app.innerHTML = landing;
      app.querySelector('button').focus();
      return;
    default: return show(action);
  }
});
