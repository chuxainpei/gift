#!/usr/bin/env python3
"""Server-side image processing for uploads (Pillow). No AI, no recognition.

  image_tool.py probe   <in>                       → JSON {ok, format, width, height}
  image_tool.py process <in> <out> <maxEdge>        → EXIF-orientation normalised, EXIF/GPS stripped, long edge ≤ maxEdge
  image_tool.py crop    <in> <out> x y w h W H      → crop normalised rect (0–1, after orientation), resize to W×H
  image_tool.py check                               → prints Pillow / fontTools / brotli availability
"""
import json, sys


def out(o, code=0):
    print(json.dumps(o)); sys.exit(code)


def main():
    cmd = sys.argv[1]
    if cmd == 'check':
        r = {}
        for m in ('PIL', 'fontTools', 'brotli'):
            try:
                __import__(m); r[m] = True
            except Exception:
                r[m] = False
        out(r)
    from PIL import Image, ImageOps
    Image.MAX_IMAGE_PIXELS = 40_000_000
    if cmd == 'probe':
        try:
            with Image.open(sys.argv[2]) as im:
                im.verify()
            with Image.open(sys.argv[2]) as im:
                out({'ok': True, 'format': im.format, 'width': im.width, 'height': im.height})
        except Exception as e:
            out({'ok': False, 'error': type(e).__name__}, 0)
    if cmd == 'process':
        src, dst, edge = sys.argv[2], sys.argv[3], int(sys.argv[4])
        with Image.open(src) as im:
            fmt = im.format
            im = ImageOps.exif_transpose(im)
            im.thumbnail((edge, edge), Image.LANCZOS)
            if fmt == 'JPEG' or im.mode not in ('RGBA', 'LA', 'P'):
                im = im.convert('RGB'); im.save(dst, 'JPEG', quality=88, optimize=True)  # no exif= → metadata dropped
                fmt_out = 'image/jpeg'
            else:
                im = im.convert('RGBA'); im.save(dst, 'PNG', optimize=True)
                fmt_out = 'image/png'
            out({'ok': True, 'width': im.width, 'height': im.height, 'mime': fmt_out})
    if cmd == 'crop':
        src, dst = sys.argv[2], sys.argv[3]
        x, y, w, h = (float(v) for v in sys.argv[4:8]); W, H = int(sys.argv[8]), int(sys.argv[9])
        with Image.open(src) as im:
            im = im.convert('RGB')
            iw, ih = im.size
            box = [max(0, x) * iw, max(0, y) * ih, min(1, x + w) * iw, min(1, y + h) * ih]
            # keep the user's centre, force the target aspect inside the image (never a blind centre-crop of the whole photo)
            bw, bh = box[2] - box[0], box[3] - box[1]
            cx, cy = box[0] + bw / 2, box[1] + bh / 2
            ar = W / H
            if bw / max(bh, 1) > ar: bw = bh * ar
            else: bh = bw / ar
            bw, bh = min(bw, iw), min(bh, ih)
            l = min(max(0, cx - bw / 2), iw - bw); t = min(max(0, cy - bh / 2), ih - bh)
            im.crop((round(l), round(t), round(l + bw), round(t + bh))).resize((W, H), Image.LANCZOS).save(dst, 'PNG', optimize=True)
            out({'ok': True, 'box': [round(l), round(t), round(bw), round(bh)]})
    out({'ok': False, 'error': 'unknown command'}, 2)


if __name__ == '__main__':
    main()
