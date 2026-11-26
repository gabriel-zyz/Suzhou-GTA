# Cut single leaves out of the scans into strips for the Blender bake: each leaf upright in a slot, RGB = colour
# relative to the leaf's own mean (0.5 = mean, linear), A = opacity.
import sys, numpy as np
from PIL import Image
from scipy import ndimage
dl, out = sys.argv[1], sys.argv[2]
def lin(v): return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
def strip(name, color, alpha, slot, minarea=1500, flip=False, maxn=8):
    c = np.asarray(Image.open(color).convert('RGB'), dtype=np.float32) / 255
    a = np.asarray(Image.open(alpha).convert('L'), dtype=np.float32) / 255
    lab, n = ndimage.label(a > 0.5)
    leaves = []
    for i, sl in enumerate(ndimage.find_objects(lab)):
        m = lab[sl] == i + 1
        if m.sum() < minarea: continue
        cc, aa = lin(c[sl]), np.where(m, a[sl], 0)
        mean = cc[m].mean(0)
        rel = np.clip(cc / mean * 0.5, 0, 1)
        rel[~m] = 0.5
        rgba = np.dstack([rel, aa])
        if flip: rgba = rgba[::-1]
        im = Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA')
        # fit in the slot, keeping the aspect, the foot at the slot's bottom middle
        k = min(slot[0] / im.width, slot[1] / im.height)
        im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
        cell = Image.new('RGBA', slot, (128, 128, 128, 0))
        cell.paste(im, ((slot[0] - im.width) // 2, slot[1] - im.height))
        leaves.append((m.sum(), cell, im.width / slot[0], im.height / slot[1]))
    leaves = leaves[:maxn]
    W = Image.new('RGBA', (slot[0] * len(leaves), slot[1]), (128, 128, 128, 0))
    for i, (_, cell, w, h) in enumerate(leaves): W.paste(cell, (i * slot[0], 0))
    W.save(f'{out}/{name}.png')
    print(name, len(leaves), W.size, [(round(w, 2), round(h, 2)) for _, _, w, h in leaves])
strip('camphor', f'{dl}/ph/island_tree_01_leaves_diff_1k.jpg', f'{dl}/ph/island_tree_01_leaves_alpha_1k.jpg', (96, 192))
strip('plane', f'{dl}/x010/LeafSet010_1K-JPG_Color.jpg', f'{dl}/x010/LeafSet010_1K-JPG_Opacity.jpg', (192, 224))
strip('maple', f'{dl}/x021/LeafSet021_1K-JPG_Color.jpg', f'{dl}/x021/LeafSet021_1K-JPG_Opacity.jpg', (128, 176))
strip('willow', f'{dl}/ph/tree_small_02_leaves_diff_1k.jpg', f'{dl}/ph/tree_small_02_leaves_alpha_1k.jpg', (48, 224), minarea=3000)
