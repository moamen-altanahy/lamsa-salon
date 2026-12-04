const app = document.getElementById('app');
const SVC_EN = {
  haircut: 'Haircut & styling', blowdry: 'Blow dry & styling', 'color-full': 'Full colour',
  highlights: 'Highlights', protein: 'Protein treatment', mask: 'Treatment mask',
  manicure: 'Manicure', pedicure: 'Pedicure', makeup: 'Evening makeup', wax: 'Waxing'
};
const CAT_EN = { 'شعر': 'Hair', 'صبغة': 'Colour', 'علاج': 'Treatments', 'أظافر': 'Nails', 'مكياج': 'Makeup', 'بشرة': 'Skin' };
const svcName = s => SVC_EN[s.slug] || s.name;
const catName = c => CAT_EN[c] || c;

const PHONE_KEY = 'lamsa_phone_v1';

const state = {
  tab: 'services',
  services: [],
  stylists: [],
  hours: null,
  serviceId: null,
  date: null,
  slots: null,
  slotsLoading: false,
  placed: null,
  pendingSlot: null,
  phone: localStorage.getItem(PHONE_KEY) || '',
  myBookings: null,
  agendaDate: null,
  agenda: null,
  stats: null,
  error: '',
  busy: false
};

const STATUS = { booked: 'Booked', done: 'OK', cancelled: 'Cancelled', no_show: 'No-show' };
const API_BASE = location.hostname.endsWith('github.io') ? 'https://lamsa-salon-delta.vercel.app' : '';
const money = n => Number(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' EGP';

async function api(path, options) {
  const res = await fetch(API_BASE + '/api/' + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Connection error');
  return data;
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function nextDays(n) {
  const out = [];
  const base = new Date(cairoToday() + 'T12:00:00Z');
  for (let i = 0; i < n; i++) {
    const d = new Date(base.getTime() + i * 86400000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
function dayName(dateStr) {
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return names[new Date(dateStr + 'T12:00:00Z').getUTCDay()];
}
function prettyDate(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  return dayName(dateStr) + ' ' + d.getUTCDate() + '/' + (d.getUTCDate() ? d.getUTCMonth() + 1 : '');
}
function isFriday(dateStr) { return new Date(dateStr + 'T12:00:00Z').getUTCDay() === 5; }
function nextOpenDay() {
  const base = new Date(cairoToday() + 'T12:00:00Z');
  for (let i = 0; i <= 7; i++) {
    const d = new Date(base.getTime() + i * 86400000).toISOString().slice(0, 10);
    if (!isFriday(d)) return d;
  }
  return cairoToday();
}

function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2000);
}

function setTab(tab) {
  state.tab = tab;
  state.error = '';
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  render();
  if (tab === 'mine') loadMine();
  if (tab === 'today') loadAgenda();
  if (tab === 'reports') loadStats();
  window.scrollTo({ top: 0 });
}

function serviceById(id) { return state.services.find(s => s.id === Number(id)); }

function renderServices() {
  const cats = [...new Set(state.services.map(s => s.category))];
  return `<div class="section-title"><h2>Services</h2><span>${state.services.length} services</span></div>
  ${cats.map(c => `<div class="card"><div class="section-title"><h2>${catName(c)}</h2><span>${state.services.filter(s => s.category === c).length}</span></div>
    ${state.services.filter(s => s.category === c).map(s => `<div class="cart-line">
      <div class="name">${svcName(s)}<br><small class="tag">${s.duration_min} min</small></div>
      <b>${money(s.price)}</b>
      <button class="add" data-book="${s.id}">Book</button>
    </div>`).join('')}
  </div>`).join('')}
  <div class="card"><div class="section-title"><h2>Opening hours</h2><span>Salon</span></div>
    <div class="top-item"><span>Saturday to Thursday</span><b>10:00 am – 8:00 pm</b></div>
    <div class="top-item"><span>Friday</span><b>Closed</b></div>
    <div class="top-item"><span>Free cancellation</span><b>up to two hours before</b></div>
  </div>`;
}

function renderBook() {
  if (state.placed) {
    const b = state.placed;
    return `<div class="section-title"><h2>Booked</h2><span>${b.public_id}</span></div>
    <div class="card">
      <div class="big-id">${b.public_id}</div>
      <div class="ok-box">Booking confirmed. Keep this number, or look it up with your mobile number under My bookings.</div>
      <div class="top-item"><span>Service</span><b>${b.service_name}</b></div>
      <div class="top-item"><span>Today</span><b>${prettyDate(b.booking_date)}</b></div>
      <div class="top-item"><span>Time</span><b>${b.time}</b></div>
      <div class="top-item"><span>Price</span><b>${money(b.price)}</b></div>
      <button class="primary" id="newBooking">Book another appointment</button>
    </div>`;
  }
  const svc = serviceById(state.serviceId);
  const days = nextDays(14);
  const date = state.date || nextOpenDay();
  return `<div class="section-title"><h2>Book an appointment</h2><span>${svc ? svcName(svc) + ' · ' + svc.duration_min + ' min' : 'Choose a service'}</span></div>
  <div class="card">
    <label>Service</label>
    <select id="serviceSel">${state.services.map(s => `<option value="${s.id}" ${s.id === Number(state.serviceId) ? 'selected' : ''}>${svcName(s)} — ${money(s.price)} (${s.duration_min} min)</option>`).join('')}</select>
    <label>Today</label>
    <div class="chips" style="flex-wrap:wrap">${days.map(d => `<button class="chip ${d === date ? 'active' : ''}" data-day="${d}" ${isFriday(d) ? 'disabled style="opacity:.4"' : ''}>${prettyDate(d)}</button>`).join('')}</div>
    ${isFriday(date) ? '<div class="err">The salon is closed on Friday. Pick another day.</div>' : ''}
  </div>
  <div class="card">
    <div class="section-title"><h2>Available times</h2><span>${state.slotsLoading ? 'Loading…' : (state.slots ? state.slots.length + ' times' : '')}</span></div>
    ${state.slotsLoading ? '<div class="empty">Loading times…</div>' : ''}
    ${state.slots && !state.slots.length && !isFriday(date) ? '<div class="empty">No free times on that day. Try another day.</div>' : ''}
    <div class="slot-grid">${(state.slots || []).map(s => `<button class="slot" data-slot="${s.time}">${s.time}<small>${s.stylists.length} available</small></button>`).join('')}</div>
  </div>
  ${state.error ? `<div class="err">${state.error}</div>` : ''}
  ${state.pendingSlot ? `<div class="card">
    <div class="section-title"><h2>Confirm booking</h2><span>${prettyDate(date)} · ${state.pendingSlot}</span></div>
    <label>Name</label><input id="bname" placeholder="Your name">
    <label>Mobile number</label><input id="bphone" inputmode="numeric" value="${state.phone}" placeholder="01xxxxxxxxx">
    ${state.error ? `<div class="err">${state.error}</div>` : ''}
    <button class="primary" id="confirmBook">${state.busy ? 'Booking…' : 'Confirm booking · ' + money(svc ? svc.price : 0)}</button>
    <button class="ghost" id="cancelPending" style="margin-top:8px;width:100%">Back</button>
  </div>` : ''}`;
}

function renderMine() {
  if (state.myBookings === null) return `<div class="section-title"><h2>My bookings</h2></div><div class="empty">Enter your mobile number to see your bookings.</div>`;
  return `<div class="section-title"><h2>My bookings</h2><span>${state.myBookings.length} bookings</span></div>
  ${state.myBookings.length ? state.myBookings.map(b => `<div class="card">
      <div class="khead"><b>${b.public_id}</b><span class="tag">${STATUS[b.status] || b.status}</span></div>
      <div class="top-item"><span>${b.service_name} with ${b.stylist_name}</span><b>${prettyDate(b.booking_date)} · ${b.time}</b></div>
      <div class="top-item"><span>Price</span><b>${money(b.price)}</b></div>
      ${b.cancellable ? `<button class="ghost" data-cancel="${b.public_id}" style="margin-top:10px">Cancel booking</button>` : ''}
    </div>`).join('') : '<div class="empty">No bookings under that number.</div>'}`;
}

function renderToday() {
  const a = state.agenda;
  if (!a) return `<div class="section-title"><h2>Today</h2></div><div class="empty">Loading…</div>`;
  return `<div class="section-title"><h2>Agenda ${prettyDate(a.date)}</h2><span>${a.bookings.filter(b => b.status === 'booked').length} bookings active</span></div>
  <div class="card">
    <label>Today</label>
    <input type="date" id="agendaDate" value="${a.date}">
  </div>
  <div class="kpis">${a.stylists.map(s => `<div class="kpi"><span>${s.name}</span><b>${s.utilization}%</b></div>`).join('')}</div>
  ${a.bookings.length ? a.bookings.map(b => `<div class="card kcard ${b.status === 'booked' ? '' : 'ready'}">
      <div class="khead"><b>${b.time} – ${b.end_time}</b><span class="tag">${STATUS[b.status] || b.status}</span></div>
      <div class="kitems">${b.service_name} · ${b.stylist_name} · ${b.customer_name} · ${b.phone}</div>
      <div class="kitems">${money(b.price)} · ${b.public_id}</div>
      ${b.status === 'booked' ? `<div class="kactions">
        <button class="go" data-mark="${b.public_id}" data-status="done">OK</button>
        <button class="bad" data-mark="${b.public_id}" data-status="no_show">No-show</button>
      </div>` : ''}
    </div>`).join('') : '<div class="empty">No bookings on that day.</div>'}`;
}

function renderReports() {
  const s = state.stats;
  if (!s) return `<div class="section-title"><h2>Reports</h2></div><div class="empty">Loading…</div>`;
  const maxRev = Math.max(1, ...s.week.map(w => Number(w.revenue)));
  return `<div class="section-title"><h2>Today's reports</h2><span>${prettyDate(s.date)}</span></div>
  <div class="kpis">
    <div class="kpi"><span>Active bookings</span><b>${s.today.booked}</b></div>
    <div class="kpi"><span>Expected revenue</span><b>${money(s.today.expected_revenue)}</b></div>
    <div class="kpi"><span>Cancellations</span><b>${s.today.cancelled}</b></div>
    <div class="kpi"><span>No-show</span><b>${s.today.no_show}</b></div>
  </div>
  <div class="card">
    <div class="section-title"><h2>Stylist utilisation</h2><span>${s.utilization}% total</span></div>
    ${s.stylists.map(x => `<div class="top-item"><span>${x.name}</span><b>${x.utilization}%</b></div>`).join('')}
  </div>
  <div class="card">
    <div class="section-title"><h2>Last 7 days</h2><span>Revenue</span></div>
    <div class="bars">${s.week.map(w => `<div class="bar"><i style="height:${Math.round(Number(w.revenue) / maxRev * 90)}px"></i><span>${w.day}</span></div>`).join('') || '<div class="empty">None</div>'}</div>
  </div>
  <div class="card">
    <div class="section-title"><h2>Most booked services</h2><span>30 days</span></div>
    ${s.top.map(t => `<div class="top-item"><span>${t.name}</span><b>${t.bookings} × · ${money(t.revenue)}</b></div>`).join('') || '<div class="empty">None</div>'}
    <button class="ghost" id="statsRefresh" style="margin-top:10px">Refresh</button>
  </div>`;
}

function render() {
  const views = { services: renderServices, book: renderBook, mine: renderMine, today: renderToday, reports: renderReports };
  app.innerHTML = (views[state.tab] || renderServices)();
  bind();
}

function bind() {
  document.querySelectorAll('[data-book]').forEach(b => b.onclick = () => {
    state.serviceId = Number(b.dataset.book);
    state.placed = null;
    setTab('book');
    loadSlots();
  });
  const sel = document.getElementById('serviceSel');
  if (sel) sel.onchange = e => { state.serviceId = Number(e.target.value); state.slots = null; render(); loadSlots(); };
  document.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
    state.date = b.dataset.day; state.slots = null; render(); loadSlots();
  });
  document.querySelectorAll('[data-slot]').forEach(b => b.onclick = () => { state.pendingSlot = b.dataset.slot; state.error = ''; render(); });
  const cb = document.getElementById('confirmBook');
  if (cb) cb.onclick = confirmBooking;
  const cp = document.getElementById('cancelPending');
  if (cp) cp.onclick = () => { state.pendingSlot = null; state.error = ''; render(); };
  const nb = document.getElementById('newBooking');
  if (nb) nb.onclick = () => { state.placed = null; state.slots = null; render(); loadSlots(); };
  const ag = document.getElementById('agendaDate');
  if (ag) ag.onchange = e => { state.agendaDate = e.target.value; loadAgenda(); };
  document.querySelectorAll('[data-mark]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await api('mark', { method: 'POST', body: JSON.stringify({ public_id: b.dataset.mark, status: b.dataset.status }) }); toast('Booking updated'); await loadAgenda(); }
    catch (e) { toast(e.message); b.disabled = false; }
  });
  document.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await api('cancel', { method: 'POST', body: JSON.stringify({ public_id: b.dataset.cancel, phone: state.phone }) }); toast('Booking cancelled'); await loadMine(); }
    catch (e) { toast(e.message); b.disabled = false; }
  });
  const sr = document.getElementById('statsRefresh');
  if (sr) sr.onclick = loadStats;
}

