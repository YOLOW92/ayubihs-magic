"""把 r00..r15.png 拼成 window_interior.png（4x4，2048）"""
import sys
from PIL import Image
d = sys.argv[1]; A = Image.new('RGB', (2048, 2048))
for i in range(16): A.paste(Image.open(f'{d}/r{i:02d}.png').convert('RGB').resize((512, 512), Image.LANCZOS), ((i % 4) * 512, (i // 4) * 512))
A.save(f'{d}/window_interior.png', compress_level=9); A.save(f'{d}/window_interior.avif', quality=80, speed=4)
