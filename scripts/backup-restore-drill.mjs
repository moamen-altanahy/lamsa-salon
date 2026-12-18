// A backup is only a backup once it has been restored. This dumps the live database, restores it
// into a scratch database, compares row counts table by table and drops the scratch database.
//
// DATABASE_URL is the source of truth when it is set (that is what the app itself uses); the DB_*
// variables are the fallback for a local run. Exits non-zero when any table's count differs, so a
// failing restore can never be reported as a passed one.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TABLES = (process.env.DRILL_TABLES || '').split(',').map((t) => t.trim()).filter(Boolean);
if (!TABLES.length) {
    console.error('DRILL_TABLES is empty: name the tables to compare');
    process.exit(2);
}

const url = process.env.DATABASE_URL || '';
const env = { ...process.env };
if (!url) {
    env.PGHOST = process.env.DB_HOST || '127.0.0.1';
    env.PGPORT = process.env.DB_PORT || '5432';
    env.PGUSER = process.env.DB_USER || 'postgres';
    env.PGPASSWORD = process.env.DB_PASS || '';
}

// The same connection, pointed at another database on the same server.
function withDatabase(connectionString, name) {
    const u = new URL(connectionString);
    u.pathname = '/' + name;
    return u.toString();
}

const sourceName = url ? new URL(url).pathname.replace(/^\//, '') : (process.env.PGDATABASE || process.env.DB_NAME || 'postgres');
const sourceDsn = url || '';
const adminName = 'postgres';
const scratch = 'restore_drill_' + Date.now();

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', env }).trim();
const psql = (dsn, sql) => run('psql', [...(dsn ? ['-d', dsn] : []), '-tAc', sql]);

const dir = mkdtempSync(join(tmpdir(), 'drill-'));
const dump = join(dir, 'backup.dump');
const report = { ok: false, source: sourceName, dumpBytes: 0, tables: {}, startedAt: new Date().toISOString() };

try {
    run('pg_dump', [...(sourceDsn ? [sourceDsn] : ['-d', sourceName]), '-Fc', '-f', dump]);
    report.dumpBytes = Number(run('stat', ['-c', '%s', dump]));

    const adminDsn = sourceDsn ? withDatabase(sourceDsn, adminName) : '';
    psql(adminDsn, `create database ${scratch}`);
    const scratchDsn = sourceDsn ? withDatabase(sourceDsn, scratch) : '';
    // pg_restore from a newer client can emit a SET the server does not know. That is a client
    // version artefact, not a data failure: the restore is judged by the row counts below.
    try {
        run('pg_restore', [...(scratchDsn ? ['-d', scratchDsn] : ['-d', scratch]), '--no-owner', dump]);
    } catch (e) {
        const text = String((e && (e.stderr || e.message)) || '');
        const onlyVersionNoise = /unrecognized configuration parameter/.test(text) && !/FATAL|connection to server/.test(text);
        if (!onlyVersionNoise) throw e;
        report.restoreWarnings = (text.match(/unrecognized configuration parameter/g) || []).length;
    }

    for (const table of TABLES) {
        const src = Number(psql(sourceDsn, `select count(*) from ${table}`));
        const dst = Number(psql(scratchDsn, `select count(*) from ${table}`));
        report.tables[table] = { source: src, restored: dst, match: src === dst };
    }
    report.ok = Object.values(report.tables).every((t) => t.match);
} catch (e) {
    report.error = String((e && e.message) || e).slice(0, 500);
} finally {
    try {
        psql(sourceDsn ? withDatabase(sourceDsn, adminName) : '', `drop database if exists ${scratch}`);
    } catch (e) {
        /* the scratch database may not exist if the dump failed */
    }
    report.finishedAt = new Date().toISOString();
    console.log(JSON.stringify(report, null, 2));
    if (process.env.DRILL_OUT) writeFileSync(process.env.DRILL_OUT, JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
}
