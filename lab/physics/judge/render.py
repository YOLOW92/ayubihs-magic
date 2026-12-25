# blender -b -P render.py -- 录像 输出前缀 帧,帧 相机x,y,z 看向x,y,z [场景文件]：把一刻的全部碰撞形状画出来（橙：在动，褐：停住，米：还站着，灰：不动的）
import bpy, sys, math, os
sys.path.insert(0,'/content/judge'); import numpy as np
from rec import *
a=sys.argv[sys.argv.index('--')+1:]; f,out,fr=a[0],a[1],[int(x) for x in a[2].split(',')]; cam=[float(x) for x in a[3].split(',')]; at=[float(x) for x in a[4].split(',')]; W,H=(int(x) for x in (a[5] if len(a)>5 else '640x400').split('x'))
m,A=dec(f); ep=A['epoch'].reshape(-1,4); F=A['shapeF'].reshape(-1,11).astype(float); B=A['body'].reshape(-1,6); fx=A['fix'].reshape(-1,10).astype(float); fo=A['fixOn'].reshape(-1,3); uid=A['uid']&0x3fffffff; on=(A['uid']>>30&1)==0; PP=A['pose'].reshape(-1,7).astype(float); off=A['off']; U=len(B)
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=12; sc.cycles.use_denoising=False; sc.cycles.max_bounces=2; sc.render.resolution_x,sc.render.resolution_y=W,H; sc.view_settings.view_transform='Standard'
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.75,.82,.9,1); w.node_tree.nodes['Background'].inputs[1].default_value=.8
L=bpy.data.lights.new('s','SUN'); L.energy=3; L.angle=.02; lo=bpy.data.objects.new('s',L); lo.rotation_euler=(.7,.3,.5); sc.collection.objects.link(lo)
c=bpy.data.cameras.new('c'); c.lens=32; co=bpy.data.objects.new('c',c); sc.collection.objects.link(co); sc.camera=co; from mathutils import Vector
Z=lambda p:Vector((p[0],-p[2],p[1])); co.location=Z(cam); co.rotation_euler=(Z(at)-Z(cam)).to_track_quat('-Z','Y').to_euler()
def mat_(n,c): k=bpy.data.materials.new(n); k.use_nodes=True; b=k.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=.9; return k
MT=[mat_('g',(.32,.33,.35)),mat_('b',(.5,.5,.52)),mat_('s',(.8,.74,.6)),mat_('a',(.95,.38,.08)),mat_('f',(.42,.27,.17)),mat_('big',(.2,.45,.8))]
CO=np.array([[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],float); FA=np.array([[0,3,2,1],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[0,4,7,3]])
P=np.full((U,7),np.nan); act=np.zeros(U,bool); ea=np.full(U,-1); ek=np.argsort(ep[:,1],kind='stable'); ei=0
for t in range(max(fr)+1):
    i=uid[off[t]:off[t+1]]; act[:]=False; P[i]=PP[off[t]:off[t+1]]; act[i]=on[off[t]:off[t+1]]
    while ei<len(ek) and ep[ek[ei],1]<=t: ea[ep[ek[ei],0]]=ek[ei]; ei+=1
    if t not in fr: continue
    live=(B[:,0]<=t)&((B[:,1]<0)|(B[:,1]>t))&~np.isnan(P[:,0])&(ea>=0); us=np.nonzero(live)[0]; e=ep[ea[us]]; own=np.repeat(us,e[:,3]); k=np.concatenate([np.arange(a,a+n) for a,n in zip(e[:,2],e[:,3])]); q=P[own,3:]; C=P[own,:3]+rot(q,F[k,:3]); R=mat(q)@mat(F[k,3:7]); h=F[k,7:10]; col=np.where(act[own],3,4); col=np.where(act[own]&(np.repeat(e[:,3],e[:,3])>20),5,col)
    o=(fo[:,0]<=t)&((fo[:,1]<0)|(fo[:,1]>t)); g=fx[o]; C=np.concatenate([C,g[:,:3]]); R=np.concatenate([R,mat(g[:,3:7])]); h=np.concatenate([h,g[:,7:10]]); col=np.concatenate([col,fo[o,2]])
    V=np.einsum('nij,nkj->nki',R,CO[None]*h[:,None])+C[:,None]; V=V.reshape(-1,3); V=np.stack([V[:,0],-V[:,2],V[:,1]],1); n=len(C); Q=(FA[None]+np.arange(n)[:,None,None]*8).reshape(-1,4)
    me=bpy.data.meshes.new('m'); me.vertices.add(len(V)); me.vertices.foreach_set('co',V.ravel()); me.loops.add(Q.size); me.loops.foreach_set('vertex_index',Q.ravel().astype(np.int32)); me.polygons.add(len(Q)); me.polygons.foreach_set('loop_start',np.arange(0,Q.size,4,dtype=np.int32)); [me.materials.append(x) for x in MT]; me.polygons.foreach_set('material_index',np.repeat(col,6).astype(np.int32)); me.update(); ob=bpy.data.objects.new('m',me); sc.collection.objects.link(ob); sc.render.filepath=f'{out}-{t}.png'; bpy.ops.render.render(write_still=True); bpy.data.objects.remove(ob)
