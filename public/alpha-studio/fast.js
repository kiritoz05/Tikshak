// Incremental local MP4/AVC reader; falls back to native HTMLVideoElement for other containers/tracks.
const FastMedia=(()=>{
 const str=(d,p)=>String.fromCharCode(d.getUint8(p),d.getUint8(p+1),d.getUint8(p+2),d.getUint8(p+3)),wait=ms=>new Promise(r=>setTimeout(r,ms));
 function boxes(d,a=0,b=d.byteLength){let out=[];for(let p=a;p+8<=b;){let n=d.getUint32(p),head=8,t=str(d,p+4);if(n===1){if(p+16>b)break;n=d.getUint32(p+8)*4294967296+d.getUint32(p+12);head=16}else if(!n)n=b-p;if(n<head||!Number.isSafeInteger(n)||p+n>b)break;out.push({type:t,start:p+head,end:p+n});p+=n}return out}
 const sub=(d,b,t)=>b&&boxes(d,b.start,b.end).find(x=>x.type===t);
 const requireBox=(b,n)=>{if(!b)throw Error('Sin '+n);return b};
 function checked(d,b,p,n){if(p<b.start||p+n>b.end)throw Error('MP4 incompleto');return p}
 function u(d,b,p){return d.getUint32(checked(d,b,p,4))}
 async function moov(file){for(let p=0;p+8<=file.size;){const d=new DataView(await file.slice(p,p+16).arrayBuffer());let n=d.getUint32(0),head=8,t=str(d,4);if(n===1){n=d.getUint32(8)*4294967296+d.getUint32(12);head=16}else if(!n)n=file.size-p;if(n<head||!Number.isSafeInteger(n)||p+n>file.size)break;if(t==='moov'){if(n>32*1024*1024)throw Error('Índice MP4 grande');return new DataView(await file.slice(p+head,p+n).arrayBuffer())}p+=n}throw Error('MP4 sin índice')}
 function runs(d,b,count,kind){let out=new Float64Array(count),entries=u(d,b,b.start+4),index=0;for(let i=0;i<entries;i++){let o=b.start+8+i*8,n=u(d,b,o),v=kind==='signed'?d.getInt32(checked(d,b,o+4,4)):u(d,b,o+4);if(index+n>count)throw Error('Tabla de tiempos inválida');out.fill(v,index,index+n);index+=n}if(index!==count)throw Error('Tabla de tiempos incompleta');return out}
 async function parse(file){
  const d=await moov(file);for(const trak of boxes(d).filter(x=>x.type==='trak')){const mdia=sub(d,trak,'mdia'),hdlr=sub(d,mdia,'hdlr');if(!hdlr||str(d,hdlr.start+8)!=='vide')continue;
   const mdhd=requireBox(sub(d,mdia,'mdhd'),'mdhd'),scale=u(d,mdhd,mdhd.start+(d.getUint8(mdhd.start)===1?20:12));if(!scale)throw Error('Escala inválida');
   const stbl=requireBox(sub(d,sub(d,mdia,'minf'),'stbl'),'stbl'),stsd=requireBox(sub(d,stbl,'stsd'),'stsd'),entry=boxes(d,stsd.start+8,stsd.end)[0];if(!entry||!['avc1','avc3'].includes(entry.type))throw Error('Solo AVC MP4 en modo rápido');
   const w=d.getUint16(checked(d,entry,entry.start+24,2)),h=d.getUint16(checked(d,entry,entry.start+26,2)),avc=boxes(d,entry.start+78,entry.end).find(b=>b.type==='avcC');if(!avc||avc.end-avc.start<7||!w||!h)throw Error('Sin configuración AVC');
   const desc=new Uint8Array(d.buffer.slice(d.byteOffset+avc.start,d.byteOffset+avc.end)),codec='avc1.'+[desc[1],desc[2],desc[3]].map(x=>x.toString(16).padStart(2,'0')).join('');
   const sz=requireBox(sub(d,stbl,'stsz'),'stsz'),count=u(d,sz,sz.start+8),fixed=u(d,sz,sz.start+4);if(!count||count>400000)throw Error('Cantidad de muestras no compatible');const sizes=new Uint32Array(count);for(let i=0;i<count;i++)sizes[i]=fixed||u(d,sz,sz.start+12+4*i);
   const co=requireBox(sub(d,stbl,'stco')||sub(d,stbl,'co64'),'stco'),chunks=u(d,co,co.start+4),wide=co.type==='co64',sc=requireBox(sub(d,stbl,'stsc'),'stsc'),entries=u(d,sc,sc.start+4);if(!entries||!chunks)throw Error('Índice de bloques vacío');
   const table=[];for(let i=0;i<entries;i++){const p=sc.start+8+i*12;table.push([u(d,sc,p),u(d,sc,p+4),u(d,sc,p+8)])}
   const offsets=new Float64Array(count);let ti=0,si=0;for(let c=1;c<=chunks;c++){while(ti+1<table.length&&table[ti+1][0]<=c)ti++;if(table[ti][2]!==1)throw Error('Varias entradas AVC');const p=co.start+8+(c-1)*(wide?8:4);let offset=wide?u(d,co,p)*4294967296+u(d,co,p+4):u(d,co,p);for(let k=0;k<table[ti][1];k++){if(si>=count||offset+sizes[si]>file.size)throw Error('Muestra fuera del archivo');offsets[si]=offset;offset+=sizes[si++]}}
   if(si!==count)throw Error('Índice incompleto');const dt=runs(d,requireBox(sub(d,stbl,'stts'),'stts'),count),ct=sub(d,stbl,'ctts'),cts=ct?runs(d,ct,count,d.getUint8(ct.start)===1?'signed':'unsigned'):new Float64Array(count);
   const stss=sub(d,stbl,'stss'),keys=new Uint8Array(count);if(stss){const n=u(d,stss,stss.start+4);for(let i=0;i<n;i++){const k=u(d,stss,stss.start+8+i*4)-1;if(k>=0&&k<count)keys[k]=1}}else keys.fill(1);
   let ticks=0;const samples=[];for(let i=0;i<count;i++){samples.push({index:i,offset:offsets[i],size:sizes[i],pts:Math.round((ticks+cts[i])*1e6/scale),duration:Math.max(1,Math.round(dt[i]*1e6/scale)),key:!!keys[i]});ticks+=dt[i]}
   const order=samples.slice().sort((a,b)=>a.pts-b.pts);for(let i=1;i<count;i++)if(order[i-1].pts===order[i].pts)throw Error('PTS duplicados');
   let origin=order[0].pts;const elst=sub(d,sub(d,trak,'edts'),'elst');if(elst){const n=u(d,elst,elst.start+4);if(n!==1)throw Error('Ediciones complejas: modo compatible');const ver=d.getUint8(elst.start),o=elst.start+8+(ver===1?8:4),media=ver===1?Number(d.getBigInt64(checked(d,elst,o,8))):d.getInt32(checked(d,elst,o,4));if(media<0)throw Error('Edición vacía');origin=Math.round(media*1e6/scale)}
   return {width:w,height:h,desc,codec,samples,order,origin,seconds:ticks/scale};
  }throw Error('Sin pista de video');
 }
 class Reader{
  constructor(file,meta,config){this.file=file;this.meta=meta;this.config=config;this.frames=new Map();this.index=-1;this.last=-Infinity;this.want=-Infinity;this.fed=0;this.received=0;this.flushed=false;this.error=null;
   this.decoder=new VideoDecoder({output:f=>{this.received++;if(f.timestamp<this.want){f.close();return}const old=this.frames.get(f.timestamp);if(old)old.close();this.frames.set(f.timestamp,f)},error:e=>{this.error=e}});this.decoder.configure(config)}
  static async open(file,w,h){if(!globalThis.VideoDecoder||!globalThis.EncodedVideoChunk)throw Error('Sin WebCodecs');const m=await parse(file);if(m.width!==w||m.height!==h)throw Error('Video rotado o dimensiones diferentes');const cfg={codec:m.codec,codedWidth:m.width,codedHeight:m.height,description:m.desc,hardwareAcceleration:'no-preference'};if(!(await VideoDecoder.isConfigSupported(cfg)).supported)throw Error('Decodificador no compatible');return new Reader(file,m,cfg)}
  close(){for(const f of this.frames.values())f.close();this.frames.clear();if(this.decoder.state!=='closed')this.decoder.close()}
  target(t){const p=Math.round(t*1e6)+this.meta.origin,arr=this.meta.order;let lo=0,hi=arr.length;while(lo<hi){let mid=(lo+hi)>>1;if(arr[mid].pts<=p)lo=mid+1;else hi=mid}return arr[Math.max(0,lo-1)]}
  async at(t,cancel=()=>{}){const target=this.target(t),want=target.pts;if(want<this.last)throw Error('Retroceso de decodificación');this.last=want;this.want=want;for(const [ts,f] of this.frames)if(ts<want){f.close();this.frames.delete(ts)}
   if(this.index<0){let i=target.index;while(i>0&&!this.meta.samples[i].key)i--;if(!this.meta.samples[i].key)throw Error('Sin fotograma clave');this.index=i}
   const deadline=performance.now()+12000;
   while(!this.frames.has(want)){cancel();if(this.error)throw this.error;if(performance.now()>deadline)throw Error('Decodificador lento');if(this.index<this.meta.samples.length&&this.decoder.decodeQueueSize<5&&this.fed-this.received<24){const s=this.meta.samples[this.index++];const data=await this.file.slice(s.offset,s.offset+s.size).arrayBuffer();cancel();this.decoder.decode(new EncodedVideoChunk({type:s.key?'key':'delta',timestamp:s.pts,duration:s.duration,data}));this.fed++;continue}
    if(this.index===this.meta.samples.length&&!this.flushed){this.flushed=true;const left=Math.max(1,deadline-performance.now());let timer;try{await Promise.race([this.decoder.flush(),new Promise((_,r)=>{timer=setTimeout(()=>r(Error('Decodificación final agotada')),left)})])}finally{clearTimeout(timer)}continue}
    if(this.flushed&&!this.frames.has(want))throw Error('Fotograma no entregado');await wait(3)
   }const frame=this.frames.get(want);if(frame.displayWidth!==this.meta.width||frame.displayHeight!==this.meta.height)throw Error('Geometría del decodificador no coincide');return frame
  }
 }
 return {parse,Reader}
})();
if(typeof module!=='undefined')module.exports=FastMedia;
