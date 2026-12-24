"""拼图看：python3 mont.py 输出.jpg 高 图..."""
import sys
from PIL import Image
h = int(sys.argv[2]); I = [Image.open(f).convert('RGB') for f in sys.argv[3:]]; I = [i.resize((round(i.width * h / i.height), h)) for i in I]; O = Image.new('RGB', (sum(i.width for i in I) + 6 * len(I), h)); x = 0
for i in I: O.paste(i, (x, 0)); x += i.width + 6
O.save(sys.argv[1], quality=88)
