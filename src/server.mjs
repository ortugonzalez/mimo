import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createPilot } from './pilot.mjs';
import { adapters } from './linq.mjs';
import { verifyLinqWebhook, smsStartLink, publicTurn } from './security.mjs';

const demoTurns = ['received', 'processed', 'received', 'processed', 'received'].map(s => publicTurn(s, true));
const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
  response.end(JSON.stringify(body));
};

async function readBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 32768) throw new Error('body_limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createPreparationServer(config = {}) {
  return createServer(async (request, response) => {
    try {
      const path = request.url?.split('?')[0];
      if (request.method==='GET' && path==='/oauth/google/callback') {
        response.setHeader('Referrer-Policy','no-referrer');
        response.setHeader('Cache-Control','no-store');
        response.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        response.setHeader('Content-Type','text/html; charset=utf-8');
        const header='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google · MIMO</title><main>';
        try {
          const params=new URL(request.url,'https://mimo.invalid').searchParams;
          const result=await config.pilot.googleCallback(params);
          const body=encodeURIComponent('VINCULAR '+result.confirm);
          const href=smsStartLink(config.phone)?.replace('body=START','body='+body);
          const email=result.email.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
          return response.end(header+'<h1>Volvé a tu chat de MIMO</h1><p>Cuenta: '+email+'</p><p>Permisos de lectura: '+result.enabled.join(', ')+'.</p><p>Para vincular esta cuenta, enviá el mensaje preparado desde el chat donde empezaste.</p><p><a href="'+href+'">Volver a iMessage</a></p></main>');
        } catch {
          response.statusCode=400;
          return response.end(header+'<h1>La conexión quedó sin completar</h1><p>Volvé al chat, escribí CONEXIONES y elegí Google para intentarlo de nuevo. Si ya tenés otra cuenta vinculada, desconectala antes de cambiarla.</p></main>');
        }
      }
      if (request.method === 'GET' && path === '/api/health') {
        return json(response, 200, { ok: true, mode: config.pilot ? 'public_onboarding' : 'preparation', product_ready: false,
          real_replies: Boolean(config.pilot), live_openai: Boolean(config.pilot), live_luxor: false, live_tracking: false });
      }
      if (request.method === 'GET' && path === '/api/turns') {
        return json(response, 200, { simulated: true, turns: demoTurns });
      }
      if (request.method === 'POST' && path === '/api/brain') {
        const body = JSON.parse((await readBody(request)).toString('utf8'));
        if (typeof body?.message !== 'string' || !body.message.trim() || body.message.length > 4000) {
          return json(response, 400, { error: 'invalid_message' });
        }
        return json(response, 200, { simulated: true, task_completed: false,
          reply: '¿Cómo querés que MIMO te responda? Podés elegir audio o texto.' });
      }
      if (request.method === 'POST' && path === '/api/linq/webhook') {
        if (!config.webhookSecret) return json(response, 503, { error: 'integration_not_configured' });
        const raw = await readBody(request);
        if (!verifyLinqWebhook(raw, request.headers, config.webhookSecret)) {
          return json(response, 401, { error: 'invalid_signature' });
        }
        if (config.pilot) {
          const event = JSON.parse(raw.toString('utf8'));
          try { config.pilot.accept(event); }
          catch { return json(response, 503, { error: 'queue_unavailable' }); }
          return json(response, 200, { ok: true });
        }
        return json(response, 503, { error: 'product_handler_not_connected' });
      }
      if (request.method === 'GET' && assets.has(path)) {
        const { type, content } = assets.get(path);
        response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store',
          'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
          'permissions-policy': 'microphone=(), camera=()',
          'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; media-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'" });
        if (path !== '/') return response.end(content);
        const link = smsStartLink(config.phone, config.pilot?.issueInvite());
        const channel = link ? `Si el mensaje se abre vacío, mandá START al ${config.phone} desde iMessage.` : 'Text START · falta configurar la línea';
        const start = config.pilot && link ? `<p><a class="imessage" href="${link}">Abrir iMessage</a></p><p class="note">Tocá enviar en Mensajes. MIMO te da la bienvenida y te guía en ese chat.</p>` : '';
        return response.end(content.toString('utf8').replace('<!--start-->', start).replace('<!--linq-->', channel));
      }
      return json(response, 404, { error: 'not_found' });
    } catch (error) {
      // Deliberately omit body, headers, URL parameters and exception details.
      return json(response, error.message === 'body_limit' ? 413 : 400, { error: 'invalid_request' });
    }
  });
}

const assets = new Map([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/mimo.js', 'mimo.js', 'text/javascript; charset=utf-8'],
  ['/mimo.css', 'mimo.css', 'text/css; charset=utf-8'],
  ['/mimo-bienvenida.wav', 'bienvenida.wav', 'audio/wav'],
  ['/mimo-ejemplo.wav', 'ejemplo.wav', 'audio/wav'],
].map(([path, file, type]) => [path, {
  type, content: readFileSync(new URL('./onboarding/' + file, import.meta.url))
}]));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Do not load/decrypt provider credentials for a local preparation preview.
  const env = process.env;
  let pilot;
  if (env.ENABLE_REAL_REPLIES === 'true') {
    if (!env.LINQ_API_KEY || !env.LINQ_WEBHOOK_SECRET || !env.OPENAI_API_KEY || env.ENABLE_LIVE_OPENAI !== 'true') throw new Error('Incomplete pilot credentials');
    pilot = createPilot({path:env.PILOT_DB || '.data/pilot.sqlite', key:env.PILOT_DATA_KEY, invite:env.PILOT_INVITE,
      line:env.LINQ_PHONE_NUMBER, googleConfig:{id:env.GOOGLE_CLIENT_ID,secret:env.GOOGLE_CLIENT_SECRET,origin:env.PUBLIC_ORIGIN},
      ...adapters(env.LINQ_API_KEY, env.OPENAI_API_KEY)});
  }
  const server = createPreparationServer({ phone: env.LINQ_PHONE_NUMBER, webhookSecret:env.LINQ_WEBHOOK_SECRET, pilot });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  const port = Number(process.env.PORT || 3000);
  server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Preparación local: http://127.0.0.1:${port}`));
}
