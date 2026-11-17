#!/usr/bin/env python3
"""Deterministic zip: sorted entries, fixed 1980-01-01 timestamps, fixed permissions. Same input -> same bytes."""
import os, sys, zipfile
src, dst, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
entries = []
for d, _, fs in os.walk(src):
    for f in fs:
        p = os.path.join(d, f)
        entries.append((os.path.join(prefix, os.path.relpath(p, src)).replace(os.sep, '/'), p))
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for arc, p in sorted(entries):
        zi = zipfile.ZipInfo(arc, date_time=(1980, 1, 1, 0, 0, 0))
        zi.external_attr = 0o644 << 16
        zi.compress_type = zipfile.ZIP_DEFLATED
        with open(p, 'rb') as fh:
            z.writestr(zi, fh.read())
