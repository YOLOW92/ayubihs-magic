// 断面和损伤的着色器（fx2=1 时由 skin.ts 用它代替 WRECK；函数名和参数一样）。
// 断口、台阶、钢筋头是真网格（assets-src/ruin），这里只管近处的石子、砂眼、落灰，和还没断的件上的四档损伤（贴面，不改碰撞）：
//   磨损 0.15 起细裂纹 → 0.35 起瓷砖抹灰成片掉、露混凝土 → 0.6 起保护层掉、露出钢筋网 → 1 真的打穿，换成碎块。
// vWear 是这一件的磨损（物理线程随快照发来，倒流一起退），离爆心近的地方重、远的地方轻，由 vHit 那几下的位置算。
export const VERT = 'flat out float vWear;\n';
export const RUIN = /* glsl */`
in vec3 vLoc; flat in vec4 vBox; flat in float vWear; uniform float uDetail;
/** 到最近一条格子边的距离、格子号、格心朝向 */
vec4 cell2(vec2 p,float sd){ vec2 n=floor(p), f=fract(p), mr=vec2(0.), mc=vec2(0.); float md=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,sd)).xy-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mc=n+g; } } float m2=8.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j), r=g+h33(vec3(n+g,sd)).xy-f, q=r-mr; if(dot(q,q)>1e-4) m2=min(m2,dot(.5*(mr+r),normalize(q))); } return vec4(-mr,m2,h33(vec3(mc,sd+4.)).x); }
vec2 crackAt(vec2 p){ vec4 c=cell2(p,5.); return c.zw; }
/** 散着的小石子：每格一颗，多边形轮廓，向光面亮、背面和底下暗 */
void grains(vec2 q, float dens, float px, float k, inout vec3 al, inout vec3 nw){
 if(px>.6) return; vec2 c=floor(q); for(int j=0;j<=1;j++) for(int i=0;i<=1;i++){ vec2 g=c+vec2(i,j)-step(fract(q),vec2(.5)); vec3 h=h33(vec3(g,2.7)); if(h.x>dens) continue; vec2 d=q-g-.5-(h.yz-.5)*.7; float r=.13+.27*fract(h.z*7.3)*fract(h.y*5.1), a=h.y*6.28, l=max(max(abs(d.x*cos(a)+d.y*sin(a)),abs(d.y*cos(a)-d.x*sin(a))*1.25),abs(d.x*cos(a+.8)+d.y*sin(a+.8))*1.1)/r;
  float m=smoothstep(1.,1.-max(.12,px/r),l)*k, sh=smoothstep(1.5,1.,l)*(1.-m)*k; al*=1.-.55*sh; vec3 t=vec3(.33,.32,.30)*(.45+.9*fract(h.x*91.)); al=mix(al,t,m); vec2 e=vec2(cos(a),sin(a)); float s=dot(d,e)>0.?1.:-1.; nw=normalize(mix(nw,normalize(nw+vec3(e.x*s,0.,e.y*s)*.55),m)); } }
/** 新露出来的混凝土：灰水泥里嵌着一到两厘米的石子，有的鼓出来，有的崩掉留个坑 */
void aggregate(vec2 p, float px, float k, vec3 T, vec3 B, inout vec3 al, inout vec3 nw, inout float ro){
 al=mix(al,vec3(dot(al,vec3(.36)))*vec3(1.30,1.27,1.20),.8*k);
 for(int o=0;o<2;o++){ float s=o==0?34.:71., q=px*s, on=k*smoothstep(.55,.2,q); if(on<.01) continue; vec4 c=cell2(p*s+float(o)*13.7,3.+float(o)); float h=c.w, r=.16+.12*fract(h*17.), d=length(c.xy), m=smoothstep(r+.14,r-.02,d)*step(o==0?.38:.30,h)*smoothstep(0.,.06,c.z), hole=step(fract(h*53.),.13);
  vec3 st=mix(mix(vec3(.23,.225,.215),vec3(.37,.355,.33),fract(h*29.)),vec3(.30,.23,.17),step(.82,fract(h*7.))); al=mix(al,mix(st,al*.50,hole),m*on*(.35+.45*fract(h*11.))); vec2 g=c.xy/max(r,.05)*mix(.75,-.9,hole); nw=normalize(nw+(T*g.x+B*g.y)*m*on*.5); }
 ro=mix(ro,.95,k); }
/** 离这一件挨过的几下爆炸有多近，0..1 */
float hitNear(){ if(vHit.x<0.) return 0.; float r=0.; for(int k=0;k<4;k++){ int id=int(vHit[k]); if(id<0) break; vec4 a=texelFetch(tDecals,ivec2(id,3),0), b=texelFetch(tDecals,ivec2(id,4),0), c=texelFetch(tDecals,ivec2(id,5),0); if(uNow<c.x||c.y>.5) continue; vec3 u=b.xyz-a.xyz; float t=clamp(dot(vRest-a.xyz,u)/max(dot(u,u),1e-6),0.,1.); r=max(r,1.-length(vRest-a.xyz-u*t)/a.w); } return clamp(r,0.,1.); }
void wreck(int li, float fr, vec3 gW, vec3 P, inout vec3 al, inout vec3 nw, inout float ro, inout vec3 em, inout float met){
 vec2 gx=dFdx(vM), gy=dFdy(vM); float k=vBox.w, w=vWear; if(uDetail<.5||!(li<8||li==17||li==22||li==23||li==24)||(k<.01&&w<.1&&li!=2)) return;
 float hard=li==17||li==23||li==24?0.:1., px=max(length(gx),length(gy)); vec3 T=normalize(abs(gW.y)>.8?cross(gW,vec3(1.,0.,0.)):cross(vec3(0.,1.,0.),gW)), B=cross(gW,T);
 vec4 a1=textureGrad(tNoise,vM*.62+fr*3.,gx*.62,gy*.62), a2=textureGrad(tNoise,vM*.17+fr*5.,gx*.17,gy*.17), a3=textureGrad(tNoise,vM*2.7+fr,gx*2.7,gy*2.7);
 if(li==2){ // 断面：法线多半按真的小面取（网格里的法线是抹平的，省顶点），贴图按小面朝哪边投影，不用网格里的坐标
  vec3 gf=normalize(cross(dFdx(P),dFdy(P))), lx=dFdx(vLoc), ly=dFdy(vLoc), ln=abs(cross(lx,ly)); if(dot(gf,gW)<0.) gf=-gf; vec3 g0=normalize(mix(gW,gf,.72)); vec2 q, qx, qy; if(ln.y>=max(ln.x,ln.z)){ q=vLoc.xz; qx=lx.xz; qy=ly.xz; } else if(ln.z>=ln.x){ q=vLoc.xy; qx=lx.xy; qy=ly.xy; } else { q=vLoc.zy; qx=lx.zy; qy=ly.zy; }
  float s=uLay[2].x; vec2 u=q*s+fr; al=textureGrad(tAlb,vec3(u,2.),qx*s,qy*s).rgb; vec2 bn=textureGrad(tNrm,vec3(u,2.),qx*s,qy*s).rg*2.-1.; float bh=textureGrad(tHgt,vec3(u,2.),qx*s,qy*s).r; T=normalize(abs(g0.y)>.8?cross(g0,vec3(1.,0.,0.)):cross(vec3(0.,1.,0.),g0)); B=cross(g0,T); nw=normalize(g0+(T*bn.x+B*bn.y)*1.1); px=max(length(qx),length(qy)); ro=.92;
  aggregate(q,px,1.,T,B,al,nw,ro); al*=(.70+.5*bh)*(.84+.32*a1.g); gW=g0; em=vec3(0.); }
 if(li==24&&k>.01){ vec2 q=vM*2., c0=floor(q), f=abs(fract(q)-.5); vec3 h=h33(vec3(c0,fr*31.+3.)); float w_=px*2., gap=step(mix(.985,.66,step(.5,h33(vec3(floor(c0/3.),fr*17.+9.)).x)),h.x)*k; al*=1.-.30*smoothstep(.47-w_,.49,max(f.x,f.y))*k; al*=mix(1.,.80+.3*h.y,k); al=mix(al,vec3(.050,.047,.043),gap*smoothstep(.485,.47-w_,max(f.x,f.y))); em*=1.-gap; } /* 矿棉吊顶掉了几块板 */
 // 这一点伤得多重：掉下来的件按磕碰算，还站着的按磨损和离爆心的远近算
 float worn=w>.1?clamp(w*(.62+.75*hitNear()),0.,1.):0., grow=max(worn,.30*k);
 if(li!=2&&grow>.1){
  // 细裂纹：板和墙是网状；梁和柱是斜的，柱子交叉成 X
  vec3 hb=vBox.xyz; float col=step(2.6*max(hb.x,hb.z),hb.y)*step(.01,hb.x), beam=step(2.6*max(hb.y,min(hb.x,hb.z)),max(hb.x,hb.z))*(1.-col)*step(.12,min(hb.x,hb.z));
  vec2 wob=(a1.rg-.5)*.55, cu=vM*1.05+wob+fr*7.; vec2 c=crackAt(cu); float cw=(.0018+.0075*a2.b*a2.b)*(.5+1.3*grow), cr=smoothstep(cw+px*1.2,cw*.3,c.x)*smoothstep(.62-.5*grow,.80-.45*grow,a2.b*.6+c.y*.45); c=crackAt(cu*2.9+3.7); cr=max(cr,smoothstep(.012+px*3.,.003,c.x)*smoothstep(.95-.55*grow,1.1-.5*grow,a2.r*.7+c.y*.45)*.8);
  if(col+beam>.5&&worn>0.){ vec2 q=vec2(vM.x+vM.y,vM.x-vM.y)*.62+wob*.35+fr; float e1=abs(fract(q.x)-.5), e2=abs(fract(q.y+.5)-.5), g=.010+.030*worn*worn; cr=max(cr,smoothstep(g+px,g*.35,e1*.8)*step(.25,a2.g+worn*.5)); if(col>.5) cr=max(cr,smoothstep(g+px,g*.35,e2*.8)*step(.25,a2.r+worn*.5)); }
  cr*=hard*smoothstep(.08,.22,grow);
  // 掉皮、掉保护层：同一张起伏图抬高门槛，往里错开一点当厚度
  float n=a1.r*.42+a2.g*.33+a3.g*.13+a1.b*.12; vec3 V=normalize(cameraPosition-P); float vn=max(dot(V,gW),.28); vec2 sh=vec2(dot(V,T),dot(V,B))/vn; vec2 ds=vec2(dot(dFdx(P),T),dot(dFdx(P),B)); float flip=dot(gx,ds)<0.?-1.:1.; vec2 off=vec2(sh.x*flip,-sh.y);
  float t1=1.06-.92*smoothstep(.28,1.,worn), t2=1.22-.86*smoothstep(.52,1.05,worn); float tw=.018+px*2.;
  float s1=smoothstep(t1-tw,t1+tw,n+.12)*hard, nb=textureGrad(tNoise,(vM+off*.03)*.62+fr*3.,gx*.62,gy*.62).r*.42+textureGrad(tNoise,(vM+off*.03)*.17+fr*5.,gx*.17,gy*.17).g*.33+a3.g*.13+a1.b*.12, s2=smoothstep(t2-tw,t2+tw,n+.12)*hard, s2b=smoothstep(t2-tw,t2+tw,nb+.12)*hard;
  if(li==3||li==4||li==5){ vec2 g=li==5?vec2(5.,18.):vec2(12.,24.), u=(vM/1.2+fr*vec2(7.37,3.61))*g; if(li!=3) u.x-=.5*mod(floor(u.y),2.); vec2 id=floor(u), ctr=(id+.5+(li!=3?vec2(.5*mod(id.y,2.),0.):vec2(0.)))/g; ctr=(ctr-fr*vec2(7.37,3.61))*1.2; float nt=textureLod(tNoise,ctr*.62+fr*3.,0.).r*.42+textureLod(tNoise,ctr*.17+fr*5.,0.).g*.33+.13+.14*h33(vec3(id,fr)).x; s1=max(s2,smoothstep(.0,.004,nt+.10-t1)); } // 瓷砖一块一块掉
  float s=max(s1,s2); if(s>.004){
   vec2 u=vM*uLay[2].x+fr; vec3 bc=textureGrad(tAlb,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).rgb, an=nw; vec2 bn=textureGrad(tNrm,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).rg*2.-1.; float bh=textureGrad(tHgt,vec3(u,2.),gx*uLay[2].x,gy*uLay[2].x).r, r2=ro; an=normalize(gW+(T*bn.x+B*bn.y)*(.35+.9*s2)); aggregate(vM,px,.35+.65*s2,T,B,bc,an,r2); bc*=mix(.92,.55+.6*bh,s2);
   // 钢筋网：横竖各一层，间距 20 厘米，坐在保护层掉了以后的坑底
   if(s2>.02){ vec2 q=(vM+off*.020)/.2+fr; vec2 f=abs(fract(q)-.5)*.2; float r=.0068, b1=smoothstep(r+px,r-px*.5,f.x), b2=smoothstep(r+px,r-px*.5,f.y), b=max(b1,b2), shd=max(smoothstep(.024,.004,f.x),smoothstep(.024,.004,f.y)); bc*=1.-.5*shd*(1.-b); vec3 rust=mix(vec3(.105,.060,.038),vec3(.20,.105,.055),a3.r)*(.6+.8*smoothstep(r,0.,min(f.x,f.y))); bc=mix(bc,rust,b*s2b); an=normalize(mix(an,gW+(b1>b2?T*(fract(q.x)-.5)*.2/r:B*(fract(q.y)-.5)*.2/r)*.8,b)); r2=mix(r2,.7,b); }
   bc*=1.-.62*clamp(s2-s2b,0.,1.); al=mix(al,bc,s); nw=normalize(mix(nw,an,s)); ro=mix(ro,r2,s); met*=1.-s; em*=1.-s; float rim=s1*(1.-smoothstep(t1+tw,t1+tw*3.5,n+.12)); al*=1.-.28*rim*(1.-s2); cr*=1.-.7*s2; }
  al*=1.-.93*cr; ro=mix(ro,.95,cr); met*=1.-cr; em*=1.-cr;
 }
 // 一两米内看：水泥的细砂粒和气孔（和 skin.ts 里那段一样）
 float fine=li==2?0.:smoothstep(.006,.0015,px)*max(k,grow)*hard; if(fine>.01){ vec4 a4=textureGrad(tNoise,vM*9.+fr*2.,gx*9.,gy*9.), a5=textureGrad(tNoise,vM*31.+a4.xy*.3,gx*31.,gy*31.); float pit=smoothstep(.70,.78,a4.g*.7+a5.r*.3); al*=1.+fine*((a4.r-.5)*.34+(a5.g-.5)*.42-.55*pit); nw=normalize(nw+(T*(a4.g-.5+(a5.r-.5)*.8)+B*(a4.b-.5+(a5.b-.5)*.8))*.55*fine); ro=mix(ro,1.,.5*pit*fine); }
 // 朝上的面：灰铺底，上面散着碎渣，大小两档，成片聚着
 float up=smoothstep(.35,.8,gW.y)*k; if(up>.01){ float ds=smoothstep(.34,.70,a1.b*.45+a2.r*.4+a3.g*.25); al=mix(al,vec3(.265,.25,.225)*(.5+.85*a3.r)*(.7+.6*a2.g),up*(.38+.45*ds)*(li==2?.6:1.)); ro=mix(ro,.96,up*.8);
  grains(P.xz*6.5+a1.rg*.8,.46+.28*ds,px*6.5,up,al,nw); grains(P.xz*19.+a1.gb*.6,.40+.42*ds,px*19.,up,al,nw); }
}
`;
/** skin.ts 的顶点段里多取一个磨损值：没有坑的件把 vBox.w 写成负的磨损 */
export const vmain = (s: string) => s.replace('float dent=vBox.w;', 'vWear=max(-vBox.w,0.); float dent=max(vBox.w,0.);');
