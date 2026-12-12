import { loadServerSecrets } from './load-server-secrets.mjs';

try {
  await loadServerSecrets();
  if (!process.env.OPENAI_API_KEY) throw new Error('OpenAI key is not configured.');
  if (!process.argv.includes('--verify-remote')) {
    console.log(JSON.stringify({ key_loaded: true, model: process.env.OPENAI_MODEL, plaintext_file_required: false }));
  } else {
    // Model metadata only: never request a completion or spend inference credits.
    const model = process.env.OPENAI_MODEL || 'gpt-6-luna';
    const response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, {
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    console.log(JSON.stringify({ key_accepted: response.ok, model, model_access: response.status, inference_requested: false }));
    if (!response.ok) process.exitCode = 1;
  }
} catch (error) {
  console.error(error.name === 'AbortError' || error.name === 'TimeoutError' ? 'Connection timed out.' : 'OpenAI access verification failed; no credential values were logged.');
  process.exitCode = 1;
} finally {
  delete process.env.OPENAI_API_KEY;
  delete process.env.LUXOR_API_KEY;
}
