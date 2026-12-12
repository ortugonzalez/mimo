// One private pilot chat. The user forwards approved text from Messages.
const help = 'Contame qué turno querés cambiar y cuándo podrías ir. Mandá un audio o escribilo. Si mandás audio, OpenAI lo transcribe. Podés decir CANCELAR en cualquier momento.';
const normalized = text => text.trim().toLocaleLowerCase('es').replace(/[.¡!¿?]/g, '');
export function appointment(previous, input) {
  const text = input.trim();
  const cmd = normalized(text);
  const next = (stage, reply, draft = '') => ({ state: { stage, draft }, reply });
  const preview = draft => next('review', 'Para la secretaría, revisar antes de compartir:\n\n' + draft + '\n\nRespondé CONFIRMAR, CAMBIAR o CANCELAR.', draft);
  if (!previous || cmd === 'start' || cmd === 'empezar') return next('request', help);
  if (cmd === 'cancelar') return next('request', 'Cancelé este borrador en MIMO. Podés comenzar otro pedido.');
  if (cmd === 'cambiar') return next('edit', 'Decime cómo querés que quede el mensaje completo.');
  if (cmd === 'confirmar') {
    if (previous.stage !== 'review') return { state: previous, reply: 'Todavía no hay un borrador para confirmar.' };
    return next('office','Texto listo para reenviar desde Mensajes. Mantené presionado el texto y elegí Más → Reenviar. Cuando te respondan, compartime la respuesta. El turno cambia cuando lo confirma la secretaría.', previous.draft);
  }
  if (!text || text.length > 1800) return {state: previous, reply:'Necesito un pedido más corto. Podés enviarlo en dos partes.'};
  if (previous.stage === 'office') return next('answer', 'Recibí esta respuesta de la secretaría:\n\n' + text + '\n\n¿Qué opción querés aceptar o qué querés preguntar?');
  if (previous.stage === 'answer' || previous.stage === 'edit' || previous.stage === 'review') return preview(text);
  if (previous.stage === 'availability') return preview('Hola. Quisiera reprogramar mi turno. ' + previous.draft + '\nMi disponibilidad: ' + text + '\n¿Podrían confirmarme una alternativa?');
  if (/\b(turno|cita)\b/i.test(text) && /\b(s[oó]lo puedo|puedo ir|me sirve|a partir de|despu[eé]s de|antes de)\b/i.test(text)) {
    return preview('Hola. Quisiera reprogramar mi turno. ' + text + '\n¿Podrían confirmarme qué horarios tienen?');
  }
  // Preserve the source wording, including names, dates, constraints and negation.
  return next('availability','Entendí: “' + text + '”. ¿Qué disponibilidad querés que figure en el pedido? Podés agregar un horario o decir “consultar qué opciones tienen”.',text);
}
