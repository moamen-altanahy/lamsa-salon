'use strict';
Object.defineProperty(exports, "__esModule", { value: true });
exports.PROBES = void 0;
exports.page = page;
// The guided demo, served by the app at /demo. Every button sends a real request to the live API and
// prints the real answer. The probes are the cases a company tests before trusting an app: a
// permission refusal, invalid input, the boundary values, a duplicate, an empty result, a write that
// is rolled back, and the health check. Nothing here creates, changes or deletes a real record.
// Each probe is browser code, so it lives here as a string and runs in the page.
const PROBES = [
    {
        id: 'permission',
        title: '1. A permission refusal',
        note: 'The day agenda needs the staff key. Called without it, the API refuses with 403.',
        run: `show('permission', await call('/api/agenda'))`
    },
    {
        id: 'validation',
        title: '2. Invalid input',
        note: 'A booking for a service that does not exist. The API refuses it with 400 and says what is wrong.',
        run: `show('validation', await call('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: 999999, date: '2026-12-20', slot: '10:00', phone: '0100000000' }) }))`
    },
    {
        id: 'boundary',
        title: '3. The boundary values and the company limits',
        note: 'A phone that is not a phone, a slot outside the working hours, and the limits the app enforces printed from the database.',
        run: `{
      const limits = await (await fetch('/api/limits')).json();
      const badPhone = await call('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: 1, date: '2026-12-20', slot: '10:00', phone: '1' }) });
      const badSlot = await call('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: 1, date: '2026-12-20', slot: '23:59', phone: '01000000000' }) });
      show('boundary', 'the limits the app enforces:\\n' + JSON.stringify(limits, null, 2) + '\\n\\nbad phone -> ' + badPhone + '\\n\\nout-of-hours slot -> ' + badSlot);
    }`
    },
    {
        id: 'duplicate',
        title: '4. A duplicate booking',
        note: 'The same slot booked twice. The second is refused because the slot is taken, and the first is untouched.',
        run: `{
      const body = JSON.stringify({ service_id: 1, date: '2026-12-21', slot: '11:00', phone: '01000000001', name: 'demo' });
      const first = await call('/api/bookings', { method: 'POST', body });
      const second = await call('/api/bookings', { method: 'POST', body });
      show('duplicate', 'first:  ' + first + '\\nsecond: ' + second);
    }`
    },
    {
        id: 'empty',
        title: '5. An empty result',
        note: 'A closed day has no free slots: the API answers 200 with an empty list, not an error.',
        run: `show('empty', await call('/api/availability?date=2026-12-25&service_id=1'))`
    },
    {
        id: 'rollback',
        title: '6. A write that is refused leaves nothing behind',
        note: 'Counts the free slots, sends a booking the API must refuse, counts again. The two counts are the same.',
        run: `{
      const before = await (await fetch('/api/availability?date=2026-12-22&service_id=1')).json();
      const refused = await call('/api/bookings', { method: 'POST', body: JSON.stringify({ service_id: 1, date: '2026-12-22', slot: '09:00', phone: 'x' }) });
      const after = await (await fetch('/api/availability?date=2026-12-22&service_id=1')).json();
      show('rollback', 'before: ' + JSON.stringify(before).slice(0, 300) + '\\nrefused: ' + refused.split('\\n')[0] + '\\nafter:  ' + JSON.stringify(after).slice(0, 300) + '\\nunchanged: ' + (JSON.stringify(before) === JSON.stringify(after)));
    }`
    },
    {
        id: 'health',
        title: '7. Monitoring',
        note: 'The health check that reads the database, and the status page with the CI numbers.',
        run: `show('health', await call('/api/health'))`
    }
];
exports.PROBES = PROBES;
function page(opts) {
    const o = opts || {};
    const name = o.name || 'Guided demo';
    const nameAr = o.nameAr || '';
    const repo = o.repo || '';
    const cards = PROBES.map((p) => `<section class="card"><h2>${p.title}</h2>
<p class="note">${p.note}</p><button data-probe="${p.id}">Try it</button> <pre id="out-${p.id}">not run yet</pre></section>`).join('\n');
    const cases = PROBES.map((p) => `      if (which === '${p.id}') { ${p.run} }`).join('\n');
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Guided demo - ${name}</title><style>
body{margin:0;background:#f7fafb;color:#14212b;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:880px;margin:0 auto;padding:28px 18px 60px}h1{font-size:1.45rem;margin:0 0 4px}
.banner{background:#fff4d6;border:1px solid #efd79a;border-radius:12px;padding:12px 14px;margin:14px 0 18px;color:#6b4b00}
.card{background:#fff;border:1px solid #dfe7ea;border-radius:14px;padding:16px 18px;margin:0 0 14px}
.card h2{font-size:1.05rem;margin:0 0 6px}
button{font:inherit;padding:8px 14px;border-radius:9px;border:1px solid #0f766e;background:#0f766e;color:#fff;cursor:pointer}
button.ghost{background:#fff;color:#0f766e}button[disabled]{opacity:.6;cursor:default}
pre{background:#0f172a;color:#d7e3ea;padding:12px;border-radius:10px;overflow:auto;font-size:.84rem}
code{background:#eef3f4;padding:1px 5px;border-radius:5px}.note{color:#5b6b76;font-size:.85rem}a{color:#0f766e}
</style></head><body><main>
<a class="note" href="/">&larr; Back to the app</a>
<h1>Guided demo - ${name}</h1>
<p class="note" dir="rtl" lang="ar">${nameAr}</p>
<div class="banner"><b>This is a guided demo, not the product.</b> Each button sends a real request to the live API and prints the real
answer. Every probe is a request the API is supposed to refuse, or a read of what is already stored, so pressing all of them leaves
no data behind.</div>
${cards}
<p class="note"><a href="/status">Status page</a>${repo ? ` &middot; <a href="${repo}/tree/main/docs" rel="noopener">Documentation</a> &middot; <a href="${repo}/blob/main/docs/CASE-STUDY.md" rel="noopener">Case study</a>` : ''}</p>
<script>
function show(id, text) { document.getElementById('out-' + id).textContent = text; }
async function call(path, options) {
  const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const body = await res.text();
  return res.status + ' ' + res.statusText + (res.headers.get('retry-after') ? ' (Retry-After ' + res.headers.get('retry-after') + ')' : '') + '\\n' + body.slice(0, 700);
}
document.querySelectorAll('button[data-probe]').forEach(function (b) {
  b.addEventListener('click', async function () {
    const which = b.dataset.probe;
    b.disabled = true;
    try {
${cases}
    } catch (e) { show(which, 'request failed: ' + e.message); }
    b.disabled = false;
  });
});
</script>
</main></body></html>`;
}