function askPhone() {
  return `<div class="card">
    <label>Mobile number</label>
    <input id="phoneInput" inputmode="numeric" value="${state.phone}" placeholder="01xxxxxxxxx">
    <button class="primary" id="phoneBtn">Show my bookings</button>
  </div>`;
}

async function loadSlots() {
  if (!state.serviceId) return;
  state.slotsLoading = true; render();
  try {
    const d = await api('availability?date=' + (state.date || nextOpenDay()) + '&service_id=' + state.serviceId);
    state.slots = d.slots; state.date = d.date;
  } catch (e) { state.error = e.message; state.slots = []; }
  state.slotsLoading = false; render();
}

async function bookSlot(time) {
  state.pendingSlot = time;
  render();
}

async function confirmBooking() {
  const time = state.pendingSlot;
  const name = (document.getElementById('bname') || {}).value || '';
  const phone = ((document.getElementById('bphone') || {}).value || '').trim();
  if (name.trim().length < 2) { state.error = 'Enter your name'; render(); return; }
  if (!/^01\d{9}$/.test(phone)) { state.error = 'Enter a valid Egyptian mobile number (11 digits starting 01)'; render(); return; }
  state.busy = true; state.error = ''; render();
  try {
    const { booking } = await api('bookings', {
      method: 'POST',
      body: JSON.stringify({ service_id: state.serviceId, stylist_id: 'any', date: state.date || nextOpenDay(), time, customer_name: name.trim(), phone })
    });
    state.phone = phone; localStorage.setItem(PHONE_KEY, phone);
    state.placed = booking; state.slots = null; state.busy = false; state.pendingSlot = null;
    render();
  } catch (e) {
    state.busy = false; state.error = e.message; render();
    if (/اتحجز/.test(e.message)) { state.pendingSlot = null; loadSlots(); }
  }
}

