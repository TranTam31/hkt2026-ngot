import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('/private/tmp/orgmemory_render_round2')
out = src / 'sheets'
out.mkdir(exist_ok=True)
pages = sorted(src.glob('page-*.png'), key=lambda p: int(p.stem.split('-')[1]))
font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', 32)
pad = 24
label_h = 56
for batch_idx in range(0, len(pages), 4):
    batch = pages[batch_idx:batch_idx+4]
    images = [Image.open(p).convert('RGB') for p in batch]
    w = max(im.width for im in images)
    h = max(im.height for im in images)
    sheet = Image.new('RGB', (w*2 + pad*3, (h+label_h)*2 + pad*3), (225, 230, 235))
    d = ImageDraw.Draw(sheet)
    for j, (path, im) in enumerate(zip(batch, images)):
        col = j % 2
        row = j // 2
        x = pad + col*(w+pad)
        y = pad + row*(h+label_h+pad)
        page_no = int(path.stem.split('-')[1])
        d.text((x, y), f'PAGE {page_no}', font=font, fill=(16, 42, 67))
        sheet.paste(im, (x, y+label_h))
    first = batch_idx + 1
    last = batch_idx + len(batch)
    sheet.save(out / f'sheet-{first:02d}-{last:02d}.png')
