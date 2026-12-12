import { spawn } from 'node:child_process';
const base = 'https://api.linqapp.com/api/partner/v3';
async function checked(url, options) {
  const response = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(30000), ...options });
  if (!response.ok) throw new Error('Provider unavailable');
  return response;
}
function wav(audio) {
  return new Promise((resolve,reject)=>{
    const child=spawn('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','pipe','-format_whitelist','caf,wav,mp3,aac,mov,ogg,matroska,webm,amr,aiff','-i','pipe:0','-vn','-t','121','-ar','16000','-ac','1','-f','wav','pipe:1'],{stdio:['pipe','pipe','ignore'],timeout:12000,killSignal:'SIGKILL'});
    const chunks=[];
    child.stdout.on('data',chunk=>chunks.push(chunk));
    child.stdin.on('error',()=>{});
    child.on('error',reject);
    child.on('close',code=>code===0 ? resolve(Buffer.concat(chunks)) : reject(new Error('Invalid audio')));
    child.stdin.end(audio);
  });
}
export function adapters(linqKey,openaiKey) {
  const auth={Authorization:'Bearer '+linqKey};
  return {
    async send(chat,text,id) {
      await checked(base+'/chats/'+encodeURIComponent(chat)+'/messages',{method:'POST',headers:{...auth,'Content-Type':'application/json','Idempotency-Key':id},body:JSON.stringify({message:{parts:[{type:'text',value:text}]}})});
    },
    async transcribe(media) {
      let source=media.url;
      if (!source && /^[a-f0-9-]{36}$/i.test(media.id)) {
        const attachment=await (await checked(base+'/attachments/'+media.id,{headers:auth})).json();
        source=attachment.download_url;
      }
      const url=new URL(source);
      if (url.origin !== 'https://cdn.linqapp.com' || url.username || url.password) throw new Error('Unknown media origin');
      const res=await checked(url,{});
      const chunks=[]; let size=0;
      for await(const chunk of res.body) {
        size+=chunk.length;
        if(size>8*1024*1024) throw new Error('Audio too large');
        chunks.push(chunk);
      }
      const file=await wav(Buffer.concat(chunks));
      if (file.length > 120*32000+1024) throw new Error('Audio longer than two minutes');
      const form=new FormData();
      form.set('file',new Blob([file],{type:'audio/wav'}),'pedido.wav');
      form.set('model','gpt-transcribe');form.set('language','es');
      const transcript=await (await checked('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+openaiKey},body:form})).json();
      return typeof transcript.text === 'string' ? transcript.text.trim() : '';
    }
  };
}
