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
  if(uPass>.5||px>130.){ inside=textureLod(tRoom,(cell+vec2(.5,.55))*.25,7.).rgb*warm*uEmis.w*lit*(shop<.5&&id>3.5&&id<6.5?.52:1.); }
  else {
   vec3 r=vec3(-dot(Vw,T),-Vw.y,max(dot(Vw,gW),.05)); vec2 m=vM;
   vec2 sg=vec2(r.x<0.?-1.:1.,r.y<0.?-1.:1.), rr=sg*max(abs(r.xy),1e-4); vec3 t3=vec3(((sg.x>0.?W:0.)-m.x)/rr.x,((sg.y>0.?3.2:0.)-m.y)/rr.y,3.8/r.z); float t=min(t3.x,min(t3.y,t3.z)); vec3 q3=vec3(m,0.)+r*t; float z=q3.z/3.8;
   float f=q3.x/tw, k=floor(f), u=fract(f); if(mod(k,2.)>.5) u=1.-u; float yl=q3.y/1.6-1., pz=1./(1.+z); vec2 q=vec2(u*2.-1.,yl)*pz*.5+.5;
   if(t3.x<=min(t3.y,t3.z)) q=id<4.?vec2(.26+.48*abs(fract(z*1.5+.5)*2.-1.),yl*.25+.5):vec2((r.x>0.?1.:-1.)*pz*.5+.5,yl*pz*.5+.5);
   q=clamp(q,.006,.994); q.y=1.-q.y;
   // 磨砂膜：看得见里面的光和模糊的影子，店面只贴到一人高
   float fr=step(.75,sd)*(shop>.5?smoothstep(.42,.44,m.y)*smoothstep(2.02,2.0,m.y):1.); float lod=max(log2(max(px*(1.+t/max(dist,1.)),1.)),fr*5.2);
   vec3 room=textureLod(tRoom,(cell+q)*.25,lod).rgb; room=mix(room,dot(room,vec3(.33))*vec3(.92,.96,.95)*(.75+.5*m.y/3.2)+.05,fr*.8);
   // 从街上仰看多半是天花和墙顶：天花压暗、只留灯管亮，墙往上渐暗，免得整排窗像白纸板
   float lum=dot(room,vec3(.33)); bool cl=r.y>0.&&t3.y<=min(t3.x,t3.z), offi=shop<.5&&id>3.5&&id<6.5;
   if(offi){ // 办公室、会议室、补习班：天花是一格格矿棉板、灯盘和空调，墙边立着柜子，屋子中间有隔断和高架子
    float fz=q3.z, aw=max(dist*.0011,.002)*(1.+t/max(dist,1.)); vec3 wl=mix(vec3(.50,.50,.48),vec3(.44,.40,.34),step(.6,h2));
    if(cl){ vec2 c=vec2(q3.x+sd*7.,fz), lc=c/vec2(2.4,1.5), li=floor(lc), lf=(fract(lc)-.5)*vec2(2.4,1.5); float on=step(.24,h21(li+floor(sd*61.))), tube=smoothstep(.62+aw,.62-aw,abs(lf.x))*smoothstep(.15+aw,.15-aw,abs(lf.y)), lam=.55+.45*step(.012,abs(abs(lf.y)-.05)); vec2 g6=.5-abs(fract(c/.6)-.5); float gl=1.-smoothstep(.008,.02+aw*2.,min(g6.x,g6.y)); gl*=.05/(.05+aw*2.);
     room=vec3(.13+.17*on*exp(-dot(lf,lf)*1.3))*mix(vec3(1.),wl*2.,.3)*(1.-.35*gl); room=mix(room,vec3(on>.5?1.75*lam:.10),tube); vec2 ac=(fract(c/vec2(4.8,3.6)+vec2(.2,.62))-.5)*vec2(4.8,3.6); float am=max(abs(ac.x),abs(ac.y)); if(am<.43){ float sl=step(.30,am)*step(am,.37); room=mix(room,vec3(.21)*(1.-.8*sl)*(1.-.4*step(.41,am)),1.-tube); } }
    else { bool sideW=t3.x<=t3.z; float a=sideW?fz+31.:q3.x; float ci=floor(a/1.3), cf=fract(a/1.3)*1.3, hh=h21(vec2(ci,sd*173.+(sideW?sg.x*3.:0.))), h3=fract(hh*17.3); room=q3.y<1.15&&!sideW?room*.75:wl*(.92-.20*q3.y)*(sideW?.8:1.)*(.86+.14*texture(tNoise,vec2(a*.13,q3.y*.21)+sd).r);
     float top=hh<.40?1.75+.5*h3:0., e=min(cf,1.3-cf); if(q3.y<top&&e>.03){ vec3 cc=h3<.35?vec3(.30,.31,.31):h3<.6?vec3(.17,.105,.055):h3<.8?vec3(.085,.10,.13):vec3(.42,.40,.36); float sh=abs(fract(q3.y/.38)-.5); vec3 bk=mix(vec3(.10,.13,.22),vec3(.42,.34,.24),h21(vec2(floor(a*22.),floor(q3.y/.38))))*(.4+.6*h21(vec2(floor(a*22.)+9.,floor(q3.y/.38)))); room=(h3>.42?cc*(1.-.6*step(abs(cf-.65),.012)-.3*step(.47,sh)):mix(bk,cc,step(.42,sh)))*(.62+.12*q3.y); }
     else if(hh>.40&&hh<.62&&abs(cf-.65)<.30&&abs(q3.y-1.85)<.40) room=mix(vec3(.55,.54,.50),vec3(.45,.16,.10)*(.4+h3),step(.5,fract(hh*31.)))*(.6+.4*step(.2,fract(q3.y*4.+h3)))*.8;
     else if(hh>.62&&hh<.70){ float d=length(vec2(cf-.65,q3.y-2.45)); room=mix(room,d<.13?vec3(.62):vec3(.03),smoothstep(.16+aw,.16-aw,d)); }
     else if(hh>.70&&hh<.82&&q3.y<2.08&&e>.2) room=vec3(.20,.15,.10)*(.8+.2*h3)*(1.-.7*step(e,.24)); }
    for(int k=0;k<2;k++){ float zb=k==0?2.7:1.35, tb=zb/r.z; if(tb>t) continue; vec2 b=m+r.xy*tb; float wd=k==0?1.5:1.1, bi=floor(b.x/wd+sd*5.), bf=(fract(b.x/wd+sd*5.)-.5)*wd, hh=h21(vec2(bi,sd*401.+float(k)*13.)), h3=fract(hh*23.7); if(b.x<0.||b.x>W||b.y<0.) continue;
     float top=hh<.22?1.5+.12*h3:hh<.34?1.95+.35*h3:hh<.42?1.55+.3*h3+.22*(textureLod(tNoise,vec2(b.x*1.4,b.y*1.1),1.).g-.4):0., hw=hh<.22?wd*.5:hh<.34?.46:.34+.20*(textureLod(tNoise,vec2(b.y*1.3,b.x*.9)+hh,1.).r-.5); float in_=step(b.y,top)*step(abs(bf),hw);
     if(hh>.80&&abs(b.y-2.42)<.13&&abs(bf)<.42) { room=vec3(.05,.16,.34)*(.5+h3)+step(abs(b.y-2.42),.045)*step(.3,fract(b.x*7.+h3))*.4; in_=0.; } // 吊着的指示牌
     if(in_>.5){ vec3 cc=hh<.22?mix(vec3(.24,.25,.27),vec3(.12,.17,.22),h3):hh<.34?mix(vec3(.38,.37,.34),vec3(.15,.095,.05),step(.5,h3)):vec3(.035,.07,.022)*(.5+1.2*textureLod(tNoise,b*2.3,1.).r); float lit_=.55+.30*b.y/2.2; room=cc*lit_*(1.-.55*step(hw-.02,abs(bf))*step(hh,.34)-.4*step(top-.03,b.y)*step(hh,.22)); } }
   } else if(shop<.5){ if(cl) room*=mix(.26,1.5,smoothstep(.80,.97,lum)); else room*=mix(1.,.42,smoothstep(.9,3.1,q3.y)); } else room*=mix(1.,.72,smoothstep(1.8,3.1,q3.y));
   if(shop>.5&&(id>3.5||sd>.75)){ // 店面里贴着玻璃的东西：货架、挂着的衣服、纸箱、绿植、立牌。隔着磨砂膜就是一团团影子
    float sf=.012+.10*fr; for(int k=0;k<2;k++){ float zb=k==0?1.7:.55, tb=zb/r.z; if(tb>t) continue; vec2 b=m+r.xy*tb; if(b.x<.05||b.x>W-.05||b.y<0.) continue; float wd=k==0?1.55:1.15, bu=b.x/wd+sd*37., bi=floor(bu), bf=(fract(bu)-.5)*wd, hh=h21(vec2(bi,sd*733.+float(k)*19.)), h3=fract(hh*41.3); float top=0.,hw=.4; vec3 cc=vec3(.2);
     if(hh<.20){ top=1.45+.35*h3; hw=wd*.40; vec2 c=vec2(floor(b.x*9.),floor(b.y/.36)); float bk=h21(c+bi); cc=mix(mix(vec3(.30,.20,.12),vec3(.45,.44,.40),h3),(fract(bk*7.)<.45?vec3(.40,.38,.34)*(.4+.6*bk):fract(bk*7.)<.62?vec3(.10,.16,.27):fract(bk*7.)<.76?vec3(.30,.09,.06):fract(bk*7.)<.88?vec3(.10,.20,.13):vec3(.33,.25,.07))*(.7+.5*fract(bk*13.)),step(fract(b.y/.36),.72)*step(.18,bk)); }
     else if(hh<.34){ top=1.62; hw=.44; float cx=floor(b.x*13.+.6*sin(b.y*3.)), ck=h21(vec2(cx,bi)); cc=b.y<.72+.25*ck?vec3(-1.):(fract(ck*5.)<.6?vec3(.04+.24*ck):fract(ck*5.)<.75?vec3(.09,.12,.21):fract(ck*5.)<.88?vec3(.24,.17,.11):vec3(.25,.08,.07)); }
     else if(hh<.50){ float n_=2.+floor(h3*3.); top=.42*n_-.08; hw=.24+.10*h21(vec2(bi,floor(b.y/.42))); cc=vec3(.33,.23,.13)*(.7+.5*h21(vec2(floor(b.y/.42),bi)))*(1.-.5*step(abs(fract(b.y/.42)-.03),.03)); }
     else if(hh<.62){ top=1.2+.5*h3; hw=.10+.30*smoothstep(.45,.8,b.y/top)*textureLod(tNoise,vec2(b.y*1.1,b.x*.8)+hh,1.).r*1.4; cc=vec3(.03,.075,.025)*(.5+1.5*textureLod(tNoise,b*2.1,1.).r); }
     else if(hh<.70){ top=1.15; hw=.24; cc=abs(b.y-.72)<.36?mix(vec3(.05),vec3(.6,.55,.42),step(.35,fract(b.y*9.+h3))*step(abs(bf),.18)):vec3(.10); }
     if(cc.r<0.||top<.01) continue; float in_=smoothstep(top+sf,top-sf,b.y)*smoothstep(hw+sf,hw-sf,abs(bf)); room=mix(room,cc*mix(.55+.25*b.y,.45,fr)+room*.10*fr,in_*(fr>.5?.62:1.)); } }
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
