import { execFile } from 'node:child_process';

function convert(command, args, input) {
  return new Promise((resolve, reject) => {
    const proc = execFile(command, args, {
      encoding: 'buffer', timeout: 20000, maxBuffer: 24 * 1024 * 1024, killSignal: 'SIGKILL'
    }, (error, stdout) => error ? reject(new Error('Audio conversion failed')) : resolve(stdout));
    proc.stdin.on('error', () => {});
    proc.stdin.end(input);
  });
}

export function spokenText(text) {
  return text.replace(/https?:\/\/\S+/gi, 'Tocá el enlace que te mandé por escrito.')
    .replace(/VINCULAR\s+[A-Za-z0-9_-]{43}/g, 'la confirmación del chat')
    .replace(/[·→]/g, ', ');
}

export async function renderSpeech(text) {
  const wav = await convert('espeak-ng', ['-b','1','-v','es','-s','145','--stdout','--stdin'], spokenText(text));
  return convert('ffmpeg', ['-nostdin','-v','error','-f','wav','-i','pipe:0','-codec:a','libmp3lame','-b:a','48k','-f','mp3','pipe:1'], wav);
}
