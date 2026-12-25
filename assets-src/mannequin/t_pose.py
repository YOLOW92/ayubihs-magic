import sys; from body import *; from recipes import *; from figure import posed; from rend import rend
for p in sys.argv[1:]:
    ly = []; q = p.split(':')
    b = Body(q[1] if len(q) > 1 else 'f'); F_ = posed(b, q[0]); y = F_['y'][:b.nb]
    rend('pose_' + q[0], [dict(v=y, t=b.tri, c=(.6, .56, .52), r=.4)], [(0, .9, 3.6), (90, .9, 3.6), (215, .9, 3.6), (40, .9, 3.6)], size=(330, 640), ao=6)
