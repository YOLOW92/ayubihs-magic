cd /content/judge; export PYTHONPATH=py OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
for s in collapse meteor clump rubble meteor-nocut; do for e in rapier-flat reference custom rapier-src jolt islands tune-all; do echo out/snap/$s@$e.rec data/snap/$s.scene; done; done > l; for s in hulls pile1 pile2; do for e in rapier-flat reference custom rapier-src jolt islands tune-all; do echo out/micro/$s@$e.rec micro/$s.scene; done; done >> l
nice xargs -P 9 -L 1 python3 pen.py < l | sort
