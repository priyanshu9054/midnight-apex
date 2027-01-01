"""Texture sheets for the people: body, head and hair of each in one 1024 square. Run after import_people.py.

    python3 -I art/scripts/people_skins.py
"""
import os, json
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', 'sources', 'people'); OUT = os.path.join(HERE, '..', '..', 'public', 'textures', 'people')
SHEET = dict(body=(0, 0, 1024, 640), head=(0, 640, 640, 384), opacity=(640, 640, 384, 192))
os.makedirs(OUT, exist_ok=True); total = 0
for i, n in enumerate(json.load(open(os.path.join(HERE, '..', '..', 'public', 'models', 'people.json')))['names']):
    sheet = Image.new('RGB', (1024, 1024), (40, 34, 30)); folder = f'{ROOT}/{n}/Textures'
    for part, (x, y, w, h) in SHEET.items():
        f = [f for f in os.listdir(folder) if f.endswith(f'_{part}_color.tga')]
        if not f: continue
        im = Image.open(f'{folder}/{f[0]}'); rgb = im.convert('RGB').resize((w, h), Image.LANCZOS); sheet.paste(rgb, (x, y))
        # Where hair and lashes are see-through goes below, as its own grey picture.
        if part == 'opacity': sheet.paste(im.convert('RGBA').getchannel('A').resize((w, h), Image.LANCZOS).convert('RGB'), (x, y + h))
    p = f'{OUT}/{i}.webp'; sheet.save(p, quality=84, method=6); total += os.path.getsize(p)
print('sheets', i + 1, 'bytes', total)
