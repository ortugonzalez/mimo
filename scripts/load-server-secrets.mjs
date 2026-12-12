import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function loadServerSecrets(root = projectRoot) {
  try {
    const content = await readFile(resolve(root, '.env.local'), 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Cannot read local server configuration.');
  }
  await loadDpapiSecret(root, 'OPENAI_API_KEY', 'OPENAI_API_KEY_DPAPI_FILE', /^sk-[A-Za-z0-9_-]{20,}$/);
  await loadDpapiSecret(root, 'LUXOR_API_KEY', 'LUXOR_API_KEY_DPAPI_FILE', /^(?:lx_|tk_)[A-Za-z0-9._-]{16,}$/);
}

async function loadDpapiSecret(root, name, pointerName, pattern) {
  const encryptedFile = process.env[pointerName];
  if (process.env[name] && (!encryptedFile || process.platform !== 'win32')) return;
  if (!encryptedFile) return;
  if (process.platform !== 'win32') throw new Error('DPAPI requires the original Windows user. Configure a server secret for deployment.');
  const key = await new Promise((accept, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', resolve(projectRoot, 'scripts/decrypt-server-key.ps1'), '-EncryptedFile', resolve(root, encryptedFile)], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000,
    });
    const chunks = [];
    child.stdout.on('data', data => chunks.push(data));
    child.on('error', () => reject(new Error('Cannot start Windows secret loader.')));
    child.on('close', code => {
      const result = Buffer.concat(chunks);
      for (const chunk of chunks) chunk.fill(0);
      if (code !== 0) { result.fill(0); reject(new Error('Cannot decrypt the key for this Windows user.')); return; }
      const value = result.toString('utf8').trim();
      result.fill(0);
      accept(value);
    });
  });
  if (!pattern.test(key)) throw new Error('Decrypted server key format is invalid.');
  process.env[name] = key;
}
