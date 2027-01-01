'use strict';
const $=id=>document.getElementById(id), preview=$('preview'), timeline=$('timeline'), exp=$('export'), state={base:null,layers:[],playing:false,busy:false,cancel:false,t:0,download:null,queued:false};
const cv=(w,h)=>{let c=document.createElement('canvas');c.width=w;c.height=h;return c};
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x)), pause=ms=>new Promise(r=>setTimeout(r,ms));
function status(s,err=false){$('status').textContent=s;$('status').className=err?'error':''}
function fmt(t){return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')}
function updateTime(){timeline.value=state.t;$('time').textContent=fmt(state.t)+' / '+fmt(state.base?.video.duration||0)}
function ev(el,ok,fail='error',timeout=18000){return new Promise((res,rej)=>{let timer;const cleanup=()=>{clearTimeout(timer);el.removeEventListener(ok,yes);el.removeEventListener(fail,no)};const yes=()=>{cleanup();res()};const no=()=>{cleanup();rej(new Error('No se pudo leer el video ('+ok+').'))};el.addEventListener(ok,yes,{once:true});el.addEventListener(fail,no,{once:true});timer=setTimeout(no,timeout)})}
function importMessage(s,err=false){const el=$('importStatus');el.textContent=s;el.classList.toggle('error',err);status(s,err)}
async function load(file){
 const v=document.createElement('video');v.preload='auto';v.muted=true;v.defaultMuted=true;v.playsInline=true;v.setAttribute('playsinline','');v.setAttribute('webkit-playsinline','');
 const url=URL.createObjectURL(file);
 try{
   v.src=url;v.load();
   // Some Android browsers never emit loadeddata for a paused, detached video.
   // Poll state instead; explicitly request initial decoding if metadata arrives first.
   const until=performance.now()+30000;let attempted=false;
   while(v.readyState<2&&performance.now()<until){
     if(v.error)throw Error('El navegador no puede decodificar este archivo (código '+v.error.code+').');
     if(v.readyState>=1&&!attempted){attempted=true;v.play().then(()=>v.pause()).catch(()=>{});}
     await pause(100);
   }
   v.pause();
   if(v.readyState<2)throw Error('No se pudo cargar el primer fotograma. Prueba un MP4 H.264 en Chrome.');
   if(!Number.isFinite(v.duration)||v.duration<=0||!v.videoWidth)throw Error('Duración o resolución inválida.');
   return {file,video:v,url,buf:cv(1,1),out:cv(1,1)}
 }catch(e){v.removeAttribute('src');v.load();URL.revokeObjectURL(url);throw Error(file.name+': '+e.message)}
}
function release(o){if(o){o.video.removeAttribute('src');o.video.load();URL.revokeObjectURL(o.url)}}
async function seek(v,t){t=clamp(t,0,Math.max(0,v.duration-.001));if(Math.abs(v.currentTime-t)<.001&&v.readyState>=2&&!v.seeking)return;let p=ev(v,'seeked');v.currentTime=t;await p;if(v.readyState<2)await ev(v,'loadeddata')}
function cover(ctx,v,w,h){const s=Math.max(w/v.videoWidth,h/v.videoHeight),dw=v.videoWidth*s,dh=v.videoHeight*s;ctx.drawImage(v,(w-dw)/2,(h-dh)/2,dw,dh)}
function prepareLayer(l,w,h){
 let v=l.video, sw=v.videoWidth,sh=v.videoHeight; const packed=l.mode==='packed'||l.mode==='straight'||l.mode==='packedRight';
 const fw=packed?Math.floor(sw/2):sw; const dw=w*l.scale/100,dh=dw*sh/fw;
 if(!packed)return {source:v,w:dw,h:dh};
 const rw=Math.max(2,Math.min(fw,Math.round(dw))),rh=Math.max(2,Math.min(sh,Math.round(dh)));
 if(l.buf.width!==rw*2||l.buf.height!==rh){l.buf.width=rw*2;l.buf.height=rh;l.out.width=rw;l.out.height=rh}
 const b=l.buf.getContext('2d',{willReadFrequently:true});b.drawImage(v,0,0,sw,sh,0,0,rw*2,rh);
 const d=b.getImageData(0,0,rw*2,rh).data, o=l.out.getContext('2d'), img=o.createImageData(rw,rh), p=img.data, reverse=l.mode==='packedRight';
 for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){const c=(y*rw*2+x+(reverse?rw:0))*4,m=(y*rw*2+x+(reverse?0:rw))*4,k=(y*rw+x)*4;let a=Math.round((d[m]+d[m+1]+d[m+2])/3);if(a<=2)a=0;if(a>=253)a=255;const gain=l.mode==='straight'?1:a?255/a:0;p[k]=d[c]*gain;p[k+1]=d[c+1]*gain;p[k+2]=d[c+2]*gain;p[k+3]=a}
 o.putImageData(img,0,0);return {source:l.out,w:dw,h:dh}
}
async function render(canvas,t){
 const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);if(!state.base)return;
 const active=state.layers.filter(l=>t>=l.start && t-l.start<Math.min(l.duration,l.video.duration));
 await Promise.all([seek(state.base.video,t),...active.map(l=>seek(l.video,t-l.start))]); cover(ctx,state.base.video,w,h);
 for(const l of active){const a=prepareLayer(l,w,h);ctx.globalAlpha=l.opacity/100;ctx.drawImage(a.source,(w-a.w)/2+w*l.x/100,(h-a.h)/2+h*l.y/100,a.w,a.h)}ctx.globalAlpha=1;
}
let renderPromise=Promise.resolve(), pending=false;
function queuePreview(){if(state.busy)return;pending=true;renderPromise=renderPromise.then(async()=>{if(!pending||state.busy)return;pending=false;try{await render(preview,state.t)}catch(e){status(e.message,true)}})}
function stop(){state.playing=false;$('play').textContent='▶'}
function layerUI(){const box=$('layers');box.replaceChildren();if(!state.layers.length){const p=document.createElement('p');p.className='muted';p.textContent='Agrega MP4 con alfa lateral o WebM transparente.';box.append(p);return}
 state.layers.forEach((l,i)=>{let div=document.createElement('div');div.className='layer';let head=document.createElement('div');head.className='layerhead';const name=document.createElement('strong');name.textContent=l.file.name;head.append(name);
 const btn=(txt,fn)=>{let b=document.createElement('button');b.className='mini';b.textContent=txt;b.onclick=fn;head.append(b)};
 btn('↑',()=>{if(i>0){[state.layers[i-1],state.layers[i]]=[state.layers[i],state.layers[i-1]];layerUI();queuePreview()}});btn('↓',()=>{if(i<state.layers.length-1){[state.layers[i+1],state.layers[i]]=[state.layers[i],state.layers[i+1]];layerUI();queuePreview()}});btn('✕',async()=>{stop();await renderPromise;const idx=state.layers.indexOf(l);if(idx>=0){state.layers.splice(idx,1);release(l)}layerUI();queuePreview()});div.append(head);
 const grid=document.createElement('div');grid.className='fieldgrid';
 let lab=document.createElement('label');lab.className='wide';lab.textContent='Tipo de transparencia';let sel=document.createElement('select');[['packed','Alfa lateral (máscara derecha)'],['packedRight','Alfa lateral (máscara izquierda)'],['straight','Alfa lateral (RGB no premultiplicado)'],['native','WebM con alfa / video normal']].forEach(([v,t])=>{let op=document.createElement('option');op.value=v;op.textContent=t;sel.append(op)});sel.value=l.mode;sel.onchange=()=>{l.mode=sel.value;queuePreview()};lab.append(sel);grid.append(lab);
 const field=(label,key,min,max,step)=>{const a=document.createElement('label');a.textContent=label;let n=document.createElement('input');n.type='number';n.min=min;n.max=max;n.step=step;n.value=l[key];n.onchange=()=>{l[key]=clamp(Number(n.value)||0,min,max);n.value=l[key];if(key==='start'){state.t=clamp(l.start,0,state.base?.video.duration||0);updateTime()}queuePreview()};a.append(n);grid.append(a)};
 field('Inicio (s)','start',0,36000,.1);field('Duración (s)','duration',.033,l.video.duration,.1);field('Tamaño (%)','scale',5,250,5);field('Opacidad (%)','opacity',0,100,5);field('Posición X (%)','x',-100,100,5);field('Posición Y (%)','y',-100,100,5);div.append(grid);box.append(div)})
}
$('baseInput').onchange=async e=>{stop();if(!e.target.files[0])return;try{$('baseName').textContent='Seleccionado: '+e.target.files[0].name;importMessage('Leyendo video base…');let b=await load(e.target.files[0]);await renderPromise;release(state.base);state.base=b;state.t=0;timeline.max=b.video.duration;updateTime();$('empty').hidden=true;$('baseName').textContent=b.file.name+' · '+b.video.duration.toFixed(2)+' s';exp.disabled=false;importMessage('Video base listo.');queuePreview()}catch(err){importMessage(err.message,true)}finally{e.target.value=''}};
$('overInput').onchange=async e=>{stop();for(const f of e.target.files){try{importMessage('Leyendo '+f.name+'…');let l=await load(f);let ratio=l.video.videoWidth/l.video.videoHeight;Object.assign(l,{start:state.t,duration:l.video.duration,scale:100,opacity:100,x:0,y:0,mode:f.name.toLowerCase().endsWith('.webm')||ratio<.8?'native':'packed'});state.layers.push(l)}catch(err){importMessage(err.message,true)}}layerUI();queuePreview();e.target.value='';if(state.layers.length)importMessage('Superposiciones listas. Ajusta inicio, tamaño y posición.')};
timeline.oninput=()=>{stop();state.t=Number(timeline.value);updateTime();queuePreview()};
$('play').onclick=async()=>{if(!state.base||state.busy)return;if(state.playing){stop();return}if(state.t>=state.base.video.duration-.04)state.t=0;state.playing=true;$('play').textContent='Ⅱ';while(state.playing&&!state.busy&&state.t<state.base.video.duration){let start=performance.now();queuePreview();await renderPromise;await pause(Math.max(0,1000/15-(performance.now()-start)));if(!state.playing)break;state.t=Math.min(state.base.video.duration,state.t+1/15);updateTime()}stop()};
function checkCancelled(){if(state.cancel)throw Error('Exportación cancelada.');}
function bytes(x){const b=new Uint8Array(x.byteLength);x.copyTo(b);return b}
function setBusy(on){state.busy=on;for(const el of document.querySelectorAll('input,select,button')){if(el.id!=='cancel')el.disabled=on}exp.disabled=on||!state.base;$('cancel').hidden=!on;$('progress').hidden=!on}
async function encodeAudio(duration){
 if(!$('audio').checked)return null;if(!window.AudioEncoder)throw Error('Tu navegador no permite codificar audio AAC. Desmarca conservar audio o usa otro navegador.');
 let context=new AudioContext({sampleRate:48000}), audio;try{audio=await context.decodeAudioData(await state.base.file.arrayBuffer())}catch(e){throw Error('No se pudo leer el audio del video base. Si no tiene audio, desmarca “Conservar audio” y vuelve a exportar.')}finally{await context.close()}
 const rate=audio.sampleRate,channels=Math.min(audio.numberOfChannels,2),cfg={codec:'mp4a.40.2',sampleRate:rate,numberOfChannels:channels,bitrate:128000};
 if(!(await AudioEncoder.isConfigSupported(cfg)).supported)throw Error('AAC no está disponible en este dispositivo. Puedes exportar sin audio y añadirlo en CapCut.');
 let samples=[], desc, error;let enc=new AudioEncoder({output:(chunk,meta)=>{samples.push({data:bytes(chunk)});if(meta?.decoderConfig?.description)desc=new Uint8Array(meta.decoderConfig.description)},error:e=>error=e});enc.configure(cfg);
 try{const count=Math.min(audio.length,Math.ceil(duration*rate));for(let i=0;i<count;i+=1024){checkCancelled();if(error)throw error;let p=new Float32Array(1024*channels);for(let c=0;c<channels;c++)p.set(audio.getChannelData(c).subarray(i,Math.min(i+1024,count)),c*1024);let data=new AudioData({format:'f32-planar',sampleRate:rate,numberOfFrames:1024,numberOfChannels:channels,timestamp:Math.round(i*1e6/rate),data:p});enc.encode(data);data.close();if(enc.encodeQueueSize>12)await enc.flush()}await enc.flush();if(error)throw error;if(!desc||!samples.length)throw Error('No se pudo codificar el audio.');return {samples,desc,rate,channels}}finally{enc.close()}
}
async function verify(blob,expected,w,h){let url=URL.createObjectURL(blob),v=document.createElement('video');v.muted=true;v.preload='auto';try{const p=ev(v,'loadeddata');v.src=url;await p;if(v.videoWidth!==w||v.videoHeight!==h||Math.abs(v.duration-expected)>.12)throw Error('Validación fallida: duración o resolución diferente.');await seek(v,Math.max(0,expected-.09));return v.duration}finally{v.removeAttribute('src');URL.revokeObjectURL(url)}}
exp.onclick=async()=>{if(!state.base||state.busy)return;stop();await renderPromise;const wantsAudio=$('audio').checked;state.cancel=false;setBusy(true);$('download').hidden=true;$('progress').value=0;let encoder;try{
 if(!window.VideoEncoder||!window.VideoFrame)throw Error('WebCodecs no está disponible. Abre esta web en Chrome Android actualizado.');
 const w=Number($('res').value),h=w*16/9,fps=Number($('fps').value),count=Math.ceil(state.base.video.duration*fps-0.0001),duration=count/fps;
 if(count>18000)throw Error('Para esta primera versión, exporta un tramo de hasta 10 minutos a 30 FPS.');
 const canvas=cv(w,h);let samples=[],desc,error,previous=-1,config;
 for(const codec of (w<=720&&fps<=30?['avc1.42001f','avc1.420028','avc1.4d0028','avc1.640028','avc1.420033']:['avc1.42002a','avc1.4d002a','avc1.64002a','avc1.420033'])){const cfg={codec,width:w,height:h,framerate:fps,bitrate:w>=1080?10e6:w>=720?6e6:3e6,latencyMode:'realtime',avc:{format:'avc'}};try{if((await VideoEncoder.isConfigSupported(cfg)).supported){config=cfg;break}}catch{}}
 if(!config)throw Error('Este navegador no dispone de codificador H.264 compatible. Prueba 540p u otro dispositivo.');
 status('Preparando exportación · '+count+' fotogramas.');let audio=null;if(wantsAudio){status('Procesando audio original…');audio=await encodeAudio(duration)}
 encoder=new VideoEncoder({output:(chunk,meta)=>{if(chunk.timestamp<=previous){error=Error('El codificador entregó fotogramas fuera de orden.');return}previous=chunk.timestamp;samples.push({data:bytes(chunk),key:chunk.type==='key',timestamp:chunk.timestamp});if(meta?.decoderConfig?.description)desc=new Uint8Array(meta.decoderConfig.description)},error:e=>error=e});
 encoder.configure(config);
 for(let i=0;i<count;i++){checkCancelled();if(error)throw error;const ts=Math.round(i*1e6/fps);await render(canvas,Math.min((i+.5)/fps,state.base.video.duration-.001));const f=new VideoFrame(canvas,{timestamp:ts,duration:Math.round((i+1)*1e6/fps)-ts});encoder.encode(f,{keyFrame:i%(fps*2)===0});f.close();if(encoder.encodeQueueSize>5)await encoder.flush();$('progress').value=(i+1)/count*0.94;if(i%5===0)status('Renderizando '+(i+1)+' / '+count+' fotogramas · '+Math.round(i/count*100)+' %')}
 await encoder.flush();if(error)throw error;if(samples.length!==count||!desc)throw Error('Exportación incompleta: se esperaban '+count+' fotogramas y se recibieron '+samples.length+'. No se generó archivo.');
 for(let i=0;i<count;i++)if(Math.abs(samples[i].timestamp-Math.round(i*1e6/fps))>1)throw Error('Falló la comprobación de fotogramas.');
 checkCancelled();status('Verificando archivo MP4 y último tramo…');const blob=MP4.mux({samples,desc,w,h,fps},audio);let actual=await verify(blob,duration,w,h);checkCancelled();if(state.download)URL.revokeObjectURL(state.download);state.download=URL.createObjectURL(blob);let a=$('download');a.href=state.download;a.download='AlphaStudio_'+w+'x'+h+'_'+Date.now()+'.mp4';a.hidden=false;$('progress').value=1;status('✓ '+count+' fotogramas verificados · '+actual.toFixed(2)+' s · '+(blob.size/1e6).toFixed(1)+' MB · '+(audio?'audio incluido':'sin audio')+'. MP4 listo para descargar.');
 }catch(e){status(e.message||String(e),true)}finally{if(encoder&&encoder.state!=='closed')encoder.close();setBusy(false);queuePreview()}};
$('cancel').onclick=()=>{state.cancel=true;status('Cancelando…')};
