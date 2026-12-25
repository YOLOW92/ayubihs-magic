#!/usr/bin/env python3
"""先排队、轮到了再读最新的打包和 spec 跑：slot.py <目录>。排队可能要一两个小时，这期间还能改。目录里有 ready 文件才跑，没有就让给下一个。独占不许超过 8 分钟，到点自己退"""
import fcntl,os,sys
os.chdir(sys.argv[1]); q=open('/tmp/gpuq.lock','a'); fcntl.flock(q,fcntl.LOCK_EX); s=[open(f'/tmp/gpu{i}.lock','a') for i in (0,1)]; [fcntl.flock(x,fcntl.LOCK_EX) for x in s]; fcntl.flock(q,fcntl.LOCK_UN)
if not os.path.exists('ready'): print('还没准备好，让给下一个'); sys.exit(3)
import subprocess; sys.exit(subprocess.call(['timeout','470',sys.executable,'bench.py','dist','out','spec.json'],env={**os.environ,'HAVE_SLOT':'1'}))
