// Turns the real test, coverage and load output into the file the Status page reads.
// Nothing here is typed by hand: every number comes from a runner or is left at zero.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';

const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : fallback;
};
const readJson = (path) => (path && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);

const coverage = readJson(arg('coverage', 'coverage/coverage-summary.json'));
const jest = readJson(arg('jest', 'test-results.json'));
const nodeTestLog = arg('node-test-log', null);
const load = readJson(arg('load', 'load-results.json'));
const drill = readJson(arg('drill', 'drill.json'));
const e2eLog = arg('e2e-log', null);
// The browser suite writes its own JSON: a count from the runner, not from a hand-kept list.
const playwright = readJson(arg('playwright', 'playwright-report.json'));
const out = arg('out', 'src/status/status.generated.ts');
const whatsNewPath = arg('whats-new', 'docs/whats-new.json');

// The staging host is a second Vercel project on the staging branch. It is only published when a
// stranger can actually open it, so it comes from --staging and stays null otherwise - the row then
// reads "not deployed yet" rather than naming a dead host.
const staging = arg('staging', process.env.STAGING_URL || null);
const liveUrl = arg('live', process.env.LIVE_URL || null);

let e2ePassed = 0;
let e2eFailed = 0;
let e2eParsed = false;
if (e2eLog && existsSync(e2eLog)) {
    const m = readFileSync(e2eLog, 'utf8').match(/RESULT:\s*(\d+)\s*passed,\s*(\d+)\s*failed/);
    if (m) {
        e2ePassed = Number(m[1]);
        e2eFailed = Number(m[2]);
        e2eParsed = true;
    }
}

// node --test prints a summary block: "# pass 12" / "# fail 0" (or the same with a leading info glyph).
function nodeTestCounts(path) {
    if (!path || !existsSync(path)) return null;
    const text = readFileSync(path, 'utf8');
    const pass = text.match(/^[^\n]*[#\u2139]?\s*pass (\d+)\s*$/m);
    const fail = text.match(/^[^\n]*[#\u2139]?\s*fail (\d+)\s*$/m);
    if (!pass) return null;
    return { passed: Number(pass[1]), failed: fail ? Number(fail[1]) : 0 };
}
const fromNode = nodeTestCounts(nodeTestLog);
const unit = fromNode ? fromNode.passed : (jest?.numPassedTests ?? 0);
const unitFailed = fromNode ? fromNode.failed : (jest?.numFailedTests ?? 0);
// Playwright reports the tests it expected to pass and the ones that did not.
let browserPassed = 0;
let browserFailed = 0;
if (playwright && playwright.stats && typeof playwright.stats.expected === 'number') {
    browserPassed = playwright.stats.expected;
    browserFailed = playwright.stats.unexpected ?? 0;
}

// How much of the app is TypeScript source, counted from the files rather than typed.
let tsFiles = 0;
try {
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = `${dir}/${entry.name}`;
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) tsFiles += 1;
        }
    };
    walk('src');
} catch (e) {
    tsFiles = 0;
}

const e2eAllPassed = e2ePassed + browserPassed;
const e2eAllFailed = e2eFailed + browserFailed;
const total = unit + unitFailed + e2eAllPassed + e2eAllFailed;
const passed = unit + e2eAllPassed;
const failed = unitFailed + e2eAllFailed;
// A triple that cannot all be true is never published: the row reads Pending with this reason instead.
const countsReason = (e2eLog && existsSync(e2eLog) && !e2eParsed)
    ? 'the end-to-end log has no RESULT line, so its counts are unknown'
    : (passed + failed !== total || failed > total - passed
        ? `the counts cannot all be true: ${passed} passed + ${failed} failed out of ${total}`
        : null);
const whatsNew = readJson(whatsNewPath)?.items ?? [];

// The security row is only green when the run actually proved the refusal and the audit row.
const restoreProven = Boolean(drill && drill.ok === true);
let securityProven = false;
if (e2eLog && existsSync(e2eLog)) {
    securityProven = /SECURITY: refusal proven and audit row present/.test(readFileSync(e2eLog, 'utf8'));
}


// The 24-hour error count is runtime data: CI cannot know it, and typing a number would be a lie.
// So the report reads it from the deployment that is serving, and records where and when it read it.
// A failure is null with the reason, never a zero nobody measured.
let errors24h = { count: null, measuredAt: null, source: null, reason: 'no live URL was given to the report' };
if (liveUrl) {
    const source = liveUrl.replace(/\/$/, '') + '/api/ops/status';
    try {
        const res = await fetch(source, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
        const doc = await res.json();
        const n = doc && doc.live ? doc.live.errors24h : null;
        if (typeof n === 'number') {
            errors24h = { count: n, measuredAt: new Date().toISOString(), source: source };
        } else {
            errors24h.reason = 'the ops status answered without an error count';
        }
    } catch (e) {
        errors24h.reason = 'the ops status could not be read: ' + String((e && e.name) || e).slice(0, 40);
    }
}

const status = {
    generated: true,
    generatedAt: new Date().toISOString(),
    commit: process.env.GITHUB_SHA || 'local',
    branch: process.env.GITHUB_REF_NAME || 'local',
    runId: process.env.GITHUB_RUN_ID || null,
    runUrl: process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL || 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null,
    tests: {
        unit,
        integration: 0,
        e2e: e2eAllPassed,
        browser: { passed: browserPassed, failed: browserFailed },
        api: { passed: e2ePassed, failed: e2eFailed },
        total,
        passed,
        failed,
        valid: countsReason === null,
        reason: countsReason,
    },
    typescript: { source: 'src/', files: tsFiles },
    coverage: {
        // how many files the coverage tool actually measured: the page only calls the number
        // real when it knows the size of what was measured, not just the percentage.
        files: coverage ? Object.keys(coverage).filter((k) => k !== 'total').length : 0,
        statements: coverage?.total?.statements?.pct ?? 0,
        branches: coverage?.total?.branches?.pct ?? 0,
        functions: coverage?.total?.functions?.pct ?? 0,
        lines: coverage?.total?.lines?.pct ?? 0,
    },
    load: {
        // A percentile from a sample that is too small is not published: the file carries null and
        // the reason, so the page can say why instead of showing a number nobody measured.
        p95Ms: load?.p95Ms ?? null,
        requests: load?.requests ?? 0,
        errors: load?.errors ?? 0,
        samples: load?.samples ?? null,
        minSamples: load?.minSamples ?? null,
        warmupMs: load?.warmupMs ?? null,
        note: load?.note ?? null,
    },
    security: { proven: securityProven },
    restore: { proven: restoreProven, tables: drill && drill.tables ? Object.keys(drill.tables).length : 0 },
    // Which of the docs this repository carries, decided where the files actually are: the
    // deployed bundle does not always carry markdown, so the page reads this instead of looking.
    docs: ['ARCHITECTURE.md', 'DECISIONS.md', 'API.md', 'RUNBOOK.md'].filter((f) => existsSync(`docs/${f}`)),
    staging: staging || null,
    errors24h: errors24h,
    whatsNew,
};

// A plain JSON file: the API serves it and the status page reads it. Never typed by hand.
writeFileSync(out, JSON.stringify(status, null, 2) + '\n');
console.log(`status written to ${out}: ${total} tests, coverage lines ${status.coverage.lines}%`);
