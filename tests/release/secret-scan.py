#!/usr/bin/env python3
"""Secret scan of a release tarball, including archives nested inside it (the bundled Node .tar.xz).
Never prints a secret value: findings show file, rule and a masked excerpt; live env values are only counted.
  python3 tests/release/secret-scan.py deploy/out/gift-site-<ver>.tgz [--out evidence/r04/release/secret-scan.json]
"""
import hashlib, io, json, os, re, sys, tarfile

RULES = {
    'private_key': rb'-----BEGIN [A-Z ]*PRIVATE KEY-----',
    'url_credentials': rb'[a-z][a-z0-9+.-]*://[^/\s:@"\'<>]{1,64}:[^/\s@"\'<>]{3,128}@[A-Za-z0-9.-]+',
    'admin_token_value': rb'ADMIN_TOKEN\s*=\s*[\'"]?[A-Za-z0-9_\-]{12,}',
    'smtp_pass_value': rb'SMTP_PASS\s*=\s*[\'"]?[^\s\'"$]{6,}',
    'proxy_env_value': rb'(?i)https?_proxy\s*=\s*[\'"]?[a-z]+://\S+',
    'github_token': rb'(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}',
    'openai_like_key': rb'\bsk-[A-Za-z0-9]{20,}',
    'aws_key': rb'AKIA[0-9A-Z]{16}',
    'aliyun_key': rb'\bLTAI[0-9A-Za-z]{12,}',
    'google_api_key': rb'AIza[0-9A-Za-z_\-]{35}',
    'slack_token': rb'xox[abposr]-[A-Za-z0-9-]{10,}',
    'bearer_literal': rb'Bearer [A-Za-z0-9_\-\.]{24,}',
    'sandbox_path': rb'/workspace/projects/|/tmp/gift-data',
}
BAD_NAMES = re.compile(r'(\.db|\.db-wal|\.db-shm|\.sqlite3?|\.env|\.pem|\.key|\.p12|id_rsa[^/]*|storage[^/]*\.json|cookies[^/]*|smtp-pass[^/]*)$', re.I)
ENV_NAMES = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'ADMIN_TOKEN', 'SMTP_PASS', 'SMTP_USER']
live = {k: os.environ[k].encode() for k in ENV_NAMES if len(os.environ.get(k, '')) >= 8}
# documentation placeholders / test fixtures that look like credentials but are not
ALLOW = [rb'user:pass@', rb'USER:PASS@', rb'<', rb'example', rb'\$\{', rb'\$[A-Z]', rb'smoke-admin', rb'rb-admin', rb'xxx', rb'%s']

HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = set()
try:
    for line in open(os.path.join(HERE, '../../deploy/vendor/SHASUMS256.txt')): VENDOR.add(line.split()[0])
except OSError: pass

def mask(b):
    s = b.decode('utf-8', 'replace'); return (s[:6] + '…' + f'({len(s)} chars)') if len(s) > 8 else '…'

def scan_bytes(name, data, findings, stats):
    stats['files'] += 1
    if BAD_NAMES.search(name): findings.append({'file': name, 'rule': 'forbidden_filename'})
    for rule, rx in RULES.items():
        for m in re.finditer(rx, data):
            frag = m.group(0)
            if rule in ('url_credentials', 'bearer_literal', 'admin_token_value', 'smtp_pass_value') and any(re.search(a, frag) for a in ALLOW): continue
            findings.append({'file': name, 'rule': rule, 'excerpt': mask(frag)})
            if len([f for f in findings if f['file'] == name and f['rule'] == rule]) > 3: break
    for k, v in live.items():
        if v in data: findings.append({'file': name, 'rule': f'live_env_value:{k}'})

def walk_tar(tf, prefix, findings, stats):
    for m in tf:
        if not m.isfile(): continue
        name = prefix + m.name
        f = tf.extractfile(m); data = f.read()
        if name.endswith(('.tar.xz', '.tgz', '.tar.gz', '.tar')):
            h = hashlib.sha256(data).hexdigest(); stats['nested'].append({'name': name, 'sha256': h, 'officialNodeRelease': h in VENDOR})
            if h in VENDOR: stats['vendor_prefixes'].append(name + '!/')
            with tarfile.open(fileobj=io.BytesIO(data)) as inner: walk_tar(inner, name + '!/', findings, stats)
            continue
        scan_bytes(name, data, findings, stats)

def main():
    tgz = sys.argv[1]; out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else None
    findings, stats = [], {'files': 0, 'nested': [], 'vendor_prefixes': []}
    with tarfile.open(tgz) as tf: walk_tar(tf, '', findings, stats)
    # sandbox paths inside the bundled Node runtime are impossible; inside app/ they are a leak worth fixing but not a secret
    # pattern hits inside a byte-identical official nodejs.org archive (sha256 listed in deploy/vendor/SHASUMS256.txt) are vendor
    # content (random bytes in the node binary, npm docs), not credentials of ours; they are reported separately
    vend = lambda f: any(f['file'].startswith(p) for p in stats['vendor_prefixes'])
    vendor = [f for f in findings if vend(f)]
    secret = [f for f in findings if f['rule'] != 'sandbox_path' and not vend(f)]
    res = {'tarball': os.path.basename(tgz), 'filesScanned': stats['files'], 'nestedArchivesScanned': stats['nested'],
           'liveEnvValuesChecked': sorted(live.keys()), 'rules': sorted(RULES.keys()) + ['forbidden_filename'],
           'secretFindings': secret, 'vendorPatternHits': vendor, 'sandboxPathFindings': [f for f in findings if f['rule'] == 'sandbox_path'], 'ok': not secret}
    if out:
        os.makedirs(os.path.dirname(out), exist_ok=True); json.dump(res, open(out, 'w'), indent=1, ensure_ascii=False)
    print(json.dumps({k: (v if k not in ('secretFindings', 'sandboxPathFindings', 'vendorPatternHits', 'rules') else (v[:30] if k == 'secretFindings' else len(v))) for k, v in res.items()}, ensure_ascii=False, indent=1))
    sys.exit(0 if res['ok'] else 1)

main()
