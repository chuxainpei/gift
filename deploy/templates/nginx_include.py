#!/usr/bin/env python3
"""Insert ONE `include /etc/nginx/snippets/gift-site.conf;` line into the pkusi.com server block(s) of an nginx site file.

  nginx_include.py <site-file> [--dry-run]

Rules (idempotent, minimal):
  * only top-level `server { ... }` blocks whose server_name mentions pkusi.com (or, when no block names it,
    the single block that listens on 443) are touched;
  * a block that listens on 443/ssl always gets the include; a port-80 block only when it serves content
    (has root/location/proxy_pass) rather than just `return 30x`;
  * a block that already includes gift-site.conf, or already defines a /gift location, is left alone;
  * nothing else in the file changes (the line is inserted right after the block's opening brace).
Prints a JSON summary. Exit 0 = ok (changed or already present), 3 = no suitable block found.
"""
import json, re, sys

INCLUDE = 'include /etc/nginx/snippets/gift-site.conf;'


def blocks(text):
    """yield (start_of_keyword, open_brace_idx, close_brace_idx) of top-level server blocks"""
    i, n, depth, out = 0, len(text), 0, []
    stack = []
    while i < n:
        c = text[i]
        if c == '#':
            j = text.find('\n', i); i = n if j < 0 else j; continue
        if c in '"\'':
            j = i + 1
            while j < n and text[j] != c:
                j += 2 if text[j] == '\\' else 1
            i = j + 1; continue
        if c == '{':
            head = text[:i].rstrip()
            m = re.search(r'(^|[;{}\s])(server)\s*$', head)
            stack.append((depth, i, m.start(2) if (m and depth == 0) else None))
            depth += 1
        elif c == '}':
            depth -= 1
            if stack:
                d, o, kw = stack.pop()
                if kw is not None and d == 0:
                    out.append((kw, o, i))
        i += 1
    return out


def strip_inner(body):
    # remove nested blocks so we can read the block's own directives
    res, depth = [], 0
    for ch in body:
        if ch == '{': depth += 1; continue
        if ch == '}': depth -= 1; continue
        if depth == 0: res.append(ch)
    return ''.join(res)


def main():
    path = sys.argv[1]; dry = '--dry-run' in sys.argv
    text = open(path, encoding='utf-8').read()
    bl = blocks(text)
    info = []
    for (kw, o, c) in bl:
        body = text[o + 1:c]
        own = strip_inner(body)
        names = ' '.join(re.findall(r'server_name\s+([^;]+);', own))
        listens = re.findall(r'listen\s+([^;]+);', own)
        ssl = any('443' in l or 'ssl' in l for l in listens)
        serves = bool(re.search(r'\b(location|root|proxy_pass|try_files|alias)\b', body)) and not re.fullmatch(r'\s*(listen[^;]*;\s*|server_name[^;]*;\s*|return\s+30[12][^;]*;\s*|#[^\n]*\n\s*)*', own)
        info.append({'open': o, 'close': c, 'names': names.strip(), 'listens': listens, 'ssl': ssl, 'serves': serves,
                     'has_include': 'gift-site.conf' in body, 'has_gift_location': bool(re.search(r'location\s+(\^~\s*|=\s*)?/gift\b', body))})
    named = [b for b in info if re.search(r'(^|\s|\.)pkusi\.com(\s|$)', b['names'])]
    targets = named if named else [b for b in info if b['ssl']][:1] if len([b for b in info if b['ssl']]) == 1 else []
    chosen = [b for b in targets if b['ssl'] or b['serves']]
    if not chosen:
        print(json.dumps({'ok': False, 'reason': 'no pkusi.com server block found', 'blocks': [{k: v for k, v in b.items() if k in ('names', 'listens')} for b in info]}, ensure_ascii=False)); sys.exit(3)
    changed = []
    for b in sorted(chosen, key=lambda x: -x['open']):
        if b['has_include'] or b['has_gift_location']:
            continue
        line_end = text.find('\n', b['open'])
        ins = b['open'] + 1 if line_end < 0 else line_end + 1
        text = text[:ins] + f'    {INCLUDE}  # gift-site (added by install.sh)\n' + text[ins:]
        changed.append({'names': b['names'], 'listens': b['listens']})
    if changed and not dry:
        open(path, 'w', encoding='utf-8').write(text)
    print(json.dumps({'ok': True, 'changed': changed, 'alreadyPresent': [b['names'] or b['listens'] for b in chosen if b['has_include']],
                      'skippedExistingGiftLocation': [b['names'] for b in chosen if b['has_gift_location'] and not b['has_include']], 'dryRun': dry}, ensure_ascii=False))


if __name__ == '__main__':
    main()