async function loadMine() {
  if (!state.phone) {
    app.innerHTML = `<div class="section-title"><h2>My bookings</h2></div>` + askPhone();
    const btn = document.getElementById('phoneBtn');
    btn.onclick = () => { state.phone = document.getElementById('phoneInput').value.trim(); localStorage.setItem(PHONE_KEY, state.phone); loadMine(); };
    return;
  }
  try { const { bookings } = await api('bookings?phone=' + encodeURIComponent(state.phone)); state.myBookings = bookings; }
  catch (e) { state.myBookings = []; state.error = e.message; }
  render();
}

async function loadAgenda() {
  const d = state.agendaDate || cairoToday();
  try { state.agenda = await api('agenda?date=' + d); state.agendaDate = d; } catch (e) { state.error = e.message; }
  if (state.tab === 'today') render();
}

async function loadStats() {
  try { state.stats = await api('stats'); } catch (e) { state.error = e.message; }
  if (state.tab === 'reports') render();
}

async function boot() {
  try {
    const d = await api('services');
    state.services = d.services; state.stylists = d.stylists; state.hours = d.hours;
    state.serviceId = state.services[0].id;
    state.date = nextOpenDay();
  } catch (e) {
    app.innerHTML = '<div class="empty">Could not load the services: ' + e.message + '</div>';
    return;
  }
  const t = new URLSearchParams(location.search).get('tab');
  if (t && ['services', 'book', 'mine', 'today', 'reports'].includes(t)) setTab(t); else render();
  if (state.tab === 'book') loadSlots();
}
document.querySelectorAll('#tabbar button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
boot();
