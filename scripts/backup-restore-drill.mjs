// A backup is only a backup once it has been restored. This dumps the live database, restores it
// into a scratch database, compares row counts table by table and drops the scratch database.
// Needs pg_dump / pg_restore / psql on PATH and DATABASE_URL (or DB_* variables) pointing at the source.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The tables this product's data lives in, comma separated in DRILL_TABLES.
const TABLES = (process.env.DRILL_TABLES || '').split(',').map((t) => t.trim()).filter(Boolean);
if (!TABLES.length) {
    console.error('DRILL_TABLES is empty: name the tables to compare');
    process.exit(2);
}
const dbUrl = process.env.DATABASE_URL;
const base = dbUrl
    ? { args: [dbUrl], env: {} }
    : {
          args: [],
          env: {
              PGHOST: process.env.DB_HOST || '127.0.0.1',
              PGPORT: process.env.DB_PORT || '5432',
              PGUSER: process.env.DB_USER || 'erp',
              PGPASSWORD: process.env.DB_PASS || '',
          },
      };

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', env: { ...process.env, ...(base.env || {}) }, ...opts }).trim();
const psql = (target, sql) => run('psql', [...(base.args.length ? ['-d', target] : ['-d', target]), '-tAc', sql]);

const dir = mkdtempSync(join(tmpdir(), 'drill-'));
const dump = join(dir, 'backup.dump');
const scratch = `restore_drill_${Date.now()}`;
const sourceDb = process.env.PGDATABASE || process.env.DB_NAME || 'erp_db';

const report = { ok: false, dumpBytes: 0, tables: {}, startedAt: new Date().toISOString() };
try {
    run('pg_dump', [...(base.args.length ? base.args : ['-d', sourceDb]), '-Fc', '-f', dump]);
    report.dumpBytes = Number(run('stat', ['-c', '%s', dump]));
    run('psql', ['-d', sourceDb, '-c', `create database ${scratch}`]);
    run('pg_restore', [...(base.args.length ? ['-d', scratch] : ['-d', scratch]), '--no-owner', dump]);

    for (const table of TABLES) {
        const src = Number(psql(sourceDb, `select count(*) from ${table}`));
        const dst = Number(psql(scratch, `select count(*) from ${table}`));
        report.tables[table] = { source: src, restored: dst, match: src === dst };
        if (src !== dst) report.ok = false;
    }
    report.ok = Object.values(report.tables).every((t) => t.match);
} catch (e) {
    report.error = String(e.message || e).slice(0, 500);
} finally {
    try {
        run('psql', ['-d', sourceDb, '-c', `drop database if exists ${scratch}`]);
    } catch {
        /* the scratch database may not exist if the dump failed */
    }
    report.finishedAt = new Date().toISOString();
    console.log(JSON.stringify(report, null, 2));
    if (process.env.DRILL_OUT) (await import('node:fs')).writeFileSync(process.env.DRILL_OUT, JSON.stringify(report, null, 2));
    if (!report.ok) process.exit(1);
}
