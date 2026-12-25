from rec import *
for s in ('wall','ccd'):
    for th in(15,20,30):
        m,A,X,u=snap(f'out/micro/{s}{th}@jolt.rec'); I=dec(f'micro/wall{th}.scene')[0]['info']; print(s,th,'Jolt 穿过去/40，速度 15 25 36 45 60：',[(X[:,L,0].max(0)>th/200+.05).sum() for v,L in I['G']])
