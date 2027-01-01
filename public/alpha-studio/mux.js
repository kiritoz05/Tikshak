// Minimal ISO BMFF writer for timestamp-ordered AVC and optional AAC-LC.
const MP4=(()=>{
 const U8=(...a)=>new Uint8Array(a), U16=n=>U8(n>>>8,n), U24=n=>U8(n>>>16,n>>>8,n), U32=n=>U8(n>>>24,n>>>16,n>>>8,n), str=s=>new TextEncoder().encode(s);
 const cat=(...xs)=>{xs=xs.flat();const o=new Uint8Array(xs.reduce((n,x)=>n+x.length,0));let p=0;for(const x of xs){o.set(x,p);p+=x.length}return o};
 const z=n=>new Uint8Array(n), box=(t,...a)=>{let b=cat(...a);return cat(U32(b.length+8),str(t),b)}, full=(t,v,f,...a)=>box(t,U8(v),U24(f),...a);
 const matrix=cat(U32(65536),U32(0),U32(0),U32(0),U32(65536),U32(0),U32(0),U32(0),U32(0x40000000));
 const descriptor=(tag,data)=>{let a=[data.length&127],n=data.length>>>7;while(n){a.unshift((n&127)|128);n>>>=7}return cat(U8(tag,...a),data)};
 function avc(w,h,desc,color){const colr=color?box('colr',str('nclx'),U16(color.primaries),U16(color.transfer),U16(color.matrix),U8(color.fullRange?128:0)):z(0);return box('avc1',z(6),U16(1),z(16),U16(w),U16(h),U32(0x00480000),U32(0x00480000),U32(0),U16(1),z(32),U16(24),U16(0xffff),box('avcC',desc),colr)}
 function aac(a){let d=descriptor(3,cat(U16(2),U8(0),descriptor(4,cat(U8(0x40,0x15),U24(0),U32(128000),U32(128000),descriptor(5,a.desc))),descriptor(6,U8(2))));return box('mp4a',z(6),U16(1),z(8),U16(a.channels),U16(16),z(4),U32(a.rate*65536),full('esds',0,0,d))}
 function track(t,id,offset,movieDur){const video=id===1, durations=t.durations||Array(t.count).fill(t.delta), dur=durations.reduce((x,y)=>x+y,0);
 const runs=[];for(const d of durations){const last=runs[runs.length-1];if(last&&last[1]===d)last[0]++;else runs.push([1,d])}
 const tk=full('tkhd',0,7,U32(0),U32(0),U32(id),U32(0),U32(movieDur),z(8),U16(0),U16(0),U16(video?0:256),U16(0),matrix,U32(video?t.w*65536:0),U32(video?t.h*65536:0));
 const md=full('mdhd',0,0,U32(0),U32(0),U32(t.scale),U32(dur),U16(0x55c4),U16(0));
 const hd=full('hdlr',0,0,U32(0),str(video?'vide':'soun'),z(12),str(video?'VideoHandler\0':'SoundHandler\0'));
 const media=video?full('vmhd',0,1,z(8)):full('smhd',0,0,z(4));
 const di=box('dinf',full('dref',0,0,U32(1),full('url ',0,1)));
 const list=[full('stsd',0,0,U32(1),video?avc(t.w,t.h,t.desc,t.colr):aac(t)),full('stts',0,0,U32(runs.length),...runs.flatMap(([n,d])=>[U32(n),U32(d)])),full('stsc',0,0,U32(1),U32(1),U32(t.count),U32(1)),full('stsz',0,0,U32(0),U32(t.count),...t.samples.map(x=>U32(x.data.length))),full('stco',0,0,U32(1),U32(offset))];
 if(video) {const keys=t.samples.map((x,i)=>x.key?i+1:0).filter(Boolean);list.push(full('stss',0,0,U32(keys.length),...keys.map(U32)))}
 return box('trak',tk,box('mdia',md,hd,box('minf',media,di,box('stbl',...list))))}
 function mux(v,a){
  v={...v,count:v.samples.length,scale:120000,delta:Math.round(120000/v.fps),durations:v.samples.map((_,i)=>Math.round((i+1)*120000/v.fps)-Math.round(i*120000/v.fps))};const duration=Math.round(v.count/v.fps*1000);
  if(a){let left=Math.min(a.targetSamples||Math.round(v.count/v.fps*a.rate),Math.round(v.count/v.fps*a.rate)),samples=[],durations=[];
   for(const s of a.samples){if(left<=0)break;let d=Math.round((s.duration||1024e6/a.rate)*a.rate/1e6);if(d<=0||d>4096)d=1024;d=Math.min(d,left);samples.push(s);durations.push(d);left-=d}
   a=samples.length?{...a,samples,durations,count:samples.length,scale:a.rate,delta:1024}:null
  }
  const ftyp=box('ftyp',str('isom'),U32(512),str('isomiso2avc1mp41'));const mvhd=full('mvhd',0,0,U32(0),U32(0),U32(1000),U32(duration),U32(65536),U16(256),z(10),matrix,z(24),U32(a?3:2));
  const moov=(vo,ao)=>box('moov',mvhd,track(v,1,vo,duration),...(a?[track(a,2,ao,Math.min(duration,Math.round(a.durations.reduce((x,y)=>x+y,0)/a.rate*1000)))]:[]));let m=moov(0,0), vs=v.samples.reduce((s,x)=>s+x.data.length,0), as=a?a.samples.reduce((s,x)=>s+x.data.length,0):0;let off=ftyp.length+m.length+8;m=moov(off,off+vs);if(vs+as+8>0xffffffff)throw Error('Archivo demasiado grande');return new Blob([ftyp,m,U32(vs+as+8),str('mdat'),...v.samples.map(x=>x.data),...(a?a.samples.map(x=>x.data):[])],{type:'video/mp4'})
 }
 return {mux}
})();
if(typeof module!=='undefined')module.exports=MP4;
