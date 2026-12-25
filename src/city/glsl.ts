// 街区着色器共用的小函数
export const NOISE = /* glsl */`
float mHash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float mNoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mHash(i),mHash(i+vec2(1,0)),f.x),mix(mHash(i+vec2(0,1)),mHash(i+vec2(1,1)),f.x),f.y); }
`;
/** 一片落叶的样子：q 是 -1..1 的叶面坐标（y 朝叶尖），返回颜色和有没有 */
export const LEAF = /* glsl */`vec4 leafLook(vec2 q,float e){ float y1=q.y*.5+.5, hw=sin(3.1416*pow(clamp(y1,.001,.999),.72))*(1.-.18*y1)*(1.-.1*fract(y1*9.+abs(q.x))), ex=abs(q.x)/max(hw,.01); float rib=smoothstep(.08,.0,abs(q.x))*.45+.15*smoothstep(.2,.0,abs(fract(y1*8.-abs(q.x)*1.5)-.5)); float h=fract(e*17.); vec3 c=h<.25?vec3(.10,.125,.025):h<.55?vec3(.235,.175,.032):h<.85?vec3(.27,.115,.028):vec3(.11,.055,.025); return vec4(c*(.75+rib),ex<1.?1.:0.); }`;
/** 地上的小东西被冲击波掀走：每次爆炸 (x, z, 时刻, 半径)，位移是 now 的闭式函数，倒流自动归位 */
export const BLOWN = /* glsl */`uniform vec4 uBl[10]; uniform highp sampler2D uHgt;
float landY(vec2 p){ vec2 q=(p+120.)*4.; return textureLod(uHgt,q/960.,0.).r; }
vec3 blown(vec3 p,float e,float now,float light,out float spin){ vec3 o=vec3(0.); spin=0.; for(int i=0;i<10;i++){ vec4 b=uBl[i]; float a=now-b.z; if(b.w<=0.||a<=0.) continue; vec2 d=p.xz+o.xz-b.xy; float l=length(d); if(l>b.w) continue; a=max(0.,a-l/90.); float k=1.-l/b.w, D=(1.2+8.*k)*(.35+.9*fract(e*7.1+float(i)*.37))*light, T=(.5+.9*k); float s=1.-exp(-a/T*2.2), h=clamp(a/T/1.7,0.,1.); o.xz+=(d+vec2(1e-3))/(l+1e-3)*D*s; o.y+=4.*h*(1.-h)*(.25+2.4*k*fract(e*3.3))*light; spin+=s*(3.+7.*fract(e*5.)); } if(spin>0.) o.y+=landY(p.xz+o.xz)-landY(p.xz); return o; }`;
/** 被龙卷吸走：g 是吸走的时刻（1e9 = 没有）。打着旋升上去，一秒多就飞得看不见 */
export const SUCKED = /* glsl */`vec3 sucked(float g,float e,float now,out float keep){ float a=now-g; keep=1.; if(a<=0.) return vec3(0.); float w=5.+4.*fract(e*11.), R=.25+1.9*a, h0=e*40.; keep=1.-smoothstep(1.3,1.9,a); return vec3(cos(h0+a*w)*R-cos(h0)*.25,(1.6+3.2*fract(e*5.3))*a*a+.5*a,sin(h0+a*w)*R-sin(h0)*.25); }`;
