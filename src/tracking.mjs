import { hashSender } from './security.mjs';

// No network implementation is wired yet. The official project snippet will
// supply deliver after a project exists. Tests always use an injected mock.
export async function trackVerifiedInbound({ sender, hashSecret, projectId, deliver, timeoutMs = 2000 }) {
  let timer;
  const controller = new AbortController();
  try {
    const payload = { project_id: projectId, channel: 'linq', hashed_person_id: hashSender(sender, hashSecret) };
    if (!projectId || typeof deliver !== 'function') return { tracked: false };
    await Promise.race([
      Promise.resolve().then(() => deliver(payload, controller.signal)),
      new Promise((_, reject) => { timer = setTimeout(() => {
        controller.abort(); reject(new Error('tracking_timeout'));
      }, timeoutMs); })
    ]);
    return { tracked: true };
  } catch {
    return { tracked: false };
  } finally {
    clearTimeout(timer);
  }
}
