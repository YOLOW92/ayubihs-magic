import re,sys
s=sys.stdin.read(); g=lambda p: (re.search(p,s) or [None,'?'])[1]
print(f"{sys.argv[1]:34s} {sys.argv[2]:12s} 平均 {g(r'平均 ([0-9./]+)'):13s} 95分位 {g(r'95 分位 ([0-9./]+)'):13s} 最慢 {g(r'最慢 ([0-9./]+)'):13s} 占核 {g(r'占核 ([0-9.]+)'):6s} 别人 {g(r'别人占 ([0-9.]+)'):5s} {g(r'指纹 (\w+)')}" if '平均' in s else sys.argv[1]+' 出错 '+s[-300:],flush=True)
