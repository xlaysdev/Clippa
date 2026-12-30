// WebGL2 compositor. Every buffer holds premultiplied alpha at composition resolution.
const VS = `#version 300 es
in vec2 a; uniform mat3 m; out vec2 v;
void main(){ vec3 p = m*vec3(a,1.0); gl_Position=vec4(p.xy,0.0,1.0); v = a; }`;

const HEAD = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D t; uniform vec2 res; uniform float time;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float luma(vec3 c){ return dot(c,vec3(0.2126,0.7152,0.0722)); }
vec4 S(vec2 u){ if(u.x<0.0||u.y<0.0||u.x>1.0||u.y>1.0) return vec4(0.0); return texture(t,u); }
vec4 C(vec2 u){ return texture(t,clamp(u,0.0,1.0)); }
vec3 un(vec4 c){ return c.a>0.0 ? c.rgb/c.a : vec3(0.0); }
`;
// Uniform conventions: uv origin is bottom-left; pixel parameters are composition pixels, +y down.
const FRAG = {
  copy: `uniform float alpha; void main(){ o = texture(t,v)*alpha; }`,
  gauss: `uniform vec2 dir; void main(){ vec4 s=vec4(0.0); float w=0.0; for(int i=-16;i<=16;i++){ float g=exp(-float(i*i)/72.0); s+=C(v+dir*float(i)/res)*g; w+=g;} o=s/w; }`,
  dirblur: `uniform float len; uniform float angle; void main(){ vec2 d=vec2(cos(angle),-sin(angle))*len/res; vec4 s=vec4(0.0); for(int i=0;i<48;i++) s+=C(v+d*(float(i)/47.0-0.5)); o=s/48.0; }`,
  zoomblur: `uniform float amount; void main(){ vec4 s=vec4(0.0); for(int i=0;i<40;i++){ float k=1.0-amount*float(i)/39.0; s+=C((v-0.5)*k+0.5);} o=s/40.0; }`,
  color: `uniform float brightness,contrast,saturation,exposure,temperature,tint,hue;
void main(){ vec4 c=texture(t,v); vec3 r=un(c)*pow(2.0,exposure); r+=brightness; r=(r-0.5)*(1.0+contrast)+0.5;
 r+=vec3(temperature,0.0,-temperature)*0.2; r+=vec3(tint*0.1,-tint*0.2,tint*0.1);
 float a=hue*3.14159265/180.0; vec3 k=vec3(0.57735); r=r*cos(a)+cross(k,r)*sin(a)+k*dot(k,r)*(1.0-cos(a));
 r=mix(vec3(luma(r)),r,1.0+saturation); o=vec4(clamp(r,0.0,1.0)*c.a,c.a); }`,
  chroma: `uniform vec3 color; uniform float tolerance,softness,spill;
vec2 cc(vec3 c){ return vec2(-0.1146*c.r-0.3854*c.g+0.5*c.b, 0.5*c.r-0.4542*c.g-0.0458*c.b); }
void main(){ vec4 c=texture(t,v); vec3 r=un(c); float d=distance(cc(r),cc(color)); float a=smoothstep(tolerance,tolerance+softness+0.001,d);
 float edge=1.0-smoothstep(tolerance,tolerance+softness+0.25,d);
 if(color.g>color.r && color.g>color.b) r.g=mix(r.g,min(r.g,max(r.r,r.b)),spill*max(edge,step(max(r.r,r.b),r.g)));
 else if(color.b>color.r) r.b=mix(r.b,min(r.b,max(r.r,r.g)),spill*edge);
 float na=c.a*a; o=vec4(r*na,na); }`,
  lumakey: `uniform float threshold,softness; void main(){ vec4 c=texture(t,v); o=c*smoothstep(threshold,threshold+softness+0.001,luma(un(c))); }`,
  tintalpha: `uniform vec3 color; uniform vec2 offset; uniform float opacity; void main(){ float a=S(v-offset/res*vec2(1.0,-1.0)).a*opacity; o=vec4(color*a,a); }`,
  over: `uniform sampler2D u; void main(){ vec4 top=texture(t,v); o=top+texture(u,v)*(1.0-top.a); }`,
  outline: `uniform vec3 color; uniform float width;
void main(){ vec4 c=texture(t,v); float a=c.a; for(int r=1;r<=3;r++) for(int i=0;i<24;i++){ float q=float(i)*6.2831853/24.0; a=max(a,S(v+vec2(cos(q),sin(q))*width*float(r)/3.0/res).a); }
 o=c+vec4(color,1.0)*a*(1.0-c.a); }`,
  glow: `uniform sampler2D u; uniform float intensity; void main(){ vec4 c=texture(t,v), g=texture(u,v)*intensity; o=clamp(c+g*(1.0-c*0.5),0.0,1.0); }`,
  vignette: `uniform float amount,size; void main(){ vec4 c=texture(t,v); float d=distance(v,vec2(0.5)); o=vec4(c.rgb*(1.0-amount*smoothstep(size*0.7,0.75,d)),c.a); }`,
  mask: `uniform float ellipse,x,y,w,h,feather,invert;
