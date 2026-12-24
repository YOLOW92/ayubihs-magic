// 近圈楼的窗：玻璃后面有一间间真有进深的屋子。房间的边界、里面是什么店、开没开灯都由烘焙脚本按整间写进顶点，
// 所以隔墙只会落在窗间柱上，门头和屋里对得上。光照、反射还是渲染模块的城市玻璃，只把"屋里长什么样"换成自己的。
// 顶点约定（build_near.py 的 pane）：uv = 离屋子左边、离地板多少米；uv1.x = 屋宽（分米，0 = 实心深色玻璃）；uv1.y = 种子，大于 .75 是磨砂；
// color = (遮蔽, 脏污, (格号+.5)/16, 开灯亮度 0..1)。
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
const SHADE = /* glsl */`
vec3 wP=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz; vec3 gV=normalize(vNormal), gW=transformNormalByInverseViewMatrix(gV,viewMatrix), Vw=normalize(cameraPosition-wP); float dist=length(vViewPosition);
cPud=0.; cPud2=0.; cE=vec3(0.); cMet=0.; cF0=.05; cAO=vC.r; cSpecAO=vC.r;
{
 float W=vLS.x*.1, sd=vLS.y, pw=powerAt(wP); vec3 T=vec3(gW.z,0.,-gW.x); vec4 n1=texture(tNoise,vec2(dot(wP,T)*.9,wP.y*.12)+sd*3.); vec3 inside=vec3(0.), tint=vec3(.012,.016,.017);
 if(W>.05){
  float id=floor(vC.b*16.), lit=vC.a, shop=step(wP.y,3.9), h=fract(sd*131.7), h2=fract(sd*57.3), n=max(1.,floor(W/4.2+.5)), tw=W/n; vec2 cell=vec2(mod(id,4.),floor(id*.25));
  if(pw<.995) lit*=step(h*.9+.05,pw)*step(.35,h21(vec2(floor(uNow*14.),sd*91.)));
  vec3 warm=mix(vec3(1.05,.93,.78),vec3(.92,.98,1.06),step(.45,h2)); float px=dist*.0011/tw*512.;
  if(uPass>.5||px>130.){ inside=textureLod(tRoom,(cell+vec2(.5,.55))*.25,7.).rgb*warm*uEmis.w*lit; }
  else {
   vec3 r=vec3(-dot(Vw,T),-Vw.y,max(dot(Vw,gW),.05)); vec2 m=vM;
   vec3 t3=vec3(((r.x>0.?W:0.)-m.x)/(abs(r.x)<1e-4?1e-4:r.x),((r.y>0.?3.2:0.)-m.y)/(abs(r.y)<1e-4?1e-4:r.y),3.8/r.z); float t=min(t3.x,min(t3.y,t3.z)); vec3 q3=vec3(m,0.)+r*t; float z=q3.z/3.8;
   float f=q3.x/tw, k=floor(f), u=fract(f); if(mod(k,2.)>.5) u=1.-u; float yl=q3.y/1.6-1., pz=1./(1.+z); vec2 q=vec2(u*2.-1.,yl)*pz*.5+.5;
   if(t3.x<=min(t3.y,t3.z)) q=id<4.?vec2(.26+.48*abs(fract(z*1.5+.5)*2.-1.),yl*.25+.5):vec2((r.x>0.?1.:-1.)*pz*.5+.5,yl*pz*.5+.5);
   q=clamp(q,.006,.994); q.y=1.-q.y;
   // 磨砂膜：看得见里面的光和模糊的影子，店面只贴到一人高
   float fr=step(.75,sd)*(shop>.5?smoothstep(.42,.44,m.y)*smoothstep(2.02,2.0,m.y):1.); float lod=max(log2(max(px*(1.+t/max(dist,1.)),1.)),fr*5.2);
   vec3 room=textureLod(tRoom,(cell+q)*.25,lod).rgb; room=mix(room,dot(room,vec3(.33))*vec3(.92,.96,.95)*(.75+.5*m.y/3.2)+.05,fr*.8);
   // 从街上仰看多半是天花和墙顶：天花压暗、只留灯管亮，墙往上渐暗，免得整排窗像白纸板
   float lum=dot(room,vec3(.33)); if(shop<.5){ if(r.y>0.&&t3.y<=min(t3.x,t3.z)) room*=mix(.26,1.5,smoothstep(.80,.97,lum)); else room*=mix(1.,.42,smoothstep(.9,3.1,q3.y)); } else room*=mix(1.,.72,smoothstep(1.8,3.1,q3.y));
   inside=room*warm*uEmis.w*lit+mix(vec3(dot(room,vec3(.3,.5,.2))),room,.35)*vec3(.014,.016,.020); // 关了灯只剩窗外漫进来的一点天光
   if(shop<.5&&h2>.3){ // 贴着窗台的柜子、纸箱、文件、绿植，逆光只见剪影
    float bu=m.x*1.9, bi=floor(bu), hh=h21(vec2(bi,sd*317.)), top=hh>.4?.08+.62*fract(hh*9.7)*fract(hh*23.1):0., s=step(m.y-.78,top)*step(.07,fract(bu)+hh*.3); inside=mix(inside,inside*.10+vec3(.012,.013,.016)*(1.+fract(hh*5.)*3.)*(.3+lit),s*.9); }
   if(shop<.5){ // 楼上：百叶（透光条）或布帘，每扇放下的长短不一
    float pn=floor(m.x/1.55), ph=h21(vec2(pn,sd*211.)), yy=1.-m.y/3.2; vec3 cur; float on=0.,sl=1.;
    if(h>.72){ on=step(yy,.16+.62*fract(h*17.+ph*.35)*step(.25,ph)); float c=abs(fract(yy*64.)-.5), aa=clamp(dist*.0011*64.,0.,1.); sl=mix(.5+.5*smoothstep(.12,.42,c),.8,aa); cur=vec3(.60,.61,.60); }
    else if(h>.5){ float e=.10+.24*fract(h*31.), x=fract(m.x/1.55*.5+.25); on=step(min(x,1.-x),e); sl=.7+.3*sin(m.x*62.+sin(yy*5.)*1.5); cur=mix(vec3(.62,.56,.47),vec3(.42,.46,.5),h2); }
    inside=mix(inside,cur*sl*(warm*uEmis.w*.18*lit+.022),on*.92); }
  }
  tint=vec3(.004,.005,.005); cF0=.13;
 }
 // 玻璃本身：每块板角度略有差，雨痕稍糊，表面一层薄灰，近处有水珠
 vec4 n0=texture(tNoise,vec2(dot(wP,T),wP.y)*.013+sd); vec3 wob=(h33(vec3(floor(vec2(dot(wP,T),wP.y)*.62),sd*91.))-.5)*.009+(n0.rgb-.5)*.012; float smear=smoothstep(.55,.9,n1.r); vec3 nw=normalize(gW+wob+(n1.gbr-.5)*.03*smear); cR=mix(.045,.16,smear);
 if(dist<8.&&uPass<.5){ vec2 s=vec2(dot(wP,T),wP.y); vec3 d=drops(s*88.,.5)+drops(s*47.+1.3,.28); d*=smoothstep(8.,4.,dist)*smoothstep(3.2,2.2,wP.y+.6*n1.g); nw=normalize(nw+(T*d.x+vec3(0.,1.,0.)*d.y)*.5); inside*=1.+d.y*.9; }
 cN=normalize((viewMatrix*vec4(nw,0.)).xyz); float gr=smoothstep(.7,.0,wP.y-.15-n1.g*.3)*.6+vC.g*.35;
 diffuseColor.rgb=tint+gr*vec3(.034,.031,.027); cR=mix(cR,.5,gr*.5); cE=inside*(1.-gr*.4)*(1.-.35*pow(1.-max(dot(Vw,gW),0.),4.)); cF0=mix(cF0,.04,gr*.5);
}
`;
export function windowMaterial(ctx: Ctx): THREE.MeshStandardMaterial {
  const base = ctx.render.cityMaterial('glass') as THREE.MeshStandardMaterial, m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }); m.name = 'city-window'; m.blending = THREE.NoBlending; m.customProgramCacheKey = () => 'cityx-window';
  m.onBeforeCompile = (q, r) => { const s = q as unknown as { fragmentShader: string }; s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '/*SURFACE*/'); base.onBeforeCompile(q, r); s.fragmentShader = s.fragmentShader.replace('/*SURFACE*/', SHADE); };
  return m;
}
