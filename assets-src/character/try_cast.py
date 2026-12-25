"""选材试穿：把九个法术的候选动捕原样做成一个包，穿上真模型看剪影。只用来挑，不进游戏"""
import pack; from mocap import get
Q = dict(blast=('accad:Male2_E4_CrossRight', .45, 1.35), blastL=('accad:Male2_E3_CrossLeft', .45, 1.35), quake=('cmu:144_28', 8.2, 9.8), gather=('cmu:120_04', 10.9, 12.6), throw2=('cmu:120_03', 8.4, 9.7), bolt=('accad:Male2_D9_Victory1', 1.5, 5.0), windspin=('accad:Male2_G19_ReverseSpinCrescentLeft', .5, 2.0), frost=('cmu:124_09', 3.6, 5.6), lift=('accad:Male2_E8_UppercutRight', .2, 1.2), chop=('cmu:79_01', 2.2, 3.3), sky=('cmu:56_02', 20.5, 22.6), dig=('cmu:80_05', 3.3, 4.6))
C = {}
for k, (n, a, b) in Q.items(): L, r = get(n, a, b); C[k] = dict(L=L, root=r)
pack.save('trycast', C)
