// Provisions staging for one app: its own Neon project and its own Vercel project on the staging
// branch, then writes DATABASE_URL into that project only.
//
//   NEON_API_KEY=... VERCEL_TOKEN=... NEON_ORG_ID=... VERCEL_TEAM_ID=... \
//   node scripts/provision-staging.mjs <app-name> <github-repo> [production-url]
//
// Idempotent enough to re-run: an existing Neon project with the same name is reused, and an existing
// Vercel project is patched rather than duplicated. Nothing here touches the production project.

const app = process.argv[2];
const repo = process.argv[3];
const productionUrl = process.argv[4] || '';
if (!app || !repo) {
    console.error('usage: node scripts/provision-staging.mjs <app-name> <github-repo> [production-url]');
    process.exit(2);
}

const NEON = 'https://console.neon.tech/api/v2';
const VERCEL = 'https://api.vercel.com';
const GH = 'https://api.github.com';
const neonKey = process.env.NEON_API_KEY;
const vercelToken = process.env.VERCEL_TOKEN;
const neonOrg = process.env.NEON_ORG_ID;
const team = process.env.VERCEL_TEAM_ID || '';
if (!neonKey || !vercelToken || !neonOrg) {
    console.error('NEON_API_KEY, VERCEL_TOKEN and NEON_ORG_ID are required');
    process.exit(2);
}

const stagingName = app + '-staging';
const log = (msg, extra) => console.log(JSON.stringify({ step: msg, ...(extra || {}) }));

async function json(url, options = {}) {
    const res = await fetch(url, options);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
    if (!res.ok) throw new Error(url + ' -> ' + res.status + ' ' + String(text).slice(0, 300));
    return body;
}

const neonHeaders = { Authorization: 'Bearer ' + neonKey, 'Content-Type': 'application/json' };
const vercelHeaders = { Authorization: 'Bearer ' + vercelToken, 'Content-Type': 'application/json' };
const teamQuery = team ? '?teamId=' + encodeURIComponent(team) : '';

// 1. the staging database
const projects = await json(NEON + '/projects?org_id=' + encodeURIComponent(neonOrg), { headers: neonHeaders });
let neon = (projects.projects || []).find((p) => p.name === stagingName);
if (!neon) {
    const created = await json(NEON + '/projects', {
        method: 'POST',
        headers: neonHeaders,
        body: JSON.stringify({ project: { name: stagingName, org_id: neonOrg, pg_version: 16 } }),
    });
    neon = created.project;
}
log('neon_project', { id: neon.id, name: neon.name });

const branches = await json(NEON + '/projects/' + neon.id + '/branches', { headers: neonHeaders });
const primary = (branches.branches || []).find((b) => b.primary) || (branches.branches || [])[0];
if (!primary) throw new Error('the Neon project has no branch');
const uri = await json(
    NEON + '/projects/' + neon.id + '/connection_uri?branch_id=' + primary.id +
    '&database_name=neondb&role_name=neondb_owner&pooled=true',
    { headers: neonHeaders },
);
const databaseUrl = uri.uri;
log('neon_database', { branch: primary.id, host: (databaseUrl.split('@')[1] || '').split('/')[0] });

// 2. the staging Vercel project, on the staging branch, pointing at the same repository
const ghRepo = await json(GH + '/repos/moamen-altanahy/' + repo, {
    headers: process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {},
});
let project = null;
try {
    project = await json(VERCEL + '/v9/projects/' + stagingName + teamQuery, { headers: vercelHeaders });
} catch (e) {
    project = null;
}
if (!project) {
    project = await json(VERCEL + '/v11/projects' + teamQuery, {
        method: 'POST',
        headers: vercelHeaders,
        body: JSON.stringify({
            name: stagingName,
            gitRepository: { type: 'github', repo, repoId: ghRepo.id, org: 'moamen-altanahy' },
        }),
    });
    log('vercel_project_created', { id: project.id, name: project.name });
} else {
    log('vercel_project_exists', { id: project.id, name: project.name });
}

await json(VERCEL + '/v9/projects/' + project.id + teamQuery, {
    method: 'PATCH',
    headers: vercelHeaders,
    body: JSON.stringify({ productionBranch: 'staging' }),
});
log('production_branch', { branch: 'staging' });

// 3. the staging database string, on the staging project only
const envs = await json(VERCEL + '/v9/projects/' + project.id + '/env' + teamQuery, { headers: vercelHeaders });
const existing = (envs.envs || []).find((e) => e.key === 'DATABASE_URL');
if (existing) {
    await json(VERCEL + '/v9/projects/' + project.id + '/env/' + existing.id + teamQuery, {
        method: 'PATCH',
        headers: vercelHeaders,
        body: JSON.stringify({ value: databaseUrl, target: ['production', 'preview'] }),
    });
    log('database_url_updated', { env: existing.id });
} else {
    const created = await json(VERCEL + '/v10/projects/' + project.id + '/env' + teamQuery, {
        method: 'POST',
        headers: vercelHeaders,
        body: JSON.stringify({ key: 'DATABASE_URL', value: databaseUrl, type: 'encrypted', target: ['production', 'preview'] }),
    });
    log('database_url_created', { env: created.created && created.created.id });
}

console.log(JSON.stringify({
    staging_project: project.name,
    staging_branch: 'staging',
    staging_url: 'https://' + stagingName + '.vercel.app',
    production_url: productionUrl || null,
    next: 'push a commit to the staging branch, then check /api/health (or /health) answers 200 without a login and the row counts differ from production',
}, null, 2));
