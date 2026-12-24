from parts import *
for n,o in (('scailman_semitransparent_water_boots','botas_102.obj'),('culturalibre_male_boots',None),('culturalibre_hero_boots_2','hero_boots_2.obj')):
    import glob; o=o or glob.glob(f'{DL}shoes01/clothes/{n}/*.obj')[0].split('/')[-1]
    x,vt,f,ft=fit('shoes01/clothes/'+n,n,o); w=body_weights(x,6); y=posed(x,w); print(n,len(x),len(f),y.min(0),y.max(0)); np.savez(W+n[:12]+'.npz',v=y,f=f)