void main(){ vec2 p=vec2(v.x,1.0-v.y)-vec2(x,y); vec2 half_=max(vec2(w,h)*0.5,vec2(0.0001)); float d;
 if(ellipse>0.5) d=(length(p/half_)-1.0)*min(half_.x,half_.y); else { vec2 q=abs(p)-half_; d=length(max(q,0.0))+min(max(q.x,q.y),0.0); }
 float a=1.0-smoothstep(-feather-0.0008,feather+0.0008,d); if(invert>0.5) a=1.0-a; o=texture(t,v)*a; }`,
  mirror: `uniform float flipX,flipY,reflect_; void main(){ vec2 u=v; if(reflect_>0.5 && u.x>0.5) u.x=1.0-u.x; if(flipX>0.5) u.x=1.0-u.x; if(flipY>0.5) u.y=1.0-u.y; o=texture(t,u); }`,
  rgbsplit: `uniform float amount,angle; void main(){ vec2 d=vec2(cos(angle),-sin(angle))*amount/res; vec4 r=C(v+d), g=C(v), b=C(v-d); o=vec4(r.r,g.g,b.b,max(g.a,max(r.a,b.a))); }`,
  glitch: `uniform float amount; void main(){ float f=floor(time*18.0); float row=floor(v.y*24.0); float on=step(1.0-amount*0.6,hash(vec2(row,f)));
 float dx=(hash(vec2(row+3.0,f))-0.5)*0.3*amount*on; float s=0.02*amount*on; vec4 g=C(v+vec2(dx,0.0)); o=vec4(C(v+vec2(dx+s,0.0)).r,g.g,C(v+vec2(dx-s,0.0)).b,g.a); }`,
  pixelate: `uniform float size; void main(){ vec2 s=max(size,1.0)/res; o=C((floor(v/s)+0.5)*s); }`,
  wave: `uniform float amplitude,wavelength,speed; void main(){ o=S(v+vec2(sin(v.y*res.y/wavelength*6.2831853+time*speed*6.2831853)*amplitude/res.x,0.0)); }`,
  bulge: `uniform float amount,radius; void main(){ vec2 asp=vec2(res.x/res.y,1.0); vec2 p=(v-0.5)*asp; float r=length(p)/radius; if(r<1.0){ p*=mix(1.0,pow(max(r,0.001),amount),1.0-r*r); } o=C(p/asp+0.5); }`,
  grain: `uniform float amount; void main(){ vec4 c=texture(t,v); float n=hash(floor(v*res)+fract(time*7.31)*517.0)-0.5; o=vec4(clamp(c.rgb+n*amount*c.a,0.0,c.a),c.a); }`,
  sharpen: `uniform float amount; void main(){ vec2 p=1.0/res; vec4 c=texture(t,v); vec3 b=(C(v+vec2(p.x,0)).rgb+C(v-vec2(p.x,0)).rgb+C(v+vec2(0,p.y)).rgb+C(v-vec2(0,p.y)).rgb)*0.25; o=vec4(clamp(c.rgb+(c.rgb-b)*amount,0.0,c.a),c.a); }`,
  posterize: `uniform float levels; void main(){ vec4 c=texture(t,v); o=vec4(floor(un(c)*(levels-1.0)+0.5)/(levels-1.0)*c.a,c.a); }`,
  invert: `uniform float amount; void main(){ vec4 c=texture(t,v); o=vec4(mix(c.rgb,vec3(c.a)-c.rgb,amount),c.a); }`,
  flash: `uniform vec3 color; uniform float amount; void main(){ o=mix(texture(t,v),vec4(color,1.0),amount); }`,
  lumafade: `uniform float amount; void main(){ vec4 c=texture(t,v); float k=smoothstep(amount*1.3-0.3,amount*1.3,1.0-luma(un(c))); o=mix(c,vec4(1.0),k*step(0.001,amount)); }`,
  wipe: `uniform float amount; void main(){ o=texture(t,v)*(1.0-smoothstep(1.0-amount*1.04-0.02,1.0-amount*1.04+0.02,v.x)); }`,
  blend: `uniform sampler2D u; uniform int mode; uniform float alpha;
vec3 B(vec3 b,vec3 s){ if(mode==1) return min(b+s,1.0); if(mode==2) return b*s; if(mode==3) return b+s-b*s;
 if(mode==4) return mix(2.0*b*s,1.0-2.0*(1.0-b)*(1.0-s),step(0.5,b)); if(mode==5) return min(b,s); if(mode==6) return max(b,s);
 if(mode==7) return abs(b-s); if(mode==8) return (1.0-2.0*s)*b*b+2.0*s*b; return s; }
