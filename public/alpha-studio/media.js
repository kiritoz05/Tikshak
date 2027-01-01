// Local source inspection and SDR color conversion. No network/API use.
const MediaTools=(()=>{
 const even=n=>Math.max(2,Math.round(n/2)*2);
 const str=(d,o)=>String.fromCharCode(d.getUint8(o),d.getUint8(o+1),d.getUint8(o+2),d.getUint8(o+3));
 function boxList(d,start=0,end=d.byteLength){let out=[];for(let pos=start;pos+8<=end;){let len=d.getUint32(pos),head=8;const type=str(d,pos+4);if(len===1){if(pos+16>end)break;const hi=d.getUint32(pos+8),lo=d.getUint32(pos+12);len=hi*4294967296+lo;head=16}else if(len===0)len=end-pos;if(len<head||!Number.isSafeInteger(len)||pos+len>end)break;out.push({type,start:pos+head,end:pos+len});pos+=len}return out}
 const child=(d,b,t)=>boxList(d,b.start,b.end).find(x=>x.type===t);
 async function detectFps(file){
  try{let pos=0,moov=null;while(pos+8<=file.size){let h=new DataView(await file.slice(pos,pos+16).arrayBuffer());let n=h.getUint32(0),head=8;const type=str(h,4);if(n===1){n=h.getUint32(8)*4294967296+h.getUint32(12);head=16}else if(n===0)n=file.size-pos;if(n<head||!Number.isSafeInteger(n)||pos+n>file.size)break;if(type==='moov'){if(n>24*1024*1024)return null;moov=new DataView(await file.slice(pos+head,pos+n).arrayBuffer());break}pos+=n}
   if(!moov)return null;for(const tr of boxList(moov).filter(x=>x.type==='trak')){const mdia=child(moov,tr,'mdia');if(!mdia)continue;const hdlr=child(moov,mdia,'hdlr'),mdhd=child(moov,mdia,'mdhd'),minf=child(moov,mdia,'minf');if(!hdlr||!mdhd||!minf||hdlr.start+12>hdlr.end||str(moov,hdlr.start+8)!=='vide')continue;const stbl=child(moov,minf,'stbl'),stts=stbl&&child(moov,stbl,'stts');if(!stts||stts.start+8>stts.end)continue;const offset=moov.getUint8(mdhd.start)===1?20:12;if(mdhd.start+offset+4>mdhd.end)continue;const scale=moov.getUint32(mdhd.start+offset),entries=moov.getUint32(stts.start+4);if(!scale||entries>(stts.end-stts.start-8)/8)continue;let frames=0,ticks=0,min=Infinity,max=0;for(let i=0;i<entries;i++){let p=stts.start+8+i*8,n=moov.getUint32(p),dt=moov.getUint32(p+4);if(!n||!dt)continue;frames+=n;ticks+=n*dt;min=Math.min(min,dt);max=Math.max(max,dt)}if(frames&&ticks){let fps=frames*scale/ticks;return {fps,variable:max-min>Math.max(2,(ticks/frames)*.05),frames}}}
  }catch{}return null
 }
 function targetFps(detected){if(!detected||!Number.isFinite(detected.fps)||detected.fps<1||detected.fps>120)return 30;const options=[15,24000/1001,24,25,30000/1001,30,48,50,60000/1001,60,120000/1001,120];let nearest=options.reduce((a,b)=>Math.abs(b-detected.fps)<Math.abs(a-detected.fps)?b:a);return Math.abs(nearest-detected.fps)<.18?nearest:Math.round(detected.fps*1000)/1000}
 function aspect(w,h,mode){if(mode==='auto')return w>0&&h>0?w/h:9/16;const [a,b]=mode.split(':').map(Number);return a>0&&b>0?a/b:9/16}
 function outputSize(w,h,ratio,res,customW=0,customH=0){if(res==='custom')return {w:even(customW),h:even(customH)};if(res==='original'&&w>0&&h>0&&Math.abs(w/h-ratio)<.001)return {w:even(w),h:even(h)};const short=res==='original'?(w&&h?Math.min(w,h):720):Math.max(2,Number(res)||720);return ratio<=1?{w:even(short),h:even(short/ratio)}:{w:even(short*ratio),h:even(short)}}
 function rgbaToI420(rgba,w,h){if(w%2||h%2)throw Error('I420 necesita dimensiones pares.');const count=w*h,quarter=count/4,out=new Uint8Array(count+quarter*2);let ci=0;
  for(let y=0;y<h;y+=2){for(let x=0;x<w;x+=2){let rr=0,gg=0,bb=0;for(let j=0;j<2;j++){for(let k=0;k<2;k++){const i=(y+j)*w+x+k,p=i*4,r=rgba[p],g=rgba[p+1],b=rgba[p+2];out[i]=Math.min(235,Math.max(16,16+Math.round(.182586*r+.614231*g+.062007*b)));rr+=r;gg+=g;bb+=b}}
   rr/=4;gg/=4;bb/=4;out[count+ci]=Math.min(240,Math.max(16,128+Math.round(-.100644*rr-.338572*gg+.439216*bb)));out[count+quarter+ci]=Math.min(240,Math.max(16,128+Math.round(.439216*rr-.398942*gg-.040274*bb)));ci++}}
  return out
 }
 return {detectFps,targetFps,aspect,outputSize,rgbaToI420}
})();
if(typeof module!=='undefined')module.exports=MediaTools;
