# leaf_twigs.py 渲出的两张 png（data/cache/real-trees/）转成游戏用的 webp（public/textures/scans/）。
#   python3 scripts/blender/leaf_atlas_webp.py
import os
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__))
src, out = os.path.join(here, '..', '..', 'data', 'cache', 'real-trees'), os.path.join(here, '..', '..', 'public', 'textures', 'scans')
# 颜色：有损 90，透明度无损（exact：透明处外扩的颜色留着）。法线：有损 92。
Image.open(os.path.join(src, 'tree-leaves.png')).save(os.path.join(out, 'tree-leaves.webp'), quality=90, method=6, exact=True)
Image.open(os.path.join(src, 'tree-leaves-n.png')).convert('RGB').save(os.path.join(out, 'tree-leaves-n.webp'), quality=92, method=6)
for f in ('tree-leaves.webp', 'tree-leaves-n.webp'):
    print(f, round(os.path.getsize(os.path.join(out, f)) / 1e6, 2), 'MB')
