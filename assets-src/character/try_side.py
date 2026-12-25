import pack
C={}
for k,n,w,kw in (('sl','style:Neutral_SW',90,{}),('sr','style:Neutral_SW',-90,{}),('rl','style:Neutral_SR',90,dict(v=(1.2,9))),('rr','style:Neutral_SR',-90,dict(v=(1.2,9))),('bw','style:Neutral_BW',180,{}),('br','accad:Male1_C07_RunBack',180,dict(dmin=.45))): C[k]=pack.loop(n,w,skip=0 if 'accad' in n else 6.5,**kw)
C['cw']=pack.loop('cmu:136_09',0,skip=3); C['up']=pack.loop('cmu:83_34',0,skip=3.4,dmin=.8,dmax=1.6)
pack.save('side',C)
