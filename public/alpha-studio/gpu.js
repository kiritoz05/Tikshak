// GPU mask compositor for premultiplied alpha packed side-by-side MP4.
// Input may be HTMLVideoElement or VideoFrame. CPU fallback remains in app.js.
const FastFX=(()=>{
 let state=null,failed=false;
 function make(){
  const canvas=document.createElement('canvas'),g=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true,antialias:false,depth:false,stencil:false});if(!g)throw Error('WebGL no disponible');
  const vertex='attribute vec2 p; varying vec2 uv; void main(){uv=(p+1.0)*0.5;gl_Position=vec4(p,0.,1.);}';
  const frag='precision highp float; varying vec2 uv; uniform sampler2D src; uniform vec2 size; uniform float mode; uniform float sharpen; vec3 pix(vec2 p){return texture2D(src,clamp(p,vec2(.5)/size,vec2(1.)-vec2(.5)/size)).rgb;} void main(){vec2 t=vec2(uv.x,1.0-uv.y); if(mode<.5){vec3 c=pix(t);vec2 q=1./size;vec3 avg=(pix(t+vec2(q.x,0.))+pix(t-vec2(q.x,0.))+pix(t+vec2(0.,q.y))+pix(t-vec2(0.,q.y)))*.25;float edge=dot(c-avg,vec3(.2126,.7152,.0722));gl_FragColor=vec4(clamp(c+vec3(edge*sharpen),0.,1.),1.);return;}float x=clamp(t.x*.5,.5/size.x,.5-.5/size.x); vec2 cl=vec2(x,t.y);vec2 cr=vec2(x+.5,t.y);vec3 rgb=mode>1.5&&mode<2.5?pix(cr):pix(cl);vec3 matte=mode>1.5&&mode<2.5?pix(cl):pix(cr);float a=dot(matte,vec3(.333333));if(a<.009)a=0.;if(a>.991)a=1.; vec3 prem=mode>2.5?rgb*a:min(rgb,vec3(a));gl_FragColor=vec4(prem,a);}';
  function shader(type,src){let x=g.createShader(type);g.shaderSource(x,src);g.compileShader(x);if(!g.getShaderParameter(x,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(x));return x}
  const prog=g.createProgram();g.attachShader(prog,shader(g.VERTEX_SHADER,vertex));g.attachShader(prog,shader(g.FRAGMENT_SHADER,frag));g.linkProgram(prog);if(!g.getProgramParameter(prog,g.LINK_STATUS))throw Error(g.getProgramInfoLog(prog));g.useProgram(prog);
  const b=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW);const pos=g.getAttribLocation(prog,'p');g.enableVertexAttribArray(pos);g.vertexAttribPointer(pos,2,g.FLOAT,false,0,0);
  const t=g.createTexture();g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,t);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,false);
  return {canvas,g,prog,uMode:g.getUniformLocation(prog,'mode'),uSize:g.getUniformLocation(prog,'size'),uSharp:g.getUniformLocation(prog,'sharpen'),tex:t}
 }
 function draw(src,w,h,mode='normal',sharpen=0){if(failed)return null;try{if(!state)state=make();const {canvas,g,prog,uMode,uSize,uSharp,tex}=state;if(g.isContextLost())throw Error('GPU no disponible');const sw=src.videoWidth||src.displayWidth||src.width,sh=src.videoHeight||src.displayHeight||src.height;if(!sw||!sh)return null;if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;g.viewport(0,0,w,h);g.useProgram(prog);g.bindTexture(g.TEXTURE_2D,tex);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,src);g.uniform1f(uMode,{normal:0,packed:1,packedRight:2,straight:3}[mode]||0);g.uniform2f(uSize,sw,sh);g.uniform1f(uSharp,sharpen);g.drawArrays(g.TRIANGLE_STRIP,0,4);if(g.getError()!==g.NO_ERROR)return null;return canvas}catch(e){return null}}
 function available(){if(failed)return false;try{if(!state)state=make();return true}catch{failed=true;return false}}
 return {draw,available}
})();
