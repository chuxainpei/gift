#!/usr/bin/env python3
"""把引擎美术库里已有的道具画成预览用的 PNG（不新增美术，只做导出）。

来源：gift/engine/pixel-letter-studio/tools/art/props.py
  mailbox()        16×32  家门口的信箱（免费短篇 park 变体的第一章）
  open_book()      24×16  摊开的书，书页里夹着便条（library 变体）
  classmate_note() 16×16  便条（track 变体里对方在跑道边递过来的便条）

用法：python3 tools/make_props.py   （在本目录执行；需要 Pillow）
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.abspath(os.path.join(HERE, '..', '..', '..', 'engine', 'pixel-letter-studio'))
OUT = os.path.join(HERE, '..', 'assets')

sys.path.insert(0, ENGINE)
from tools.art.props import mailbox, open_book, classmate_note  # noqa: E402

JOBS = [('mailbox.png', mailbox), ('open_book.png', open_book), ('note.png', classmate_note)]

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, fn in JOBS:
        im = fn()
        path = os.path.join(OUT, name)
        im.save(path)
        print(f'{name} {im.size[0]}x{im.size[1]} -> {os.path.relpath(path, os.path.join(HERE, ".."))}')
