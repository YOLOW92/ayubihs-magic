# python3 sheet.py 出.jpg 列数 图…   图上写文件名
import sys
from PIL import Image, ImageDraw, ImageFont
F=sys.argv[3:]; n=int(sys.argv[2]); I=[Image.open(f).convert('RGB') for f in F]; w,h=I[0].size; S=Image.new('RGB',(w*n,h*((len(I)+n-1)//n)))
for i,(im,f) in enumerate(zip(I,F)): d=ImageDraw.Draw(im); t=f.split('/')[-1][:-4]; d.rectangle((0,0,8+7*len(t),16),fill=(0,0,0)); d.text((4,2),t,fill=(255,255,255)); S.paste(im,(w*(i%n),h*(i//n)))
S.save(sys.argv[1],quality=85)
