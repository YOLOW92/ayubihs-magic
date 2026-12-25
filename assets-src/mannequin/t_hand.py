import sys; from build import *; from rend import rend
rec = pickle.load(open(W + f'rec_{sys.argv[1]}.pkl', 'rb')); k = int(sys.argv[2]); m = rec['parts'][k][0]; q = m['z'][:, 0] == 0; c = m['v'][q].mean(0); L = [dict(v=v[0]['v'], t=v[0]['t'], n=v[0]['n'], c=(.6, .5, .42) if kk == k else (.3, .32, .36), r=.4) for kk, v in rec['parts'].items()]
rend('hand_' + sys.argv[1], L, [(a, c[1], .55, c[0], c[2], 10, 30) for a in (0, 90, 180, 270)], size=(420, 420), ao=10, ss=2)
