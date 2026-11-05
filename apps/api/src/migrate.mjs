#!/usr/bin/env node
// Apply pending DB migrations and exit (install.sh runs this before restarting the service).
import path from 'node:path';
import { config } from './config.mjs';
import { SqliteRepo } from './repo/sqlite.mjs';
const repo = new SqliteRepo(path.join(config.dataDir, 'gift.db'));
console.log(`db ${path.join(config.dataDir, 'gift.db')} schema v${repo.schemaVersion()}`);
if (process.argv[2] === '--backup') { const out = process.argv[3]; repo.db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`); console.log(`backup → ${out}`); }
