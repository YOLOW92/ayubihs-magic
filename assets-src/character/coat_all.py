import subprocess, sys
for a in (['lo', '4.8'], ['hi', '1.5']):
    r = subprocess.run([sys.executable, '-u', 'coat.py', *a]); 
    if r.returncode: sys.exit(r.returncode)
