const reviewHelp='¿Así está bien? Decí confirmar, cambiar o cancelar. También podés responder uno, dos o tres.';

export function personalMessage(previous, input) {
  const text=input.trim();
  const cmd=text.toLocaleLowerCase('es').replace(/[.!¿?¡]/g,'').trim();
  const next=(stage,reply,changes={})=>({state:{...previous,kind:'message',stage,...changes},reply});
  const preview=(recipient,draft)=>next('review','Para '+recipient+'. Tu mensaje dice: «'+draft+'». '+reviewHelp,{recipient,draft});
  const reset=reply=>({state:{stage:'request',draft:''},reply});
  if (cmd==='cancelar') return reset('Cancelé el borrador. ¿Qué querés hacer ahora?');
  if (cmd==='confirmar' && previous.stage==='review') return {...reset('Listo. Te dejo el mensaje aparte. Para compartirlo, mantenelo presionado y elegí Más y Reenviar.'),copy:previous.draft};
  if (cmd==='cambiar' && previous.stage==='review') return next('body','Decime el mensaje como querés que quede.');
  if (!text || text.length>1800) return {state:previous,reply:'Necesito un mensaje más corto. Podés volver a grabarlo.'};
  if (previous.stage==='recipient') {
    if (text.length>100) return next('recipient','Decime solamente a quién va dirigido.');
    return previous.draft ? preview(text,previous.draft) : next('body','¿Qué querés decirle? Hablá a tu ritmo.',{recipient:text});
  }
  if (previous.kind==='message' && ['body','review'].includes(previous.stage)) return preview(previous.recipient,text);
  const direct=/^(?:mensaje\s+)?para\s+([^:\n]{1,100}):\s*(.+)$/is.exec(text);
  if (direct) return preview(direct[1].trim(),direct[2].trim());
  const recipient=/^(?:(?:yo\s+)?quiero\s+)?(?:escribirle\s+a|mandar(?:le)?\s+un\s+mensaje\s+a|enviar(?:le)?\s+un\s+mensaje\s+a|mensaje\s+para)\s+(.{1,100}?)\s*[.!]?$/i.exec(text);
  if (recipient) return next('body','Para '+recipient[1]+'. ¿Qué querés decirle?',{recipient:recipient[1],draft:''});
  return next('recipient','¿A quién va dirigido este mensaje?',{draft:text});
}
