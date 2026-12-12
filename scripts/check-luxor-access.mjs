import { LuxorSandbox } from '@luxorai/sandbox';
import { loadServerSecrets } from './load-server-secrets.mjs';

try {
  await loadServerSecrets();
  if (!process.env.LUXOR_API_KEY) throw new Error('Luxor key is not configured.');
  const sandbox = new LuxorSandbox({ authToken: process.env.LUXOR_API_KEY, baseUrl: 'https://api.luxor.ai' });
  const identity = await sandbox.whoAmI();
  console.log(JSON.stringify({ authenticated: true, identity_received: Boolean(identity), sandbox_created: false, compute_started: false }));
} catch {
  console.error('Luxor access verification failed; no credential values were logged.');
  process.exitCode = 1;
} finally {
  delete process.env.OPENAI_API_KEY;
  delete process.env.LUXOR_API_KEY;
}
