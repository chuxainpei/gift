#!/usr/bin/env node
// Local static preview of a built game:  node tools/serve-dist.mjs out/xiaoman/dist [--port 8080] [--prefix /some/sub/path/]
import path from 'node:path';
import { serve } from '../tests/e2e/serve.mjs';
const a = process.argv.slice(2);
const dir = path.resolve(a.find((x) => !x.startsWith('--') && !/^\d+$/.test(x) && !x.startsWith('/')) || 'out/xiaoman/dist');
const port = Number(a[a.indexOf('--port') + 1]) || 8080;
const prefix = a.includes('--prefix') ? a[a.indexOf('--prefix') + 1] : '/';
const s = await serve(dir, { port, prefix });
console.log(`serving ${dir}\n  → http://127.0.0.1:${s.port}${prefix}   (Ctrl+C to stop)`);
