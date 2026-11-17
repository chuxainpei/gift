#!/usr/bin/env python3
"""Source package: python3 tools/package_source.py <out.zip>
Includes everything needed to re-run the pipeline (sources, lockfile, story inputs, vendor font + licences, docs);
excludes node_modules/, out/, caches. Restore deps with `npm ci` (offline mirror or registry)."""
import os, sys, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
dst = sys.argv[1]
SKIP_DIRS = {'node_modules', 'out', '__pycache__', '.git', 'dist-tmp', '.frames'}
entries = []
for d, dirs, files in os.walk(ROOT):
    dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS)
    for f in files:
        if f.endswith(('.pyc',)):
            continue
        p = os.path.join(d, f)
        entries.append((os.path.join('pixel-letter-studio', os.path.relpath(p, ROOT)).replace(os.sep, '/'), p))
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for arc, p in sorted(entries):
        zi = zipfile.ZipInfo(arc, date_time=(1980, 1, 1, 0, 0, 0)); zi.external_attr = 0o644 << 16; zi.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(zi, open(p, 'rb').read())
print(f'{dst}: {len(entries)} files, {os.path.getsize(dst)} bytes')