void main(){ vec4 s=texture(t,v)*alpha, b=texture(u,v); vec3 cs=un(s), cb=un(b);
 vec3 rgb=s.rgb*(1.0-b.a)+b.rgb*(1.0-s.a)+s.a*b.a*B(cb,cs); o=vec4(rgb,s.a+b.a*(1.0-s.a)); }`,
};
const MODES = ['normal', 'add', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'difference', 'soft light'];

export class Compositor {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.gl = gl;
    this.programs = new Map();
    this.textures = new Map();
    this.pool = [];
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    this.quad = quad;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.programs.clear(); this.textures.clear(); this.pool = []; location.reload(); });
  }

  resize(w, h) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    const gl = this.gl;
    this.canvas.width = w;
    this.canvas.height = h;
    for (const b of this.pool) { gl.deleteFramebuffer(b.fb); gl.deleteTexture(b.tex); }
    this.pool = [];
  }

  makeTexture() {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  }

  /** Uploads a drawable; re-uploads only when `version` changes. */
  texture(key, source, version) {
    const gl = this.gl;
    let e = this.textures.get(key);
    if (!e) this.textures.set(key, (e = { tex: this.makeTexture(), version: NaN, used: 0 }));
    e.used = this.frame;
    if (e.version !== version) {
      gl.bindTexture(gl.TEXTURE_2D, e.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      e.version = version;
    }
    return e.tex;
  }

  begin() {
    this.frame = (this.frame || 0) + 1;
    for (const [k, e] of this.textures) if (this.frame - e.used > 120) { this.gl.deleteTexture(e.tex); this.textures.delete(k); }
    for (const b of this.pool) b.busy = false;
  }

  buffer() {
    const gl = this.gl;
    let b = this.pool.find((x) => !x.busy);
    if (!b) {
      const tex = this.makeTexture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.canvas.width, this.canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.pool.push((b = { tex, fb }));
    }
    b.busy = true;
    this.clear(b);
    return b;
  }

  release(b) { b.busy = false; }

  clear(target, rgba = [0, 0, 0, 0]) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.clearColor(...rgba);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  program(name) {
    let p = this.programs.get(name);
    if (p) return p;
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, HEAD + FRAG[name]));
    gl.bindAttribLocation(prog, 0, 'a');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(prog)}`);
    p = { prog, loc: new Map() };
    this.programs.set(name, p);
    return p;
  }

  /** Draws shader `name` from texture `tex` into `target` (null = canvas). */
  pass(name, tex, target, uniforms = {}, opt = {}) {
    const gl = this.gl, p = this.program(name);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(p.prog);
    const loc = (n) => { if (!p.loc.has(n)) p.loc.set(n, gl.getUniformLocation(p.prog, n)); return p.loc.get(n); };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc('t'), 0);
    gl.uniformMatrix3fv(loc('m'), false, opt.matrix || [2, 0, 0, 0, 2, 0, -1, -1, 1]);
    gl.uniform2f(loc('res'), this.canvas.width, this.canvas.height);
    gl.uniform1f(loc('time'), this.time || 0);
    for (const [k, v] of Object.entries(uniforms)) {
      if (v && v.tex) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, v.tex); gl.uniform1i(loc(k), 1); gl.activeTexture(gl.TEXTURE0); }
      else if (k === 'mode') gl.uniform1i(loc(k), v);
      else if (Array.isArray(v)) gl[`uniform${v.length}f`](loc(k), ...v);
      else gl.uniform1f(loc(k), v);
    }
    if (opt.add) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); }
    else if (opt.over) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    else gl.disable(gl.BLEND);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** Runs a filter and returns the new buffer, releasing the input. */
  filter(name, src, uniforms) {
    const out = this.buffer();
    this.pass(name, src.tex, out, uniforms);
    this.release(src);
    return out;
  }

  blur(src, radius, keep = false) {
    if (radius < 0.25) return src;
    // Iterate so tap spacing stays near one pixel and large radii do not band.
    const iterations = Math.min(4, Math.ceil(radius / 24));
    const step = radius / 16 / Math.sqrt(iterations);
    let cur = src;
    for (let i = 0; i < iterations; i++) {
      const a = this.buffer(), b = this.buffer();
      this.pass('gauss', cur.tex, a, { dir: [step, 0] });
      this.pass('gauss', a.tex, b, { dir: [0, step] });
      this.release(a);
      if (cur !== src || !keep) this.release(cur);
      cur = b;
    }
    return cur;
  }

  blend(base, layer, mode, alpha) {
    const out = this.buffer();
    this.pass('blend', layer.tex, out, { u: base, mode: Math.max(0, MODES.indexOf(mode)), alpha });
    this.release(base);
    this.release(layer);
    return out;
  }
}
