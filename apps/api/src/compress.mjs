// 响应压缩：按 Accept-Encoding 协商 brotli / gzip，只压文本类 MIME。
// 静态文件按 (路径, mtime, size, 编码) 缓存压缩结果，immutable 资源命中后零 CPU。
import zlib from 'node:zlib';
import fs from 'node:fs';

// 已经压缩过的格式不再压，压缩收益接近 0 且白烧 CPU
const INCOMPRESSIBLE = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/x-icon', 'font/woff2', 'audio/wav', 'audio/mpeg', 'video/mp4', 'application/zip']);
const MIN_BYTES = 1024; // 小于 1 KiB 的响应压缩不划算
const MAX_CACHE_BYTES = 8 * 1024 * 1024; // 压缩缓存上限
const MAX_CACHE_ENTRIES = 256;

const cache = new Map();
let cacheBytes = 0;

const parseAcceptEncoding = (header) => {
  const out = new Map();
  for (const part of String(header || '').split(',')) {
    const [raw, ...params] = part.trim().split(';');
    const name = raw.trim().toLowerCase();
    if (!name) continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const weight = q ? Number.parseFloat(q.slice(2)) : 1;
    if (Number.isFinite(weight) && weight > 0) out.set(name, weight);
  }
  return out;
};

/** 协商编码：brotli 优先，其次 gzip；都不接受返回 null（此时原样发送）。 */
export function negotiate(req) {
  const accept = parseAcceptEncoding(req.headers['accept-encoding']);
  if (!accept.size) return null;
  if (accept.has('br')) return 'br';
  if (accept.has('gzip')) return 'gzip';
  return null;
}

const compress = (buf, enc) => (enc === 'br'
  ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } })
  : zlib.gzipSync(buf, { level: 6 }));

const cacheSet = (key, value) => {
  if (cache.size >= MAX_CACHE_ENTRIES || cacheBytes + value.length > MAX_CACHE_BYTES) {
    // 简单淘汰：清空最旧的一半，避免单次请求抖动
    let dropped = 0;
    for (const k of cache.keys()) { if (dropped >= MAX_CACHE_ENTRIES / 2) break; cacheBytes -= cache.get(k).length; cache.delete(k); dropped += 1; }
    if (cacheBytes + value.length > MAX_CACHE_BYTES) { cache.clear(); cacheBytes = 0; }
  }
  cache.set(key, value);
  cacheBytes += value.length;
};

/** 该 MIME 是否值得压缩。 */
export const worthCompressing = (mime) => !!mime && !INCOMPRESSIBLE.has(String(mime).split(';')[0].trim().toLowerCase());

/**
 * 压缩一段内存缓冲。返回 { body, encoding }；不值得压或失败时 encoding 为 null、body 为原缓冲。
 * 失败不抛：压缩是纯优化，任何异常都退回原样发送。
 */
export function compressBuffer(buf, enc, mime) {
  if (!enc || buf.length < MIN_BYTES || !worthCompressing(mime)) return { body: buf, encoding: null };
  try { return { body: compress(buf, enc), encoding: enc }; } catch { return { body: buf, encoding: null }; }
}

/**
 * 压缩磁盘文件（带缓存）。st 由调用方传入以复用 stat 结果。
 * 返回 { body, encoding }；encoding 为 null 表示应走原样流式发送。
 */
export function compressFile(file, st, enc, mime) {
  if (!enc || st.size < MIN_BYTES || !worthCompressing(mime)) return { body: null, encoding: null };
  const key = `${file}|${st.size}|${Math.floor(st.mtimeMs)}|${enc}`;
  const hit = cache.get(key);
  if (hit) return { body: hit, encoding: enc };
  let raw;
  try { raw = fs.readFileSync(file); } catch { return { body: null, encoding: null }; }
  let out;
  try { out = compress(raw, enc); } catch { return { body: null, encoding: null }; }
  if (out.length >= raw.length) return { body: null, encoding: null }; // 压不小就别压
  cacheSet(key, out);
  return { body: out, encoding: enc };
}

/** 统计信息，供健康检查与压测观察。 */
export const compressionStats = () => ({ entries: cache.size, bytes: cacheBytes });
