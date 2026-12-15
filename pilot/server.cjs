'use strict';
const {pilot}=require('./pilot.cjs');
async function audio(file,env,send=fetch){
  const signal=AbortSignal.timeout(10000);
  const response=await send('https://www.call2all.co.il/ym/api/DownloadFile',{
    method:'POST',body:new URLSearchParams({token:env.YEMOT_TOKEN,path:'ivr2:9/'+file+'.wav'}),
    signal,redirect:'error'});
  if(!response.ok) throw Error('download');
  let size=0;
  const chunks=[];
  for await(const chunk of response.body){
    size+=chunk.length;
    if(size>1200000) throw Error('size');
    chunks.push(chunk);
  }
  const wav=Buffer.concat(chunks);
  if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE') throw Error('wav');
  const data=new FormData();
  data.set('file',new Blob([wav],{type:'audio/wav'}),'expense.wav');
  data.set('model','whisper-large-v3-turbo');
  data.set('language','he');
  const result=await send('https://api.groq.com/openai/v1/audio/transcriptions',{
    method:'POST',headers:{Authorization:'Bearer '+env.GROQ_API_KEY},body:data,signal,redirect:'error'});
  if(!result.ok) throw Error('speech');
  return (await result.json()).text;
}
module.exports={audio};
if(require.main===module){
  const env=process.env;
  if(!env.GROQ_API_KEY||!env.YEMOT_TOKEN) throw Error('Missing credentials');
  const handle=pilot(env,file=>audio(file,env));
  require('node:http').createServer(async(req,res)=>{
    res.setHeader('Content-Type','text/plain; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    try{
      if(req.method!=='POST'||req.url!=='/pilot') throw Error();
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>8192) throw Error();}
      const params=new URLSearchParams(body);
      if(new Set(params.keys()).size!==params.size) throw Error();
      res.end(await handle(Object.fromEntries(params)));
    }catch{res.writeHead(400);res.end('go_to_folder=hangup');}
  }).listen(8099,'127.0.0.1');
}
