'use strict';
/* Timeline Mileage. Storage, migrations and atomic operations live here; parsing in parser.js,
   the travel-leg model in legs.js, validation in validate.js. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const fd = d => d ? new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
const t12 = s => { if (!s) return ''; const [h, m] = String(s).split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? 'a' : 'p'); };
const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const rnd = (n, k) => Math.round(n * 10 ** k) / 10 ** k;
const usd = n => n == null ? '—' : '$' + (+n).toFixed(2);
const V = TMValid, { planLegs, planMerge, adoptAlt, keepExisting, ROLE } = TMLegs;
const CFG = Object.assign({ idleMs: 60000, totalMs: 900000 }, self.TM_CONFIG || {});
const LIVE = ['imports', 'dests', 'exc', 'trips', 'reports'];
// The version number lives in version.js. Version 17 and earlier look for the next line to learn that an update is ready.
// APP_VERSION = '18'
const DB_NAME = 'timeline-mileage-db', DB_VERSION = 4; // v3 was the previously deployed build (trips without leg keys)

const COLS = [['dest', 'Destination', 1], ['date', 'Visit date', 1], ['miles', 'Distance (reported miles)', 1], ['dir', 'Travel direction'], ['arrive', 'Arrival time'], ['depart', 'Departure time'], ['purpose', 'Business purpose'], ['rate', 'Rate per mile'], ['amt', 'Estimated reimbursement'], ['map', 'Google Maps link'], ['actual', 'Actual miles'], ['src', 'Mileage source'], ['short', 'Shortest recorded miles'], ['detour', 'Detour miles'], ['dwhy', 'Detour reason'], ['comment', 'Comments'], ['pass', 'Trip confirmation'], ['conf', 'Match confidence'], ['vehicle', 'Vehicle']];
const TPL = { 'Standard Reimbursement': ['dest', 'date', 'dir', 'purpose', 'miles', 'rate', 'amt', 'comment'], 'Detailed Reimbursement': ['dest', 'date', 'dir', 'vehicle', 'arrive', 'depart', 'purpose', 'miles', 'rate', 'amt', 'map', 'actual', 'src', 'short', 'detour', 'dwhy', 'comment'], 'Audit Report': COLS.map(c => c[0]), 'Personal Review': ['dest', 'date', 'dir', 'vehicle', 'miles', 'actual', 'src', 'short', 'detour', 'dwhy', 'conf', 'comment'] };
const DW = ['Construction', 'Road closure', 'Traffic restrictions', 'Weather', 'Employer-directed route', 'Other business reason', 'Other'];
const STL = { suggested: 'Suggested', review: 'Requires review', confirmed: 'Approved', excluded: 'Excluded', reported: 'Reported' };
/* Optional rule: something to confirm on each trip before it can be approved. New installs start with it off.
   Data from version 16 or earlier always had a passenger rule, so it stays on for those (see keepOldRule). */
const CONFIRM_TEXT = 'An eligible customer was a passenger';
const DEF = () => ({
  id: 'settings', schema: V.SCHEMA, needsRebuild: false, home: null, homeOk: false, basis: 'actual', rateType: 'IRS', dec: 1, detourPct: 15, anomalyPct: 20,
  clusterM: 100, matchM: 100, legGapMin: 90, remind: { report: 'monthly', imp: 'monthly', backup: 14, snooze: {} }, tightenAsked: false, vehicles: [{ id: 'v1', name: 'My vehicle' }], defaultVehicle: 'v1', email: '', cc: '', lastBackup: null, templates: {}, confirmOn: false, confirmText: CONFIRM_TEXT,
  rates: [['2024-01-01', .67, 'IRS Notice 2024-08'], ['2025-01-01', .70, 'IRS IR-2024-312'], ['2026-01-01', .725, 'IRS Notice 2026-10'], ['2026-07-01', .76, 'IRS IR-2026-29, mid-year increase']].map(r => ({ from: r[0], rate: r[1], type: 'IRS', note: r[2] }))
});

/* ---------- database: versioned migrations (P0-3) and transactional writes (P2-4) ---------- */
function ensureStores(db) { for (const n of V.STORES) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); }
/* Runs inside the versionchange transaction. Any failure aborts that transaction, which rolls the whole upgrade back. */
function migrate(db, tx, old) {
  const g = fn => ev => { try { fn(ev); } catch (e) { DB.upgradeError = e; try { tx.abort(); } catch (_) { /* already aborting */ } } };
  ensureStores(db); // creates only what is missing; nothing is ever deleted
  if (old === 0) return; // fresh install
  if (old < 2) { // test build (v1): its records use an incompatible shape, so archive them instead of deleting
    const lg = tx.objectStore('legacy');
    for (const n of ['imports', 'dests', 'trips', 'reports']) {
      const st = tx.objectStore(n);
      st.getAll().onsuccess = g(e => { lg.put({ id: 'v1:' + n, archivedAt: new Date().toISOString(), rows: e.target.result }); st.clear(); });
    }
  }
  if (old < 4) { // v2/v3 -> v4 (data schema 3; the test build's trips were just put aside): trip keys and evidence fields, new settings; legs are recalculated on first load
    const tr = tx.objectStore('trips'), mt = tx.objectStore('meta');
    if (old >= 2) tr.getAll().onsuccess = g(e => { for (const t of e.target.result) { const u = V.upgradeTrip(t); if (u !== t) tr.put(u); } });
    mt.getAll().onsuccess = g(e => { const m = e.target.result[0]; if (m) mt.put(V.upgradeMeta(m, Object.assign(DEF(), { confirmOn: true }))); }); // these versions always asked about each trip
  }
}
const DB = {
  upgradeError: null,
  open() {
    return new Promise((ok, no) => {
      const q = indexedDB.open(DB_NAME, DB_VERSION);
      q.onupgradeneeded = ev => {
        try { migrate(q.result, q.transaction, ev.oldVersion); } catch (e) { this.upgradeError = e; try { q.transaction.abort(); } catch (_) { /* already aborting */ } }
      };
      q.onsuccess = () => { this.db = q.result; this.db.onversionchange = () => this.db.close(); ok(); };
      q.onerror = () => no(this.upgradeError ? new Error('The data upgrade failed and was rolled back, so your existing data is unchanged. (' + this.upgradeError.message + ')') : (q.error || new Error('Could not open the database.')));
      q.onblocked = () => { const m = $('#main'); if (m) m.innerHTML = '<div class="card bad"><b>Waiting for another copy of this app to close.</b><p>An older copy of Timeline Mileage is still open in another tab, window or the installed app. Close all of them (swipe the installed app away). This page will continue by itself, or tap Reload.</p><button class=pri data-act=reload>Reload</button></div>'; }; // not an error: the upgrade resumes when the other copy closes
    });
  },
  all(n) { return new Promise((ok, no) => { const r = this.db.transaction(n, 'readonly').objectStore(n).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  /* Applies every op in ONE transaction. Resolves only after commit; rejects if the transaction aborts for any reason. */
  batch(ops) {
    return new Promise((ok, no) => {
      let tx;
      try { tx = this.db.transaction([...new Set(ops.map(o => o.s))], 'readwrite'); } catch (e) { return no(e); }
      tx.oncomplete = () => ok();
      tx.onabort = () => no(tx.error || new Error('The save was aborted.'));
      try {
        for (const o of ops) { const st = tx.objectStore(o.s); if (o.put) st.put(o.put); else if (o.del != null) st.delete(o.del); else st.clear(); }
      } catch (e) { try { tx.abort(); } catch (_) { /* already aborting */ } no(e); }
    });
  },
  /* Report finalization (P0-4, P2-2): the report and every trip status change commit together or not at all. Eligibility
     is re-verified against the stored records inside the transaction. */
  finalize(report, audits) {
    return new Promise((ok, no) => {
      let tx, err = null; const upd = [];
      try { tx = this.db.transaction(['reports', 'trips', 'audit'], 'readwrite'); } catch (e) { return no(e); }
      tx.oncomplete = () => ok(upd);
      tx.onabort = () => no(err || tx.error || new Error('The save was aborted.'));
      const fail = m => { err = new Error(m); try { tx.abort(); } catch (_) { /* already aborting */ } };
      const rp = tx.objectStore('reports'), tr = tx.objectStore('trips'), au = tx.objectStore('audit');
      rp.getAll().onsuccess = e1 => {
        try {
          const done = new Map(); for (const r of e1.target.result) for (const w of r.rows) done.set(w.tripId, r.name);
          tr.getAll().onsuccess = e2 => {
            try {
              const fresh = new Map(e2.target.result.map(t => [t.id, t]));
              for (const row of report.rows) {
                const t = fresh.get(row.tripId);
                if (!t) return fail('A trip in this report no longer exists.');
                if (done.has(t.id) || t.status === 'reported' || t.reportId) return fail('The trip on ' + t.date + ' is already in report "' + (done.get(t.id) || t.reportId) + '".');
                if (t.status !== 'confirmed' || !ruleOk(t) || t.conflict) return fail('The trip on ' + t.date + ' is no longer approved and ready to report.');
                upd.push(Object.assign({}, t, { status: 'reported', reportId: report.id }));
              }
              rp.add(report); upd.forEach(t => tr.put(t)); audits.forEach(a => au.put(a));
            } catch (e) { fail(e.message); }
          };
        } catch (e) { fail(e.message); }
      };
    });
  },
  /* Restore (P1-4): clears and refills every store in a single transaction. */
  replaceAll(data) {
    return new Promise((ok, no) => {
      let tx;
      try { tx = this.db.transaction(V.STORES, 'readwrite'); } catch (e) { return no(e); }
      tx.oncomplete = () => ok();
      tx.onabort = () => no(tx.error || new Error('The restore was aborted. Your existing data was not changed.'));
      try { for (const n of V.STORES) { const st = tx.objectStore(n); st.clear(); for (const r of data[n] || []) st.put(r); } } catch (e) { try { tx.abort(); } catch (_) { /* already aborting */ } no(e); }
    });
  }
};

/* ---------- state: memory is updated only after the database commit (P2-4) ---------- */
const ST = { imports: [], dests: [], exc: [], trips: [], reports: [], meta: null };
const UI = { view: 'home', filter: 'todo', q: '', lim: 40, from: '', to: '', fmt: 'xlsx', cols: null, tpl: 'Standard Reimbursement', cl: 25, status: null, cancel: null };
const aud = (action, ref, desc, before, after) => ({ s: 'audit', put: { id: uid('a'), ts: new Date().toISOString(), action, ref, desc: desc || '', before: before === undefined ? null : before, after: after === undefined ? null : after } });
function applyOps(ops) {
  for (const o of ops) {
    if (o.s === 'meta') { if (o.put) Object.assign(ST.meta, o.put); continue; }
    const a = ST[o.s]; if (!a) continue;
    if (o.put) { const i = a.findIndex(r => r.id === o.put.id); if (i >= 0) Object.assign(a[i], o.put); else a.push(o.put); }
    else if (o.del != null) { const i = a.findIndex(r => r.id === o.del); if (i >= 0) a.splice(i, 1); }
    else a.length = 0;
  }
}
async function save(ops) { UI.wrote = true; await DB.batch(ops); applyOps(ops); }
async function editMany(o, store, patch, desc) {
  const before = {}, after = {}; let diff = false;
  for (const k of Object.keys(patch)) { before[k] = o[k]; after[k] = patch[k]; if (JSON.stringify(o[k]) !== JSON.stringify(patch[k])) diff = true; }
  if (!diff) return;
  await save([{ s: store, put: Object.assign({}, o, patch) }, aud('edit', o.id, desc, before, after)]);
}
const edit = (o, store, f, v, desc) => editMany(o, store, { [f]: v }, desc || f);
const setRem = async patch => { await save([{ s: 'meta', put: Object.assign({}, ST.meta, { remind: Object.assign({}, RMD(), patch) }) }]); render(); };
const setMeta = (patch, desc) => editMany(ST.meta, 'meta', patch, desc || Object.keys(patch).join(', '));
function viewAfter(ops) {
  const v = { exc: ST.exc.slice(), dests: ST.dests.slice(), trips: ST.trips.slice(), meta: Object.assign({}, ST.meta) };
  for (const o of ops) {
    if (o.s === 'meta' && o.put) { v.meta = Object.assign({}, v.meta, o.put); continue; }
    const a = v[o.s]; if (!a || !o.put) continue;
    const i = a.findIndex(r => r.id === o.put.id);
    if (i >= 0) a[i] = Object.assign({}, a[i], o.put); else a.push(o.put);
  }
  return v;
}
function recalcOps(view, opts) {
  const plan = planLegs(view, { uid, adopted: opts && opts.adopted });
  if (plan.error) return { ops: [], error: plan.error };
  const ops = plan.puts.map(t => ({ s: 'trips', put: t }));
  for (const a of plan.audits) ops.push(aud(a.action, a.ref, a.desc, a.before, a.after));
  return { ops, stats: plan.stats };
}
/* commits the primary operations together with the leg recalculation they imply, as one transaction */
async function saveWithRecalc(ops, opts) {
  const r = recalcOps(viewAfter(ops), opts);
  await save(r.error ? ops : ops.concat(r.ops));
  return r;
}
const ruleOn = () => ST.meta.confirmOn !== false, ruleText = () => (ST.meta.confirmText || CONFIRM_TEXT), ruleOk = t => !ruleOn() || t.pass;
const keepOldRule = async (hadRule, hasData) => { if (hadRule === undefined && hasData) await save([{ s: 'meta', put: Object.assign({}, ST.meta, { confirmOn: true }) }]); };
const VN = id => (ST.meta.vehicles.find(v => v.id === (id || ST.meta.defaultVehicle)) || { name: '(removed vehicle)' }).name;
async function ensureVehicles() {
  const M = ST.meta;
  if (Array.isArray(M.vehicles) && M.vehicles.length && M.vehicles.some(v => v.id === M.defaultVehicle)) return;
  const vs = Array.isArray(M.vehicles) && M.vehicles.length ? M.vehicles : DEF().vehicles;
  await save([{ s: 'meta', put: Object.assign({}, M, { vehicles: vs, defaultVehicle: vs[0].id }) }]);
}
async function load() {
  await DB.open();
  for (const n of LIVE) ST[n] = await DB.all(n);
  const m = await DB.all('meta');
  ST.meta = Object.assign(DEF(), m[0] || {});
  if (!m[0]) await DB.batch([{ s: 'meta', put: ST.meta }]);
  await ensureVehicles();
  await keepOldRule(m[0] ? m[0].confirmOn : false, ST.trips.length || ST.dests.length || ST.reports.length);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  if (ST.meta.needsRebuild) {
    const r = await saveWithRecalc([{ s: 'meta', put: Object.assign({}, ST.meta, { needsRebuild: false }) }, aud('migrate', 'settings', 'Upgraded data to schema ' + V.SCHEMA)]);
    if (r.stats) {
      const s = r.stats;
      UI.status = { text: 'Your data was upgraded. Travel legs were recalculated: ' + s.updated + ' refreshed, ' + s.orphaned + ' no longer valid, ' + s.conflicts + ' approved legs now differ from Timeline data. Review them under Trips.', bad: s.orphaned + s.conflicts > 0 };
    }
  }
}

/* ---------- formatting that depends on settings ---------- */
const dp = () => (ST.meta && Number.isInteger(ST.meta.dec) ? ST.meta.dec : 1);
const mi = n => n == null || isNaN(n) ? '—' : (+n).toFixed(dp());
const D = id => ST.dests.find(d => d.id === id) || { name: '', placeIds: [], lat: 0, lng: 0, status: '' };
const T = id => ST.trips.find(t => t.id === id);
const X = id => ST.exc.find(x => x.id === id);
const oConf = t => { const x = X(t.x); return !!(x && x.conflict && x.conflict.open); };
const rateFor = (d, ty) => { ty = ty || ST.meta.rateType; const r = ST.meta.rates.filter(x => x.type === ty && x.from <= d).sort((a, b) => a.from < b.from ? -1 : 1); return r.length ? r[r.length - 1].rate : null; };
const mapUrl = (la, ln, p) => 'https://www.google.com/maps/search/?api=1&query=' + la + ',' + ln + (p && /^ChIJ/.test(p) && !/^ChIJAAAAAAAAAAAR/.test(p) ? '&query_place_id=' + encodeURIComponent(p) : '');
const srcLbl = t => t.manual ? 'Manually added' : t.est ? 'Calculated estimate' : t.manualMi != null ? 'Manually verified' : t.actualMi != null ? 'Timeline recorded' : 'Missing';


/* ---------- manual drives, calendar, vehicles ---------- */
const tviewBar = () => `<div class=row><button data-act=tview data-id=list class="${UI.tview === 'cal' ? '' : 'on'}">List</button><button data-act=tview data-id=cal class="${UI.tview === 'cal' ? 'on' : ''}">Calendar</button><button data-act=adrv>+ Add missing drive</button></div>${UI.newDest && UI.newDest.fromDrive ? newDestForm() : ''}${UI.adding ? addForm() : ''}`;
function addForm() {
  const d = UI.adding, M = ST.meta, ap = ST.dests.filter(x => x.status === 'approved').sort((x, y) => x.name < y.name ? -1 : 1);
  if (!ap.length) return '<div class=card><b>No destinations yet.</b><small>Add one first, then enter the drive.</small><div class=row><button class=pri data-act=adrvnew>+ New destination</button><button data-act=adrvcancel>Cancel</button></div></div>';
  const opt = (list, sel) => list.map(([k, l]) => `<option value="${esc(k)}" ${sel === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
  return `<div class=card id=addform><h2>Add a drive that Timeline missed</h2><small>Use this only for real drives the Timeline did not record. It is labeled "Manual" on every report, and you still approve it like any other leg.</small>
 <label>Date<input type=date id=md_date value="${esc(d.date || today())}" max="${today()}"></label>
 <label>Destination<select id=md_dest data-f=mddest>${opt(ap.map(x => [x.id, x.name]).concat([['__new', '+ Add a new destination…']]), d.dest)}</select></label><div class=row><button type=button data-act=adrvnew>+ New destination (enter a name and location)</button></div>
 <label>Direction<select id=md_dir>${opt([['out', 'Outbound: Home to destination'], ['ret', 'Return: destination to Home'], ['chain', 'Between destinations']], d.dir || 'out')}</select></label>
 <label>Starting destination (between-destination drives only)<select id=md_from>${opt(ap.map(x => [x.id, x.name]), d.from)}</select></label>
 <div class=row><label>Miles driven<input type=number step=.01 min=0 id=md_mi value="${esc(d.mi || '')}" placeholder="e.g. 12.4"></label><label>Left at (optional)<input type=time id=md_t0 value="${esc(d.t0 || '')}"></label><label>Arrived (optional)<input type=time id=md_t1 value="${esc(d.t1 || '')}"></label></div>
 <label>Vehicle<select id=md_veh>${opt(M.vehicles.map(v => [v.id, v.name]), d.veh || M.defaultVehicle)}</select></label>
 <input id=md_purpose placeholder="Business purpose" value="${esc(d.purpose || '')}">
 <input id=md_why placeholder="Why is this missing from Timeline? (required)" value="${esc(d.why || '')}">
 ${ruleOn() ? `<label class=chk><input type=checkbox id=md_pass ${d.pass ? 'checked' : ''}> ${esc(ruleText())}</label>` : ''}
 <small>Get the miles from Google Maps (use the route you drove) or your odometer. Do not guess.</small>
 <div class=row><button class=pri data-act=adrvsave>Add drive</button><button data-act=adrvcancel>Cancel</button></div></div>`;
}
async function addDrive() {
  const g = id => $('#' + id), M = ST.meta, date = g('md_date').value, dest = g('md_dest').value, dir = g('md_dir').value, from = g('md_from').value;
  const miles = g('md_mi').value.trim() === '' ? NaN : Number(g('md_mi').value), why = g('md_why').value.trim(), t0 = g('md_t0').value, t1 = g('md_t1').value;
  UI.adding = { date, dest, dir, from, mi: g('md_mi').value, t0, t1, veh: g('md_veh').value, purpose: g('md_purpose').value, why, pass: !!(g('md_pass') && g('md_pass').checked) };
  const bad = m => { msg(m, 1); };
  if (!V.validDate(date)) return bad('Enter a valid date.');
  if (date > today()) return bad('The date cannot be in the future.');
  const d = D(dest); if (!d || d.status !== 'approved') return bad('Choose an approved destination.');
  if (!Number.isFinite(miles) || miles <= 0 || miles > 1000) return bad('Miles must be a number greater than 0 and no more than 1,000.');
  if (dir === 'chain' && (from === dest || !D(from) || D(from).status !== 'approved')) return bad('For a between-destination drive, choose a different starting destination.');
  if (why.length < 3) return bad('Explain why this drive is missing from Timeline.');
  if (t0 && t1 && t1 < t0) return bad('The arrival time is before the departure time.');
  const dup = ST.trips.find(x => x.date === date && x.dest === dest && x.dir === dir && x.status !== 'excluded');
  if (dup && !confirm('A ' + ROLE[dir].toLowerCase() + ' leg to ' + d.name + ' already exists on ' + fd(date) + (dup.manual ? ' (added manually)' : ' (from Timeline)') + '. Add this drive anyway? Check that you are not entering the same drive twice.')) return;
  const id = uid('m'), t = {
    id, key: 'manual|' + dest + '|' + dir + '|' + id, x: 'manual', manual: true, dest, dir, role: dir, date, arrive: t1 || '', depart: t1 || '', t0: Date.parse(date + 'T' + (t0 || '12:00') + ':00'), imp: null,
    from: dir === 'out' ? 'home' : dir === 'chain' ? from : dest, to: dir === 'ret' ? 'home' : dest, fromDest: dir === 'chain' ? from : null,
    actualMi: null, manualMi: rnd(miles, 2), est: false, adjMi: null, tentative: false, occurred: true, conf: 'medium', status: 'review', pass: !!(g('md_pass') && g('md_pass').checked),
    chainOk: dir === 'chain', purpose: g('md_purpose').value.trim() || d.purpose || '', comment: '', dwhy: '', conflict: null, evidence: null, flags: ['Manually added, not from Timeline'],
    why: 'Entered by you: ' + why, vehicle: g('md_veh').value || null
  };
  await save([{ s: 'trips', put: t }, aud('manual-add', id, d.name + ' ' + dir + ' ' + date + ' ' + miles + ' mi: ' + why, null, { miles, vehicle: t.vehicle })]);
  UI.adding = null; UI.filter = 'todo'; if (UI.tview === 'cal') { UI.day = date; UI.cal = date.slice(0, 7); }
  msg('Drive added for review. Approve it below once you have checked it.');
}
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CALW = { cf: 'has a conflict', rv: 'needs review', ok: 'approved', rp: 'reported' }, CALM = { cf: '!', rv: '…', ok: '✓', rp: '★' };
function vCal() {
  const ym = UI.cal || today().slice(0, 7), [Y, Mo] = ym.split('-').map(Number), S = stats(), first = new Date(Y, Mo - 1, 1), n = new Date(Y, Mo, 0).getDate(), lead = first.getDay();
  const by = {}; for (const t of ST.trips) if (t.status !== 'excluded') (by[t.date] = by[t.date] || []).push(t);
  const covered = d => ST.imports.some(i => i.status === 'complete' && i.range && d >= i.range[0] && d <= i.range[1]);
  let cells = '', mm = 0, legs = 0, est = 0;
  for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let day = 1; day <= n; day++) {
    const ds = ym + '-' + String(day).padStart(2, '0'), L = by[ds] || [], m = L.reduce((a, t) => a + (calc(t, S).miles || 0), 0);
    const cls = L.some(t => t.conflict || oConf(t)) ? 'cf' : L.some(t => ['suggested', 'review'].includes(t.status)) ? 'rv' : L.some(t => t.status === 'confirmed') ? 'ok' : L.length ? 'rp' : '';
    if (L.length) { legs += L.length; for (const t of L) if (['confirmed', 'reported'].includes(t.status)) { const c = calc(t, S); mm += c.miles || 0; est += c.amt || 0; } }
    const nd = !L.length && ds <= today() && !covered(ds);
    cells += `<button class="cd ${cls} ${nd ? 'nd' : ''} ${UI.day === ds ? 'sel' : ''}" data-act=cday data-id="${ds}" ${UI.day === ds ? 'aria-pressed=true' : ''}><b>${day}</b><span class=sr> ${MON[Mo - 1]} ${Y}${cls ? ', ' + CALW[cls] : nd ? ', no Timeline data imported' : ', no legs'}. </span>${cls ? `<i aria-hidden=true>${CALM[cls]}</i>` : ''}${L.length ? `<small>${L.length} leg${L.length > 1 ? 's' : ''}</small><small>${mi(m)} mi</small>` : ''}</button>`;
  }
  const dl = UI.day && UI.day.startsWith(ym) ? by[UI.day] || [] : null;
  return `<h1>Trip review</h1>${tviewBar()}<div class=row><button data-act=cmon data-id=-1><span aria-hidden=true>‹</span> Prev</button><h2 style="flex:1;text-align:center">${MON[Mo - 1]} ${Y}</h2><button data-act=cmon data-id=0>Today</button><button data-act=cmon data-id=1>Next <span aria-hidden=true>›</span></button></div>
 <div class=cal role=group aria-label="${MON[Mo - 1]} ${Y}"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>${cells}</div>
 <small><span class="lg rv" aria-hidden=true>${CALM.rv}</span> needs review <span class="lg ok" aria-hidden=true>${CALM.ok}</span> approved <span class="lg rp" aria-hidden=true>${CALM.rp}</span> reported <span class="lg cf" aria-hidden=true>${CALM.cf}</span> conflict <span class="lg nd"></span> no Timeline data imported for that day</small>
 <div class=card><div class=nums>${cnt('Legs this month', legs)}${num('Approved miles', mm)}<div><small>Approved estimate</small><b>${usd(rnd(est, 2))}</b></div></div></div>
 ${UI.day && dl ? `<h2>${fd(UI.day)}</h2>${dl.length ? dl.sort((p, q) => p.t0 - q.t0).map(t => legCard(t, S)).join('') : '<p class=dim>No legs on this day. Timeline found no trips to an approved destination.</p>'}<button data-act=adrv data-id="${UI.day}">+ Add missing drive on this day</button>` : '<p class=dim>Tap a day to see its legs.</p>'}`;
}
function vVehicles() {
  const M = ST.meta, used = id => ST.trips.filter(t => (t.vehicle || M.defaultVehicle) === id).length;
  return `<div class=card><h2>Vehicles</h2>${M.vehicles.map(v => `<div class=row><input data-f=vname data-id="${esc(v.id)}" value="${esc(v.name)}" maxlength=60>${M.defaultVehicle === v.id ? '<span class=pill>Default</span>' : `<button data-act=vdef data-id="${esc(v.id)}">Make default</button>`}<button data-act=vdel data-id="${esc(v.id)}" ${M.vehicles.length < 2 || M.defaultVehicle === v.id ? 'disabled' : ''}>Remove</button><small>${used(v.id)} legs</small></div>`).join('')}
 <div class=row><input id=vnew placeholder="New vehicle name (e.g. 2021 Honda CR-V)" maxlength=60><button data-act=vadd>Add vehicle</button></div>
 <small>The default vehicle is used for legs with none chosen. Choose a vehicle on each leg under Trips. A vehicle that has legs can be removed; those legs move to the default vehicle. The vehicle name is printed on reports using a template with the Vehicle column (Detailed, Audit and Personal Review include it).</small></div>`;
}


/* ---------- split a destination: visits that are a different place close by ---------- */
const stopKey = (x, i) => x.id + ':' + i;
function visitsOf(destId) {
  const out = [], d = D(destId);
  for (const x of ST.exc) x.stops.forEach((s, i) => { const m = matchDest(s); if (m && m.id === destId) out.push({ key: stopKey(x, i), x, s, dist: Math.round(hav([d.lat, d.lng], s.pos)) }); });
  return out.sort((p, q) => q.s.t0 - p.s.t0);
}
function splitPanel() {
  const sp = UI.split, d = D(sp.dest), V_ = visitsOf(sp.dest), sel = new Set(sp.sel);
  return `<div class=card id=splitpanel><h2>Split "${esc(d.name)}"</h2><small>Select the visits that were really a different place nearby. They become a new destination with its own name, and the original keeps the rest. Distance is how far each visit was from the original's saved spot; visits that are far from it are the likely ones. Use "Verify on Google Maps" to check.</small>
 <div style="max-height:260px;overflow:auto" tabindex=0 role=region aria-label="Visits">${V_.slice(0, 120).map(v => `<label class=chk><input type=checkbox data-f=splitsel data-id="${esc(v.key)}" ${sel.has(v.key) ? 'checked' : ''}> ${fd(v.s.date)} ${t12(v.s.arrive)}–${t12(v.s.depart)} · ${v.dist} m away · <a href="${esc(mapUrl(v.s.pos[0], v.s.pos[1], v.s.pid))}" target=_blank rel=noopener>map</a></label>`).join('') || '<small>No visits.</small>'}</div>${V_.length > 120 ? '<small>Showing the 120 most recent visits.</small>' : ''}
 <input id=sp_name placeholder="Name for the new destination"><input id=sp_purpose placeholder="Default business purpose (optional)" value="${esc(d.purpose || '')}">
 <small>Legs already created for the selected visits are re-evaluated: unapproved ones are removed, and approved ones are reopened for review. Reported legs never change. New legs for the new destination are created for you to review.</small>
 <div class=row><button class=pri data-act=dsplitgo>Create new destination</button><button data-act=dsplitx>Cancel</button></div></div>`;
}
async function splitGo() {
  const sp = UI.split, d = D(sp.dest), name = ($('#sp_name').value || '').trim();
  const V_ = visitsOf(sp.dest).filter(v => sp.sel.includes(v.key));
  if (!V_.length) return msg('Select at least one visit.', 1);
  if (!name) return msg('Name the new destination.', 1);
  if (ST.dests.some(x => x.status === 'approved' && x.name.toLowerCase() === name.toLowerCase())) return msg('A destination with that name already exists.', 1);
  const all = visitsOf(sp.dest).length;
  if (V_.length === all && !confirm('That is every visit to "' + d.name + '". The original will have no visits left. Continue?')) return;
  const uniq = []; for (const v of V_) if (!uniq.some(p => p[0] === rnd(v.s.pos[0], 6) && p[1] === rnd(v.s.pos[1], 6))) uniq.push([rnd(v.s.pos[0], 6), rnd(v.s.pos[1], 6)]);
  const lat = rnd(uniq.reduce((a, p) => a + p[0], 0) / uniq.length, 6), lng = rnd(uniq.reduce((a, p) => a + p[1], 0) / uniq.length, 6);
  const nd = { id: uid('d'), name, address: '', lat, lng, placeIds: [...new Set(V_.map(v => v.s.pid).filter(Boolean))], pins: uniq.slice(0, 200), status: 'approved', approvedAt: new Date().toISOString(), purpose: ($('#sp_purpose').value || '').trim(), note: 'Split from ' + d.name, fav: false, splitFrom: d.id };
  const selK = new Set(V_.map(v => v.key)), dragged = visitsOf(sp.dest).filter(v => !selK.has(v.key) && TMLegs.matchBest(ST.dests.concat(nd), v.s, ST.meta.matchM) === nd).length;
  if (dragged && !confirm(dragged + ' visit' + (dragged > 1 ? 's' : '') + ' you did not select ' + (dragged > 1 ? 'are' : 'is') + ' within ' + TMLegs.PIN_M + ' m of the selected ones and would move to "' + name + '" too. The app cannot tell them apart by location. Continue anyway?')) return;
  const r = await saveWithRecalc([{ s: 'dests', put: nd }, aud('dest-split', nd.id, name + ' split from ' + d.name + ' (' + V_.length + ' visits)', null, { from: d.id, visits: V_.length })]);
  UI.split = null; msg('Created "' + name + '" from ' + V_.length + ' visits.' + (r.stats ? ' ' + r.stats.created + ' new legs for review; ' + r.stats.orphaned + ' legs on "' + d.name + '" re-evaluated.' : ''));
}


/* ---------- add a destination by hand ---------- */
function newDestForm() {
  const n = UI.newDest;
  return `<div class=card id=newdest><h2>Add a destination</h2><small>Use this for a place Timeline has not found, or to set one up before you visit. The location can come from your current position, coordinates copied from Google Maps, or an address you look up in Google Maps first. Timeline visits within about 25 m of it will be matched to it.</small>
 <input id=nm_name placeholder="Name (for example, a customer or site)" value="${esc(n.name || '')}"><input id=nm_addr placeholder="Address (optional, for your records)" value="${esc(n.address || '')}"><input id=nm_purpose placeholder="Default business purpose (optional)" value="${esc(n.purpose || '')}">
 ${homeFields(null, 'n')}${homeTools('n')}
 <div class=row><button class=pri data-act=dnewsave>Add destination</button><button data-act=dnewx>Cancel</button></div></div>`;
}
async function saveNewDest() {
  const g = id => $('#' + id), name = g('nm_name').value.trim(), la = g('nlat').value.trim(), ln = g('nlng').value.trim();
  const a = la === '' ? NaN : Number(la), b = ln === '' ? NaN : Number(ln);
  UI.newDest = Object.assign({}, UI.newDest, { name, address: g('nm_addr').value.trim(), purpose: g('nm_purpose').value.trim() });
  if (!name || name.length > 80) return msg('Enter a name of 1 to 80 characters.', 1);
  if (ST.dests.some(x => x.status === 'approved' && x.name.toLowerCase() === name.toLowerCase())) return msg('A destination with that name already exists.', 1);
  if (!Number.isFinite(a) || a < -90 || a > 90) return msg('Latitude must be a number between -90 and 90. Use your current location, paste coordinates, or look the address up in Google Maps.', 1);
  if (!Number.isFinite(b) || b < -180 || b > 180) return msg('Longitude must be a number between -180 and 180.', 1);
  const near = ST.dests.find(x => x.status === 'approved' && hav([x.lat, x.lng], [a, b]) < 25);
  if (near && !confirm('"' + near.name + '" is already within 25 m of this spot, and visits there will match whichever is closer. Add this as a separate destination anyway?')) return;
  const d = { id: uid('d'), name, address: UI.newDest.address, lat: a, lng: b, placeIds: [], pins: [[a, b]], status: 'approved', approvedAt: new Date().toISOString(), purpose: UI.newDest.purpose, note: 'Added manually', fav: false, manual: true };
  const fromDrive = UI.newDest.fromDrive;
  const r = await saveWithRecalc([{ s: 'dests', put: d }, aud('dest-add', d.id, name + ' added manually', null, { lat: a, lng: b })]);
  UI.newDest = null; if (UI.adding) UI.adding.dest = d.id;
  msg('Added "' + name + '".' + (r.stats && r.stats.created ? ' ' + r.stats.created + ' Timeline trip legs were found there for review.' : '') + (fromDrive ? ' Continue adding your drive below.' : ''));
}
function captureAdd() {
  const g = id => $('#' + id); if (!UI.adding || !g('md_date')) return;
  UI.adding = { date: g('md_date').value, dest: g('md_dest') ? g('md_dest').value : '', dir: g('md_dir').value, from: g('md_from').value, mi: g('md_mi').value, t0: g('md_t0').value, t1: g('md_t1').value, veh: g('md_veh').value, purpose: g('md_purpose').value, why: g('md_why').value, pass: !!(g('md_pass') && g('md_pass').checked) };
}


/* ---------- dismissed places: "Not a destination" and removed approvals can be brought back ---------- */
const PLACEHOLDER = '(not a destination)';
function dismissedHtml() {
  const ex = ST.dests.filter(d => d.status === 'excluded');
  if (!ex.length) return '';
  const cnt = {}, last = {};
  for (const x of ST.exc) for (const s of x.stops) { const m = matchDest(s); if (m && m.status === 'excluded') { cnt[m.id] = (cnt[m.id] || 0) + 1; if (!last[m.id] || s.date > last[m.id]) last[m.id] = s.date; } }
  return `<details class=card ${UI.dismOpen ? 'open' : ''}><summary><b>Set-aside places (${ex.length})</b></summary><small>Places you set aside without approving, or whose approval you removed. They produce no legs and stay out of the review list, but you keep their names here. Name any of them, and approve or return one to the review list when you need it.</small>
 ${ex.sort((p, q) => (last[q.id] || '') < (last[p.id] || '') ? -1 : 1).map(d => { const named = d.name && d.name !== PLACEHOLDER, n = cnt[d.id] || 0; return `<div class=card data-name="${esc(named ? d.name : 'unnamed place')}"><input data-f=dsname data-id="${esc(d.id)}" value="${esc(named ? d.name : '')}" placeholder="Add a name" maxlength=80>
  <small>${n} visit${n === 1 ? '' : 's'}${last[d.id] ? ', last ' + fd(last[d.id]) : ''}${d.setAsideAt ? '. Set aside ' + fd(d.setAsideAt.slice(0, 10)) : ''}</small>
  <div class=row><a href="${esc(mapUrl(d.lat, d.lng, d.placeIds[0]))}" target=_blank rel=noopener>Verify on Google Maps</a><button class=pri data-act=dreapp data-id="${esc(d.id)}">Approve</button><button data-act=dundo data-id="${esc(d.id)}" title="Removes it from this list; its name is forgotten">Return to review list</button></div></div>`; }).join('')}</details>`;
}

/* ---------- destinations ---------- */
const matchDest = s => TMLegs.matchBest(ST.dests, s, ST.meta.matchM);
function cands() {
  const by = {};
  for (const x of ST.exc) for (const s of x.stops) if (!matchDest(s)) { const k = s.pid || 'c' + s.pos.map(v => v.toFixed(3)); (by[k] = by[k] || []).push(s); }
  const cl = Object.values(by).map(a => ({ pids: a[0].pid ? [a[0].pid] : [], pos: a[0].pos, n: a.length, last: a.map(s => s.date).sort().pop() })).sort((a, b) => b.n - a.n), out = [];
  for (const c of cl) { const m = out.find(o => hav(o.pos, c.pos) <= ST.meta.clusterM && (!c.pids.length || !o.pids.length || c.pids.some(p => o.pids.includes(p)))); if (m) { m.n += c.n; m.pids.push(...c.pids); if (c.last > m.last) m.last = c.last; } else out.push(c); }
  return out.map((c, i) => ({ ...c, i }));
}

/* ---------- mileage engine ---------- */
function stats() {
  const g = {};
  for (const t of ST.trips) { if (!['confirmed', 'reported'].includes(t.status) || t.est || t.manual) continue; const m = t.manualMi ?? t.actualMi; if (!(m > 0)) continue; (g[t.dest + '|' + t.dir] = g[t.dest + '|' + t.dir] || []).push(m); }
  const o = {};
  for (const k in g) { const a = g[k].sort((x, y) => x - y), n = a.length; o[k] = { min: a[0], avg: a.reduce((p, c) => p + c) / n, med: n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2, n }; }
  return o;
}
function calc(t, S) {
  const M = ST.meta, d = D(t.dest), st = S[t.dest + '|' + t.dir], act = t.manualMi ?? t.actualMi;
  const sh = act != null ? (st ? Math.min(st.min, act) : act) : (st ? st.min : null);
  const detour = act != null && sh != null ? act - sh : null;
  const rep = t.adjMi ?? (M.basis === 'shortest' && sh != null ? sh : act);
  const miles = rep == null ? null : rnd(rep, M.dec), rate = rateFor(t.date), f = [];
  if (act == null) f.push('Mileage needed');
  if (t.est) f.push('Estimated mileage, not recorded');
  if (t.tentative && !t.occurred) f.push('Unconfirmed leg, possible alternate driver');
  if (detour != null && sh > 0 && detour / sh * 100 > M.detourPct && !t.dwhy) f.push('Detour +' + Math.round(detour / sh * 100) + '%: add a reason');
  if (act != null && st && st.n > 2 && Math.abs(act - st.avg) / st.avg * 100 > M.anomalyPct) f.push('Differs from average');
  if (t.adjMi != null && act != null && Math.abs(t.adjMi - act) > .005) f.push('Reported miles differ from actual');
  if (rate == null) f.push('No ' + M.rateType + ' rate for this date');
  if (!validCoord(d.lat, d.lng) || !M.home || !validCoord(M.home.lat, M.home.lng)) f.push('Invalid coordinates');
  return { act, sh, detour, avg: st && st.avg, med: st && st.med, n: st ? st.n : 0, miles, rate, amt: miles == null || rate == null ? null : rnd(miles * rate, 2), flags: f };
}
const rinfo = r => !r.submitted ? 'Awaiting submission' : !r.paid ? 'Awaiting payment' : 'Paid';

/* ---------- import (P3-1): cancellable, time-limited, committed in one transaction ---------- */
const busy = {
  show(t) { busy.from = document.activeElement; for (const e of document.querySelectorAll('header,main,nav')) e.inert = true; $('#busy').hidden = false; $('#busyX').focus(); $('#busyT').textContent = t; $('#busyS').textContent = 'Starting…'; $('#busyP').value = 0; },
  text(s) { $('#busyS').textContent = s; },
  set(p) { $('#busyP').value = Math.round(p * 100); $('#busyS').textContent = 'Reading file: ' + Math.round(p * 100) + '%'; },
  hide() { $('#busy').hidden = true; for (const e of document.querySelectorAll('header,main,nav')) e.inert = false; if (busy.from && busy.from.isConnected) busy.from.focus(); }
};
function setStatus(text, bad) { UI.status = text ? { text, bad: !!bad } : null; toast(text || '', bad); render(); }
function toast(t, bad) { if (t) UI.told = true; if (t && Working.on) { if (bad) Working.fail(t); else Working.done(t); return; } const m = $('#toast'); if (!m) return; m.textContent = t; m.className = t ? (bad ? 'bad show' : 'show') : ''; clearTimeout(toast.t); if (t) toast.t = setTimeout(() => { m.className = ''; m.textContent = ''; }, bad ? 20000 : 9000); }
const msg = (t, bad) => {
  UI.told = true;
  const e = $('#sheet') && $('#sheet').open ? $('#sheet .wmsg') : null; // the page behind an open dialog is out of reach
  if (e) { e.textContent = t; e.classList.toggle('bad', !!bad); } else toast(t, bad);
  render(!!bad);
};
function runWorker(file, home) {
  return new Promise(resolve => {
    const w = new Worker('parser.js'); let idle, total, done = false;
    const finish = r => { if (done) return; done = true; clearTimeout(idle); clearTimeout(total); w.terminate(); UI.cancel = null; resolve(r); };
    const arm = () => { clearTimeout(idle); idle = setTimeout(() => finish({ timeout: true, why: 'No progress for ' + Math.round(CFG.idleMs / 1000) + ' seconds.' }), CFG.idleMs); };
    total = setTimeout(() => finish({ timeout: true, why: 'The import ran longer than ' + Math.round(CFG.totalMs / 60000) + ' minutes.' }), CFG.totalMs);
    UI.cancel = () => finish({ cancelled: true });
    w.onmessage = e => {
      arm(); const d = e.data;
      if (d.progress != null) busy.set(d.progress); else if (d.phase) busy.text(d.phase + '…');
      else if (d.done) finish({ ok: d.done }); else if (d.error) finish({ error: d.error });
    };
    w.onerror = e => finish({ error: 'Import failed: ' + (e.message || 'the import worker stopped unexpectedly.') });
    arm(); w.postMessage({ file, home });
  });
}
const protectedIds = () => new Set(ST.trips.filter(t => t.status === 'confirmed' || t.status === 'reported' || t.manualMi != null).map(t => t.x));
async function doImport(file) {
  if (UI.cancel) return;
  const M = ST.meta;
  busy.show('Importing ' + file.name);
  const r = await runWorker(file, M.home && validCoord(M.home.lat, M.home.lng) ? [M.home.lat, M.home.lng] : null);
  busy.hide();
  if (r.cancelled) return setStatus('Import cancelled. Nothing was saved.');
  if (r.timeout) return setStatus('Import timed out. ' + r.why + ' Nothing was saved. Try exporting a shorter date range.', 1);
  if (r.error) return setStatus(r.error + ' Nothing was saved.', 1);
  const o = r.ok, sm = o.summary;
  UI.needHome = !M.home && !o.home; // without a home, drives cannot be split into trips
  if (UI.needHome) return setStatus('This file does not say where your home is, and trips are measured from there. Set your home first, then choose the file again. Nothing was saved yet.', 1);
  const prev = ST.imports.find(i => i.hash === o.hash && i.status === 'complete');
  if (prev && !confirm('This file looks identical to one imported on ' + prev.at.slice(0, 10) + '. Process it again? (Nothing is duplicated.)')) return setStatus('');
  if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); if (e.quota && e.usage / e.quota > .8) toast('Storage is over 80% full. Download a backup.', 1); }
  const imp = { id: uid('i'), name: file.name, at: new Date().toISOString(), hash: o.hash, range: o.range, visits: o.visits, outings: o.exc.length, status: 'complete', summary: sm };
  const metaPatch = !M.home && o.home ? { home: { name: 'Home', lat: o.home[0], lng: o.home[1] }, homeOk: false } : null;
  const prot = protectedIds();
  const mp = planMerge(ST.exc, o.exc, imp.id, id => prot.has(id), { matchM: M.matchM });
  const ops = [{ s: 'imports', put: imp }];
  for (const p of mp.puts) ops.push({ s: 'exc', put: p });
  for (const a of mp.audits) ops.push(aud(a.action, a.ref, a.desc, a.before, a.after));
  if (metaPatch) ops.push({ s: 'meta', put: Object.assign({}, M, metaPatch) });
  const rc = recalcOps(viewAfter(ops), {});
  if (!rc.error) rc.ops.forEach(x => ops.push(x));
  const s = mp.summary, st = rc.stats || { created: 0 };
  Object.assign(imp, { merge: s, legs: st.created, review: ST.trips.filter(t => ['suggested', 'review'].includes(t.status)).length });
  ops.push(aud('import', imp.id, imp.name + ': ' + o.exc.length + ' outings (' + s.added + ' new, ' + s.updated + ' updated, ' + s.conflicts + ' conflicts)', null, { hash: o.hash, range: o.range, summary: sm }));
  try { await save(ops); } catch (e) { return setStatus('The import could not be saved: ' + e.message + ' Nothing was changed.', 1); }
  UI.view = cands().length && !ST.dests.some(d => d.status === 'approved') ? 'dest' : 'home';
  setStatus('Imported ' + o.visits + ' visits from ' + o.range[0] + ' to ' + o.range[1] + ': ' + s.added + ' new outings, ' + s.updated + ' updated with more complete data, ' + (s.ignored + s.identical) + ' already on file, ' +
    s.conflicts + ' conflicts to review. ' + (sm.skippedTotal ? sm.skippedTotal + ' invalid segments were skipped. ' : '') + cands().length + ' places await your decision. Back up after reviewing.');
}

/* ---------- trip review ---------- */
async function approve(t) {
  const M = ST.meta, c = calc(t, stats()), d = D(t.dest);
  if (!M.homeOk) return msg('Confirm your home location on the Home screen first.', 1);
  if (!validCoord(d.lat, d.lng) || !M.home || !validCoord(M.home.lat, M.home.lng)) return msg('Coordinates are invalid. Fix them before approving.', 1);
  if (t.conflict || oConf(t)) return msg('Resolve the data conflict on this leg first.', 1);
  if (t.tentative && !t.occurred) return msg('Confirm that this leg actually happened first.', 1);
  if (t.dir === 'chain' && !t.chainOk) return msg('Confirm that this trip started at the previous destination and should be reimbursed as its own trip.', 1);
  if (c.act == null) return msg('Enter verified mileage first.', 1);
  if (!ruleOk(t) && !confirm('Please confirm for this ' + ROLE[t.dir].toLowerCase() + ' leg: ' + ruleText() + '.')) return;
  if ((t.conf === 'low' || c.flags.length) && !confirm('Review before approving: ' + (c.flags.join('; ') || 'low-confidence match') + '. Approve anyway?')) return;
  await editMany(t, 'trips', { pass: ruleOn() ? true : t.pass, status: 'confirmed' }, 'approved');
}
const FL = {
  todo: t => ['suggested', 'review'].includes(t.status), tentative: t => t.tentative && !t.occurred && ['suggested', 'review'].includes(t.status),
  passenger: t => !ruleOk(t) && ['suggested', 'review'].includes(t.status), conflicts: t => !!t.conflict || oConf(t),
  confirmed: t => t.status === 'confirmed', excluded: t => t.status === 'excluded', reported: t => t.status === 'reported', manual: t => t.manualMi != null, all: () => true
};
const FLAB = { todo: 'To review', tentative: 'Missing leg', passenger: 'Needs confirmation', conflicts: 'Conflicts', manual: 'Manually verified', confirmed: 'Approved', excluded: 'Excluded', reported: 'Reported', all: 'All' };
const num = (l, v) => `<div><small>${l}</small><b>${mi(v)}</b></div>`;
const cnt = (l, v) => `<div><small>${l}</small><b>${v}</b></div>`;
function legCard(t, S) {
  const d = D(t.dest), c = calc(t, S), L = t.status === 'reported', dis = L ? 'disabled' : '', x = X(t.x), ev = t.evidence;
  const b = (s, l, k) => `<button data-act=st data-s=${s} data-id="${esc(t.id)}" ${k ? 'class=' + k : ''}>${l}</button>`;
  const acts = L ? '<small>In a finalized report. Corrections need a new report.</small>' : (['suggested', 'review'].includes(t.status) ? b('confirmed', 'Approve', 'pri') + b('excluded', 'Exclude') : b('review', 'Reopen')) + (t.manual ? `<button data-act=mdel data-id="${esc(t.id)}">Delete</button>` : `<button data-act=dsplitleg data-id="${esc(t.id)}" title="This visit was a different place close by">Different place?</button>`);
  const imp = ST.imports.find(i => i.id === t.imp);
  const nm = id => id === 'home' || !id ? 'Home' : D(id).name, route = nm(t.from || (t.dir === 'out' ? 'home' : t.dir === 'chain' ? t.fromDest : t.dest)) + ' → ' + nm(t.to || (t.dir === 'ret' ? 'home' : t.dest)), from = t.dir === 'chain' ? D(t.fromDest).name : '';
  const banners = [];
  if (x && x.conflict && x.conflict.open) banners.push(`<div class=banner><b>Newer Timeline data differs for this outing.</b> ${esc(x.conflict.desc)}<div class=row><button data-act=ocadopt data-id="${esc(x.id)}">Use newer data</button><button data-act=ockeep data-id="${esc(x.id)}">Keep existing</button></div></div>`);
  if (t.conflict && t.conflict.kind === 'recalc') banners.push(`<div class=banner><b>Recorded mileage differs from Timeline data.</b> You approved ${mi(t.conflict.existing)} mi; the Timeline now gives ${mi(t.conflict.incoming)} mi.${L ? ' This leg is in a finalized report and will not change; use a new report for any correction.' : ''}${L ? '' : `<div class=row><button data-act=cnew data-id="${esc(t.id)}">Use Timeline value and review again</button><button data-act=ckeep data-id="${esc(t.id)}">Keep my approved value</button></div>`}</div>`);
  if (t.conflict && t.conflict.kind === 'orphan') banners.push(`<div class=banner><b>This approved leg does not exist under the current travel-leg rules.</b> It was reopened for review. Exclude it unless you can verify it.<div class=row><button data-act=cexc data-id="${esc(t.id)}">Exclude</button><button data-act=ckeep data-id="${esc(t.id)}">Dismiss</button></div></div>`);
  if (t.manual) banners.push(`<div class=banner><b>Added manually.</b> ${esc(t.why)}</div>`);
  else if (t.tentative) banners.push(`<div class=banner><b>Tentative: possible alternate driver or missing Timeline leg.</b> ${esc(t.why)}${t.occurred ? ' You confirmed this leg occurred.' : ''}</div>`);
  else banners.push(`<small>${esc(t.why)}</small>`);
  if (t.multi) banners.push('<small>This outing visited several approved destinations. Home to the first destination and the last destination to home are counted normally. Drives between destinations are separate legs and are only reimbursable if you confirm them.</small>');
  return `<article class=card data-c="${esc(t.conf)}" data-name="${esc(route + ', ' + fd(t.date))}"><h2 class=lt tabindex=-1>${esc(route)}, ${fd(t.date)}</h2><div class=row><span class=pill>${ROLE[t.dir] || t.dir}</span>${t.arrive ? `<span class=dim>at destination ${esc(t12(t.arrive))}–${esc(t12(t.depart))}</span>` : ''}${t.manual ? '<span class=pill>Manual</span>' : ''}<span class="pill c-${esc(t.conf)}">${esc(t.conf)}</span><span class="pill s-${t.status}">${STL[t.status] || t.status}</span></div>
 <div class=row><a href="${esc(mapUrl(d.lat, d.lng, d.placeIds[0]))}" target=_blank rel=noopener>Verify on Google Maps</a></div>
 ${banners.join('')}
 <div class=nums>${num('Actual', c.act)}${num('Shortest', c.sh)}${num('Average', c.avg)}${num('Median', c.med)}${num('Detour', c.detour)}</div>
 <small>Source: ${srcLbl(t)}. Baseline from ${c.n} confirmed ${c.n === 1 ? 'trip (preliminary)' : 'trips'}.</small>
 ${(t.flags || []).concat(c.flags).map(f => `<span class=flag>${esc(f)}</span>`).join('')}
 ${ev ? `<details><summary>Evidence: ${ev.acts.length} ${ev.acts.length === 1 ? 'drive' : 'drives'} in ${ev.segs.length} ${ev.segs.length === 1 ? 'segment' : 'segments'}</summary>${ev.segs.map(g => `<small>Segment ${esc(g.i + 1)}: ${mi(g.mi)} mi, ${esc(g.n)} ${g.n === 1 ? 'drive' : 'drives'}${g.missing ? ', no drive recorded' : ''}${g.bad ? ', needs checking' : ''}</small>`).join('')}${ev.acts.map(a => `<small>${clock(a.t0)}–${clock(a.t1)} (device time) ${mi(a.m / 1609.344)} mi${a.q ? ' (' + esc(a.q) + ')' : ''}</small>`).join('')}<small>Source import: ${esc(imp ? imp.name : 'unknown')}</small></details>` : ''}
 ${t.tentative && !t.occurred && !L ? `<label class=chk><input type=checkbox data-f=occ data-id="${esc(t.id)}"> I confirm this leg actually happened</label>` : ''}
 ${t.dir === 'chain' && !L ? `<label class=chk><input type=checkbox data-f=chainok data-id="${esc(t.id)}" ${t.chainOk ? 'checked' : ''}> This trip started at ${esc(from)} and should be reimbursed as its own trip</label>` : ''}
 ${ST.meta.vehicles.length > 1 || t.vehicle ? `<label>Vehicle<select data-f=tveh data-id="${esc(t.id)}" ${dis}>${ST.meta.vehicles.map(v => `<option value="${esc(v.id)}" ${(t.vehicle || ST.meta.defaultVehicle) === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>` : ''}
 ${ruleOn() ? `<label class=chk><input type=checkbox data-f=pass data-id="${esc(t.id)}" ${t.pass ? 'checked' : ''} ${dis}> ${esc(ruleText())}</label>` : ''}
 <div class=row><label>Verified miles<input type=number step=.01 min=0 data-f=tmi data-id="${esc(t.id)}" value="${t.manualMi ?? ''}" placeholder="${mi(t.actualMi)}" ${dis}></label><label>Reported miles (adjust)<input type=number step=.1 min=0 data-f=tadj data-id="${esc(t.id)}" value="${t.adjMi ?? ''}" placeholder="${mi(c.act)}" ${dis}></label>${t.dir === 'ret' && !L ? '<button data-act=est data-id="' + esc(t.id) + '">Estimate: use outbound miles</button>' : ''}</div>
 ${c.detour > .05 ? `<label>Detour reason<select data-f=dwhy data-id="${esc(t.id)}" ${dis}><option value="">Select</option>${DW.map(y => `<option ${t.dwhy === y ? 'selected' : ''}>${y}</option>`).join('')}</select></label>` : ''}
 <input data-f=tpurpose data-id="${esc(t.id)}" placeholder="Business purpose" value="${esc(t.purpose)}" ${dis}><input data-f=tcomment data-id="${esc(t.id)}" placeholder="Comments: tolls, parking, food, circumstances" value="${esc(t.comment)}" ${dis}>
 <div class=tot>${c.miles == null ? '—' : c.miles + ' mi × ' + (c.rate == null ? '?' : (c.rate * 100).toFixed(1) + '¢') + ' = ' + usd(c.amt)} <small>estimate</small></div><div class=row>${acts}</div></article>`;
}
/* A month typed in the search, such as December, Dec or December 2026 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthOf(text) {
  const x = /^([a-z]{3,9})\.?(?:[ ,]+(\d{4}))?$/i.exec(text.trim()), i = x ? MONTHS.findIndex(m => m.toLowerCase().startsWith(x[1].toLowerCase())) : -1;
  return i < 0 ? null : { name: MONTHS[i], month: String(i + 1).padStart(2, '0'), year: x[2] || '' };
}
/* The list and the buttons for many trips at once both use this, so they always agree */
const inMonth = (t, m) => t.date.slice(5, 7) === m.month && (!m.year || t.date.startsWith(m.year));
const byText = (t, q) => (D(t.dest).name + t.date).toLowerCase().includes(q);
function shown() { const q = UI.q.trim().toLowerCase(), m = monthOf(q); return ST.trips.filter(t => FL[UI.filter](t) && (!q || byText(t, q) || (m && inMonth(t, m)))); }
/* Says which month was understood. A place can have a month in its name, and it still shows. */
function monthNote(list) {
  const q = UI.q.trim().toLowerCase(), m = monthOf(q); if (!m || !list.some(t => inMonth(t, m))) return '';
  return `<p class=dim>Showing ${m.name}${m.year ? ' ' + m.year : ' of every year'}${list.some(t => !inMonth(t, m)) ? ', and places with “' + esc(UI.q.trim()) + '” in the name' : ''}.</p>`;
}
function vTrips() {
  if (UI.filter === 'passenger' && !ruleOn()) UI.filter = 'todo';
  if (UI.tview === 'cal') return vCal();
  const S = stats(), all = ST.trips.slice().sort((a, b) => b.t0 - a.t0 || (a.dir < b.dir ? -1 : 1)), F = UI.filter, hit = new Set(shown()), list = all.filter(t => hit.has(t));
  const tabs = Object.keys(FL).filter(k => k !== 'passenger' || ruleOn()).map(k => `<button data-act=filt data-id=${k} class="${F === k ? 'on' : ''}">${FLAB[k] || k} ${all.filter(FL[k]).length}</button>`).join('');
  return `<h1>Trip review</h1>${tviewBar()}<div class=tabs role=group aria-label="Show">${tabs}</div><input type=search data-f=q placeholder="Search place, month or date" value="${esc(UI.q)}">
 ${monthNote(list)}${list.length ? `<div class=row><button data-act=bpur>Set purpose on ${list.length} shown</button><button data-act=bexc>Exclude shown</button>${ruleOn() ? '<button data-act=bpass>Confirm shown</button>' : ''}<button data-act=bapp>Approve eligible shown</button></div>` : ''}
 ${list.slice(0, UI.lim).map(t => legCard(t, S)).join('') || (UI.q.trim() && all.length ? `<p class=dim>No legs match here.${F === 'all' ? '' : ' Tap <b>All</b> to look through every leg.'}</p>` : '<p class=dim>Nothing here. Import a Timeline file and approve destinations first.</p>')}${list.length > UI.lim ? `<button data-act=more>Show more (${list.length - UI.lim})</button>` : ''}`;
}
async function bulk(kind) {
  const L = shown().filter(t => t.status !== 'reported'), S = stats();
  if (kind === 'pur') { const p = prompt('Business purpose for ' + L.length + ' shown legs:'); if (!p) return; await save(L.flatMap(t => [{ s: 'trips', put: Object.assign({}, t, { purpose: p }) }, aud('bulk-purpose', t.id, 'purpose', t.purpose, p)])); return msg('Purpose set on ' + L.length + ' legs.'); }
  if (kind === 'pass') {
    const P = L.filter(t => ['suggested', 'review'].includes(t.status) && !t.pass);
    if (!P.length) return msg('Every shown leg that can be changed is already confirmed.', 1);
    if (!confirm('Confirm this for ALL ' + P.length + ' legs listed under the current filter and search: ' + ruleText() + '. Only do this if it is true for every one. You can still untick any leg afterwards, and each leg still needs its own Approve.')) return;
    await save(P.flatMap(t => [{ s: 'trips', put: Object.assign({}, t, { pass: true }) }, aud('bulk-passenger', t.id, 'trip confirmation in bulk', false, true)]));
    return msg('Confirmed ' + P.length + ' legs. Review and approve them next.');
  }
  if (kind === 'exc') { if (!confirm('Exclude ' + L.length + ' shown legs from reimbursement?')) return; await save(L.flatMap(t => [{ s: 'trips', put: Object.assign({}, t, { status: 'excluded' }) }, aud('bulk-exclude', t.id, 'excluded', t.status, 'excluded')])); return msg(L.length + ' legs excluded.'); }
  const E = L.filter(t => ['suggested', 'review'].includes(t.status) && t.conf === 'high' && ruleOk(t) && !t.tentative && !t.conflict && !oConf(t) && t.dir !== 'chain' && ST.meta.homeOk && calc(t, S).act != null && !calc(t, S).flags.length);
  if (!E.length) return msg('No shown legs are eligible: bulk approval needs high confidence, ' + (ruleOn() ? 'your trip confirmation, ' : '') + 'verified mileage and no warnings.', 1);
  if (!confirm('Approve ' + E.length + ' high-confidence legs? Tentative, between-destination and low-confidence legs are never bulk approved.')) return;
  await save(E.flatMap(t => [{ s: 'trips', put: Object.assign({}, t, { status: 'confirmed' }) }, aud('bulk-approve', t.id, 'approved', t.status, 'confirmed')]));
  msg(E.length + ' legs approved.');
}

/* ---------- destinations ---------- */
function vDest() {
  const S = stats(), C = cands(), vis = {};
  for (const x of ST.exc) for (const s of x.stops) { const d = matchDest(s); if (d) (vis[d.id] = vis[d.id] || []).push(s.date); }
  const ap = ST.dests.filter(d => d.status === 'approved').sort((a, b) => b.fav - a.fav || (vis[b.id] || []).length - (vis[a.id] || []).length);
  const q = (UI.dq || '').trim().toLowerCase(), hit = ap.filter(d => !q || [d.name, d.address, d.purpose, d.note].join(' ').toLowerCase().includes(q));
  return `<h1>Places</h1><div class=row><button data-act=dnew>+ Add destination</button></div>${ST.dests.filter(d => d.status === 'approved').length > 3 || q ? `<input type=search data-f=dq placeholder="Search your places" value="${esc(UI.dq || '')}">` : ''}${UI.newDest ? newDestForm() : ''}${UI.split ? splitPanel() : ''}<p class=dim>Only places you approve make trips.</p>
 <h2>Approved (${q ? hit.length + ' of ' : ''}${ap.length})</h2>${hit.map(d => {
    const o = S[d.id + '|out'], r = S[d.id + '|ret'], v = vis[d.id] || [];
    return `<article class=card data-name="${esc(d.name)}"><h3 class=sr tabindex=-1>${esc(d.name)}</h3><div class=row><input data-f=dname data-id="${esc(d.id)}" value="${esc(d.name)}"><button data-act=fav data-id="${esc(d.id)}" class=star aria-pressed=${!!d.fav} aria-label="Favorite"><span aria-hidden=true>${d.fav ? '★' : '☆'}</span></button></div><small>${v.length} visits. Last ${fd(v.slice().sort().pop()) || 'none'}.</small><details><summary>Address, miles and more</summary><div class=stack>
  <input data-f=daddr data-id="${esc(d.id)}" placeholder="Address (optional)" value="${esc(d.address || '')}"><input data-f=dpurpose data-id="${esc(d.id)}" placeholder="Default business purpose" value="${esc(d.purpose)}"><input data-f=dnote data-id="${esc(d.id)}" placeholder="Notes or customer reference" value="${esc(d.note || '')}">
  <div class=row><label>Latitude<input data-f=dlat data-id="${esc(d.id)}" value="${d.lat}"></label><label>Longitude<input data-f=dlng data-id="${esc(d.id)}" value="${d.lng}"></label></div>
  <div class=nums>${num('Shortest out', o && o.min)}${num('Shortest return', r && r.min)}${num('Average out', o && o.avg)}${num('Median out', o && o.med)}${cnt('Visits', v.length)}${cnt('Qualifying', (o ? o.n : 0) + '/' + (r ? r.n : 0))}</div>
  <small>Last visit ${fd(v.slice().sort().pop())}. ${(o && o.n < 2) || (r && r.n < 2) ? 'Some baselines are preliminary until two trips qualify.' : ''}</small>
  <div class=row><a href="${esc(mapUrl(d.lat, d.lng, d.placeIds[0]))}" target=_blank rel=noopener>Verify on Google Maps</a><select data-f=dmerge data-id="${esc(d.id)}"><option value="">Merge into…</option>${ap.filter(y => y.id !== d.id).map(y => `<option value="${esc(y.id)}">${esc(y.name)}</option>`).join('')}</select><button data-act=dsplit data-id="${esc(d.id)}">Split visits…</button><button data-act=dexcl data-id="${esc(d.id)}">Set aside (remove approval)</button></div></div></details></article>`;
  }).join('') || (q ? '<p class=dim>No place matches that.</p>' : '<p class=dim>None yet. Approve places from the list below.</p>')}
 ${q ? '' : dismissedHtml()}
 ${q ? '' : `<h2>Places found in your Timeline (${C.length})</h2>${C.slice(0, UI.cl).map(c => `<article class=card data-i="${c.i}" data-name="place ${c.i + 1}"><div class=row><h3 tabindex=-1>Place ${c.i + 1}: ${c.n} visit${c.n > 1 ? 's' : ''}</h3><small>last ${fd(c.last)}</small><a href="${esc(mapUrl(c.pos[0], c.pos[1], c.pids[0]))}" target=_blank rel=noopener>Verify on Google Maps</a></div>
  <input data-r=name placeholder="Name this place"><input data-r=purpose placeholder="Default business purpose"><div class=row><button class=pri data-act=dapp data-id="${c.i}">Approve destination</button><button data-act=dnot data-id="${c.i}">Set aside (not approved)</button></div></article>`).join('') || '<p class=dim>No unreviewed places. Import a Timeline file to find more.</p>'}${C.length > UI.cl ? '<button data-act=morec>Show more places</button>' : ''}`}`;
}
async function addPlace(c, name, purpose) {
  if (!name) return msg('Name the destination first. Use the verify link to read it from Google Maps.', 1);
  if (!validCoord(c.pos[0], c.pos[1])) return msg('This place has invalid coordinates and cannot be approved.', 1);
  const d = { id: uid('d'), name, address: '', lat: c.pos[0], lng: c.pos[1], placeIds: c.pids.slice(), status: 'approved', approvedAt: new Date().toISOString(), purpose, note: '', fav: false };
  const r = await saveWithRecalc([{ s: 'dests', put: d }, aud('dest-approve', d.id, name)]);
  msg(r.error ? 'Approved. ' + r.error : 'Approved. ' + r.stats.created + ' trip legs created for review.', !!r.error);
  return true;
}
function dapp(b) {
  const card = b.closest('.card');
  return addPlace(cands()[+b.dataset.id], card.querySelector('[data-r=name]').value.trim(), card.querySelector('[data-r=purpose]').value.trim());
}
async function dnot(b) {
  const c = cands()[+b.dataset.id], card = b.closest('.card'), nm = card.querySelector('[data-r=name]').value.trim().slice(0, 80);
  const d = { id: uid('d'), name: nm || '(not a destination)', lat: c.pos[0], lng: c.pos[1], placeIds: c.pids.slice(), pins: [[c.pos[0], c.pos[1]]], status: 'excluded', purpose: card.querySelector('[data-r=purpose]').value.trim(), fav: false, setAsideAt: new Date().toISOString() };
  UI.dismOpen = true; await save([{ s: 'dests', put: d }, aud('dest-set-aside', d.id, (nm || 'unnamed place') + ' set aside')]); msg(nm ? '"' + nm + '" was set aside. Find it under Set-aside places if you need it later.' : 'Set aside. Find it under Set-aside places if you need it later.');
}
async function dmerge(id, to) {
  const s = D(id), t = D(to);
  if (!to || !confirm('Merge "' + s.name + '" into "' + t.name + '"? Its legs move to the merged destination.')) return render();
  const ops = [{ s: 'dests', put: Object.assign({}, t, { placeIds: [...new Set([...t.placeIds, ...s.placeIds])], pins: [...(t.pins || []), ...(s.pins || []), [s.lat, s.lng]].slice(-200) }) }, { s: 'dests', put: Object.assign({}, s, { status: 'merged', mergedInto: to }) }, aud('dest-merge', id, s.name + ' into ' + t.name)];
  const keys = new Set(ST.trips.filter(x => x.dest === to).map(x => x.key));
  for (const x of ST.trips.filter(x => x.dest === id)) {
    const nk = x.key.replace('|' + id + '|', '|' + to + '|'), dup = keys.has(nk) && x.status !== 'reported';
    ops.push({ s: 'trips', put: Object.assign({}, x, { dest: to, key: dup ? nk + '#merged' : nk, status: dup ? 'excluded' : x.status, comment: dup ? (x.comment + ' (duplicate after merge)').trim() : x.comment }) });
  }
  await saveWithRecalc(ops); msg('Merged.');
}
async function dcoord(e) {
  const card = e.closest('.card'), la = card.querySelector('[data-f=dlat]').value.trim(), ln = card.querySelector('[data-f=dlng]').value.trim(), d = D(e.dataset.id);
  const a = la === '' ? NaN : Number(la), b = ln === '' ? NaN : Number(ln);
  if (!Number.isFinite(a) || a < -90 || a > 90) { msg('Latitude must be a number between -90 and 90 (you entered "' + la + '").', 1); return; }
  if (!Number.isFinite(b) || b < -180 || b > 180) { msg('Longitude must be a number between -180 and 180 (you entered "' + ln + '").', 1); return; }
  if (a === d.lat && b === d.lng) return;
  await saveWithRecalc([{ s: 'dests', put: Object.assign({}, d, { lat: a, lng: b }) }, aud('dest-coords', d.id, d.name + ' coordinates', [d.lat, d.lng], [a, b])]); render();
}

/* ---------- conflicts (P1-1) ---------- */
async function resolveOuting(id, adopt) {
  const x = X(id); if (!x) return;
  const nx = adopt ? adoptAlt(x) : keepExisting(x);
  if (!nx) return msg('No newer version is stored for this outing.', 1);
  const ops = [{ s: 'exc', put: nx }, aud(adopt ? 'outing-adopt' : 'outing-keep', id, adopt ? 'Adopted newer Timeline data' : 'Kept existing data', x.conflict && x.conflict.desc, null)];
  const r = await saveWithRecalc(ops, { adopted: adopt ? new Set([id]) : null });
  msg(adopt ? 'Newer data adopted.' + (r.stats && r.stats.reopened ? ' ' + r.stats.reopened + ' approved legs changed and need review again.' : '') : 'Kept the existing data.');
}

/* ---------- reports ---------- */
const colOf = r => r.cols || TPL['Standard Reimbursement'];
function rowOf(t, c) {
  const d = D(t.dest), k = dp();
  return { tripId: t.id, dest: d.name, date: t.date, dir: ROLE[t.dir], dr: t.dir, arrive: t12(t.arrive), depart: t12(t.depart), purpose: t.purpose, rate: c.rate, amt: c.amt, map: mapUrl(d.lat, d.lng, d.placeIds[0]),
    actual: c.act == null ? null : rnd(c.act, k), src: srcLbl(t), short: c.sh == null ? null : rnd(c.sh, k), detour: c.detour == null ? null : rnd(c.detour, k), dwhy: t.dwhy, comment: t.comment, pass: ruleOn() ? (t.pass ? 'Yes' : 'No') : 'Not required', conf: t.conf, vehicle: VN(t.vehicle), miles: c.miles };
}
const lab = k => COLS.find(c => c[0] === k)[1];
const cols = () => { const s = new Set(UI.cols || TPL[UI.tpl] || TPL['Standard Reimbursement']); return COLS.filter(c => c[2] || s.has(c[0])).map(c => c[0]); };
/* a trip can only be reported once: check every stored report, not only the trip's status (P2-2) */
function eligible() {
  const f = UI.from, t = UI.to, inR = x => (!f || x.date >= f) && (!t || x.date <= t);
  const done = new Map(); ST.reports.forEach(r => r.rows.forEach(w => done.set(w.tripId, r.name)));
  const ok = [], ex = []; let pend = 0;
  for (const x of ST.trips.filter(inR)) {
    if (x.status === 'reported' || done.has(x.id)) { ex.push({ t: x, why: 'Already in report "' + (done.get(x.id) || (ST.reports.find(r => r.id === x.reportId) || {}).name || 'unknown') + '"' }); continue; }
    if (x.status === 'confirmed') {
      if (!ruleOk(x)) ex.push({ t: x, why: 'Not confirmed: ' + ruleText() });
      else if (x.conflict || oConf(x)) ex.push({ t: x, why: 'Unresolved data conflict' });
      else ok.push(x);
    } else if (['suggested', 'review'].includes(x.status)) pend++;
  }
  ok.sort((a, b) => a.t0 - b.t0 || (a.dir < b.dir ? -1 : 1));
  return { ok, ex, pend, over: ST.reports.filter(r => (!t || r.from <= t) && (!f || r.to >= f)) };
}
function period(p) {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth(), q = Math.floor(m / 3), iso = d => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const P = { tm: [new Date(y, m, 1), new Date(y, m + 1, 0)], lm: [new Date(y, m - 1, 1), new Date(y, m, 0)], tq: [new Date(y, q * 3, 1), new Date(y, q * 3 + 3, 0)], lq: [new Date(y, q * 3 - 3, 1), new Date(y, q * 3, 0)], ty: [new Date(y, 0, 1), new Date(y, 11, 31)] }[p];
  if (P) { UI.from = iso(P[0]); UI.to = iso(P[1]); }
}
function vReports() {
  const ap = ST.trips.filter(t => t.status === 'confirmed').map(t => t.date).sort();
  if (!UI.from && ap.length) { UI.from = ap[0]; UI.to = ap[ap.length - 1]; }
  const E = eligible(), S = stats(), cs = E.ok.map(t => rowOf(t, calc(t, S))), C = cols(), sum = d => rnd(cs.filter(r => !d || r.dr === d).reduce((a, r) => a + (r.miles || 0), 0), dp()), tot = rnd(cs.reduce((a, r) => a + (r.amt || 0), 0), 2);
  const rq = (UI.rq || '').trim().toLowerCase(), hist = ST.reports.filter(r => !rq || [r.name, r.from, r.to, r.tpl, rinfo(r)].join(' ').toLowerCase().includes(rq)).slice().sort((a, b) => b.created < a.created ? -1 : 1).map(r => `<article class=card data-name="${esc(r.name)}"><div class=row><h3 tabindex=-1>${esc(r.name)}</h3><span class="pill s-${r.paid ? 'paid' : r.submitted ? 'confirmed' : 'review'}">${rinfo(r)}</span></div>
  <div class=nums>${cnt('Legs', r.rows.length)}${num('Out mi', r.out)}${num('Return mi', r.ret)}${num('Between mi', r.chain || 0)}${num('Total mi', r.miles)}<div><small>Estimate</small><b>${usd(r.total)}</b></div></div><small>Generated ${esc(r.created.slice(0, 10))}. Template: ${esc(r.tpl)}.${r.cert ? ' Certified.' : ''}</small>
  <div class=row><label class=chk><input type=checkbox data-f=rsub data-id="${esc(r.id)}" ${r.submitted ? 'checked' : ''}> Submitted</label><label class=chk><input type=checkbox data-f=rpaid data-id="${esc(r.id)}" ${r.paid ? 'checked' : ''}> Paid</label></div>
  <div class=row><button data-act=rx data-fmt=xlsx data-id="${esc(r.id)}">Excel</button><button data-act=rx data-fmt=pdf data-id="${esc(r.id)}">PDF</button><button data-act=rx data-fmt=csv data-id="${esc(r.id)}">CSV</button><button data-act=rmail data-id="${esc(r.id)}">Draft email</button></div></article>`).join('');
  return `<h1>Create report</h1><div class=row><select data-f=preset><option value="">Period preset…</option><option value=tm>This month</option><option value=lm>Last month</option><option value=tq>This quarter</option><option value=lq>Last quarter</option><option value=ty>This year</option></select><label>From<input type=date data-f=from value="${UI.from}"></label><label>To<input type=date data-f=to value="${UI.to}"></label></div>
 <div class=card><div class=nums>${cnt('Approved legs', cs.length)}${num('Outbound mi', sum('out'))}${num('Return mi', sum('ret'))}${num('Between mi', sum('chain'))}<div><small>Estimate</small><b>${usd(tot)}</b></div></div>
 <small>${E.pend} legs in this period still need review. Only approved legs with ${ruleOn() ? 'your trip confirmation and ' : ''}no open conflicts can be reported.</small>
 ${E.ex.length ? `<details><summary>${E.ex.length} legs in this period are excluded</summary>${E.ex.slice(0, 50).map(e => `<small>${fd(e.t.date)} ${esc(D(e.t.dest).name)} (${ROLE[e.t.dir]}): ${esc(e.why)}</small>`).join('')}${E.ex.length > 50 ? `<small>…and ${E.ex.length - 50} more.</small>` : ''}</details>` : ''}
 ${E.over.length ? `<span class=flag>Period overlaps earlier report: ${E.over.map(r => esc(r.name)).join(', ')}. Legs already reported are excluded above.</span>` : ''}
 <div class=row><label>Template<select data-f=tpl>${Object.keys({ ...TPL, ...ST.meta.templates }).map(k => `<option ${UI.tpl === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label><label>Format<select data-f=fmt><option value=xlsx ${UI.fmt === 'xlsx' ? 'selected' : ''}>Excel</option><option value=pdf ${UI.fmt === 'pdf' ? 'selected' : ''}>PDF</option><option value=csv ${UI.fmt === 'csv' ? 'selected' : ''}>CSV</option></select></label></div>
 <details><summary>Columns (${C.length})</summary><div class=cols>${COLS.map(c => `<label class=chk><input type=checkbox data-f=col data-id="${c[0]}" ${C.includes(c[0]) ? 'checked' : ''} ${c[2] ? 'disabled' : ''}> ${c[1]}</label>`).join('')}</div><button data-act=tsave>Save as template</button></details>
 <details><summary>Preview the rows</summary><div class=scroll tabindex=0 role=region aria-label="Report preview, scrolls sideways"><table><tr>${C.map(k => `<th>${lab(k)}</th>`).join('')}</tr>${cs.slice(0, 60).map(r => `<tr>${C.map(k => `<td>${k === 'map' ? 'link' : esc(cv(r, k) ?? '')}</td>`).join('')}</tr>`).join('')}</table></div>${cs.length > 60 ? `<small>Showing 60 of ${cs.length}.</small>` : ''}</details>
 <label class=chk><input type=checkbox id=cert> I certify that the business trips included in this report are accurate, were undertaken for eligible business purposes, and have not been submitted for reimbursement previously.</label>
 <button class=pri data-act=rmake ${cs.length ? '' : 'disabled'}>Finalize report and download</button><small>The amount is an estimate for report preparation. Your employer or client decides what it reimburses.</small></div><h2>Report history (${ST.reports.length})</h2>${ST.reports.length > 3 || rq ? `<input type=search data-f=rq placeholder="Search your reports" value="${esc(UI.rq || '')}">` : ''}${hist || (rq ? '<p class=dim>No report matches that.</p>' : '<p class=dim>No reports yet.</p>')}`;
}
async function mkReport() {
  const E = eligible(), S = stats(), M = ST.meta; if (!E.ok.length) return;
  const rows = E.ok.map(t => rowOf(t, calc(t, S)));
  if (rows.some(r => r.miles == null || r.amt == null)) return msg('Every included leg needs mileage and a rate for its travel date. Check the legs marked "Mileage needed" or "No rate".', 1);
  const sumD = d => rnd(rows.filter(x => x.dr === d).reduce((a, x) => a + x.miles, 0), dp());
  const r = { id: uid('r'), name: 'Mileage ' + UI.from + ' to ' + UI.to, from: UI.from, to: UI.to, created: new Date().toISOString(), tpl: UI.tpl, cols: cols(), rows, dec: dp(),
    out: sumD('out'), ret: sumD('ret'), chain: sumD('chain'), total: rnd(rows.reduce((a, x) => a + x.amt, 0), 2), rates: M.rates.map(x => Object.assign({}, x)), rateType: M.rateType, basis: M.basis, rule: ruleOn() ? ruleText() : '',
    cert: $('#cert') && $('#cert').checked ? { text: 'Certification v1', at: new Date().toISOString() } : null, submitted: false, paid: false };
  r.miles = rnd(r.out + r.ret + r.chain, dp());
  const audits = E.ok.map(t => aud('report-include', t.id, 'Included in ' + r.name, 'confirmed', 'reported').put);
  audits.push(aud('report-create', r.id, r.name + ' estimate ' + usd(r.total), null, { legs: rows.length }).put);
  let upd;
  try { upd = await DB.finalize(r, audits); } catch (e) { return msg('The report was not created: ' + e.message + ' Nothing was changed.', 1); }
  ST.reports.push(r);
  for (const u of upd) Object.assign(T(u.id), u);
  try { await exportReport(r, UI.fmt); msg('Report finalized and downloaded. Exporting does not mark it submitted. Back up your data now.'); }
  catch (e) { msg('The report was finalized, but the file could not be generated (' + e.message + '). Download it again from Report history.', 1); }
}
const x_ = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cv = (r, k) => k === 'rate' && r.rate != null ? (r.rate * 100).toFixed(1) + '¢' : k === 'amt' ? usd(r.amt) : r[k];
async function exportReport(r, fmt) {
  const C = colOf(r), base = 'mileage-report-' + r.from + '-to-' + r.to;
  if (fmt === 'csv') {
    const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return dl(base + '.csv', [C.map(lab), ...r.rows.map(x => C.map(k => x[k]))].map(a => a.map(cell).join(',')).join('\r\n'), 'text/csv');
  }
  if (fmt === 'pdf') {
    const w = window.open('', '_blank'); if (!w) return msg('Allow pop-ups to print.', 1);
    w.document.write(`<title>${x_(r.name)}</title><style>body{font:12px system-ui;margin:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 5px;text-align:left}</style><h2>${x_(r.name)}</h2><p>Template: ${x_(r.tpl)}. Estimate for report preparation; your employer or client decides what it reimburses.</p><table><tr>${C.map(k => `<th>${lab(k)}</th>`).join('')}</tr>${r.rows.map(x => `<tr>${C.map(k => `<td>${k === 'map' ? `<a href="${x_(x.map)}">Map</a>` : x_(cv(x, k))}</td>`).join('')}</tr>`).join('')}</table><h3>Outbound ${r.out} mi, return ${r.ret} mi${r.chain ? ', between destinations ' + r.chain + ' mi' : ''}, total ${r.miles} mi, estimate ${usd(r.total)}</h3>${r.cert ? '<p>Certified ' + r.cert.at.slice(0, 10) + '</p>' : ''}`);
    w.document.close(); w.focus(); w.print(); return;
  }
  const by = {}; r.rows.forEach(x => { const b = by[x.dest] = by[x.dest] || { o: 0, r: 0, c: 0, om: 0, rm: 0, cm: 0, a: 0 }; b[x.dr === 'out' ? 'o' : x.dr === 'ret' ? 'r' : 'c']++; b[x.dr === 'out' ? 'om' : x.dr === 'ret' ? 'rm' : 'cm'] += x.miles; b.a += x.amt || 0; });
  const k = r.dec ?? 1;
  const num = (v, f) => v == null ? '' : { n: v, f }, MIK = ['miles', 'actual', 'short', 'detour'];
  const xc = (x, c) => c === 'map' ? { url: x.map, text: 'Map' } : c === 'date' ? { d: x.date } : c === 'rate' ? num(x.rate, 'rate') : c === 'amt' ? num(x.amt, 'usd') : MIK.includes(c) ? num(x[c], 'mi') : x[c];
  const tot = C.map((c, i) => i === 0 ? 'Total' : c === 'miles' ? num(r.miles, 'mi') : c === 'amt' ? num(r.total, 'usd') : '');
  const sheets = [['Detailed Trips', [C.map(lab), ...r.rows.map(x => C.map(c => xc(x, c))), tot]],
    ['Destination Summary', [['Destination', 'Outbound legs', 'Return legs', 'Between-destination legs', 'Outbound miles', 'Return miles', 'Between-destination miles', 'Total miles', 'Estimated amount'], ...Object.entries(by).map(([n, b]) => [n, b.o, b.r, b.c, num(rnd(b.om, k), 'mi'), num(rnd(b.rm, k), 'mi'), num(rnd(b.cm, k), 'mi'), num(rnd(b.om + b.rm + b.cm, k), 'mi'), num(rnd(b.a, 2), 'usd')])]],
    ['Vehicle Summary', [['Vehicle', 'Legs', 'Miles', 'Estimated amount'], ...Object.entries(r.rows.reduce((o, x) => { const v = x.vehicle || 'Not recorded', b = o[v] = o[v] || { n: 0, m: 0, a: 0 }; b.n++; b.m += x.miles; b.a += x.amt || 0; return o; }, {})).map(([n, b]) => [n, b.n, num(rnd(b.m, k), 'mi'), num(rnd(b.a, 2), 'usd')])]],
    ['Reimbursement Summary', [['Item', 'Value'], ['Report', r.name], ['Period', r.from + ' to ' + r.to], ['Generated', { d: r.created.slice(0, 10) }], ['Template', r.tpl], ['Outbound miles', num(r.out, 'mi')], ['Return miles', num(r.ret, 'mi')], ['Between-destination miles', num(r.chain || 0, 'mi')], ['Total reported miles', num(r.miles, 'mi')], ['Estimated reimbursement', num(r.total, 'usd')], ['Rate schedule used', r.rateType], ['Submitted', r.submitted ? 'Yes' : 'No'], ['Paid', r.paid ? 'Yes' : 'No'], ['Certification', r.cert ? r.cert.text + ' ' + r.cert.at : 'Not certified'], ['Note', 'Estimate for report preparation. Your employer or client decides what it reimburses.']]],
    ['Mileage Rate History', [['Effective from', 'Rate per mile', 'Type', 'Source'], ...r.rates.map(a => [{ d: a.from }, num(a.rate, 'rate'), a.type, a.note])]],
    ['Methodology and Notes', [['Methodology and notes'], ['Actual mileage comes from Google Maps Timeline vehicle activity distances, or is manually verified or estimated where labeled in the Mileage source column.'], ['Shortest recorded mileage is the shortest confirmed mileage previously recorded for the same destination and direction. It is not a Google Maps route calculation.'], ['Outbound legs run from home to the first approved destination of an outing, and return legs from the last approved destination to home. Drives between approved destinations are separate legs, included only when the user confirmed them as separate trips. No drive is counted in more than one leg.'], [r.rule === '' ? 'Each leg was reviewed and approved by the user.' : 'Each leg was reviewed and approved by the user, who confirmed: ' + (r.rule || 'the eligible customer was a passenger') + '.'], ['Reimbursement = reported miles x the rate effective on the travel date.']]]];
  dl(base + '.xlsx', xlsx(sheets, { dec: k }));
}
/* minimal XLSX writer: stored zip + inline strings */
const crcT=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc=b=>{let c=-1;for(const x of b)c=crcT[(c^x)&255]^(c>>>8);return(c^-1)>>>0};
function zip(files){const en=new TextEncoder(),parts=[],cd=[];let off=0;
 for(const[name,txt]of files){const n=en.encode(name),d=en.encode(txt),c=crc(d),h=new DataView(new ArrayBuffer(30)),e=new DataView(new ArrayBuffer(46));
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(12,33,true);h.setUint32(14,c,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,n.length,true);parts.push(h.buffer,n,d);
  e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(14,33,true);e.setUint32(16,c,true);e.setUint32(20,d.length,true);e.setUint32(24,d.length,true);e.setUint16(28,n.length,true);e.setUint32(42,off,true);cd.push(e.buffer,n);off+=30+n.length+d.length}
 const cs=cd.reduce((a,b)=>a+b.byteLength,0),z=new DataView(new ArrayBuffer(22));z.setUint32(0,0x06054b50,true);z.setUint16(8,files.length,true);z.setUint16(10,files.length,true);z.setUint32(12,cs,true);z.setUint32(16,off,true);
 return new Blob([...parts,...cd,z.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}
/* Cells: string, number, {d:'YYYY-MM-DD'} (real date), {n:number,f:'mi'|'usd'|'rate'} (formatted number), {url,text} (hyperlink). */
const xClean=s=>String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,'').slice(0,32767);
const xCol=i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s};
const xDate=d=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d);if(!m)return null;const t=Date.UTC(+m[1],+m[2]-1,+m[3]);return isNaN(t)?null:t/864e5+25569};
function xlsx(sh,o){o=o||{};const dec=Number.isInteger(o.dec)&&o.dec>=0&&o.dec<=4?o.dec:1;
 const X='<?xml version="1.0" encoding="UTF-8"?>',NS='http://schemas.openxmlformats.org/',E=s=>xClean(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const ST={hdr:1,date:2,mi:3,usd:4,rate:5};
 const names=[];const nm=sh.map((s,i)=>{let n=xClean(s[0]).replace(/[\[\]:*?\/\\]/g,' ').replace(/^'+|'+$/g,'').trim().slice(0,31)||'Sheet'+(i+1);let u=n,k=2;while(names.includes(u.toLowerCase()))u=n.slice(0,28)+' '+k++;names.push(u.toLowerCase());return u});
 const cell=(v,a,hdr)=>{if(v==null||v==='')return'';
  if(typeof v==='number')return Number.isFinite(v)?`<c r="${a}"><v>${v}</v></c>`:'';
  if(typeof v==='object'){
   if(v.d!==undefined){const n=xDate(v.d);return n==null?`<c r="${a}" t="inlineStr"><is><t>${E(v.d)}</t></is></c>`:`<c r="${a}" s="${ST.date}"><v>${n}</v></c>`}
   if(v.n!==undefined){return typeof v.n==='number'&&Number.isFinite(v.n)?`<c r="${a}" s="${ST[v.f]||0}"><v>${v.n}</v></c>`:''}
   if(v.url){const u=String(v.url);if(u.length<=250&&/^https?:\/\//.test(u))return`<c r="${a}" t="str"><f>HYPERLINK("${E(u).replace(/&quot;/g,'""')}","${E(v.text||'Link').replace(/&quot;/g,'""')}")</f><v>${E(v.text||'Link')}</v></c>`;return`<c r="${a}" t="inlineStr"><is><t>${E(v.text||'')}</t></is></c>`}}
  return`<c r="${a}"${hdr?` s="${ST.hdr}"`:''} t="inlineStr"><is><t xml:space="preserve">${E(v)}</t></is></c>`};
 const sheet=rows=>X+`<worksheet xmlns="${NS}spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen" activePane="bottomLeft"/></sheetView></sheetViews><cols><col min="1" max="${Math.max(...rows.map(r=>r.length),1)}" width="22" customWidth="1"/></cols><sheetData>`+rows.map((r,i)=>`<row r="${i+1}">`+r.map((v,j)=>cell(v,xCol(j)+(i+1),i===0)).join('')+'</row>').join('')+'</sheetData></worksheet>';
 const mf='0'+(dec?'.'+'0'.repeat(dec):'');
 const f=[['[Content_Types].xml',X+`<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sh.map((s,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
  ['_rels/.rels',X+`<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${NS}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml',X+`<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"><sheets>${nm.map((n,i)=>`<sheet name="${E(n)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels',X+`<Relationships xmlns="${NS}package/2006/relationships">${sh.map((s,i)=>`<Relationship Id="rId${i+1}" Type="${NS}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sh.length+1}" Type="${NS}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ['xl/styles.xml',X+`<styleSheet xmlns="${NS}spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="${mf}"/><numFmt numFmtId="166" formatCode="&quot;$&quot;#,##0.00"/><numFmt numFmtId="167" formatCode="0.000"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
  ...sh.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheet(s[1])])];return zip(f)}

function dl(name, c, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(c instanceof Blob ? c : new Blob([c], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); }

/* ---------- backup and restore (P1-4) ---------- */
const b64 = a => { let s = ''; const u = new Uint8Array(a); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, ub = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function ckey(pw, salt) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
/* Phones can hand the file to Drive, Files, email and so on through the share sheet; elsewhere it downloads. */
async function shareOrSave(name, txt, share) {
  if (share) {
    try {
      const f = new File([txt], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { if (Working.on) Working.off(); await navigator.share({ files: [f], title: 'Timeline Mileage backup' }); return 'shared'; }
    } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  }
  dl(name, txt, 'application/json'); return 'saved';
}
async function backup(encr, label, share) {
  const o = { app: 'timeline-mileage', v: V.SCHEMA, at: new Date().toISOString() };
  for (const n of V.STORES) o[n] = await DB.all(n);
  let txt = JSON.stringify(o), nm = 'timeline-mileage-' + (label || 'backup') + '-' + today();
  if (encr) {
    const pw = prompt('Password for this backup. A lost password cannot be recovered.'); if (!pw) return;
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    txt = JSON.stringify({ app: 'timeline-mileage', enc: 1, salt: b64(salt), iv: b64(iv), data: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await ckey(pw, salt), new TextEncoder().encode(txt))) }); nm += '-encrypted';
  }
  if (label) dl(nm + '.json', txt, 'application/json');
  else if (await shareOrSave(nm + '.json', txt, share) === 'cancel') return msg('Backup cancelled. Nothing was saved, so your last-backup date did not change.', 1);
  if (!label) { await save([{ s: 'meta', put: Object.assign({}, ST.meta, { lastBackup: o.at }) }, aud('backup', '', encr ? 'encrypted' : 'plain')]); msg(share ? 'Backup saved. Keep it somewhere outside this browser.' : 'Backup downloaded. Keep it somewhere outside this browser.'); }
}
async function restore(file) {
  let o;
  try {
    o = JSON.parse(await file.text());
    if (o && o.enc) { const pw = prompt('Backup password'); if (!pw) return; o = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub(o.iv) }, await ckey(pw, ub(o.salt)), ub(o.data)))); }
  } catch (e) { return msg('Could not read the backup. Check the file and the password.', 1); }
  const v = V.validateBackup(o);
  if (v.errors.length) { console.warn('Backup rejected', v.errors); return msg('This backup was rejected and nothing was changed. ' + v.errors.slice(0, 3).join(' ') + (v.errors.length > 3 ? ' (and ' + (v.errors.length - 3) + ' more problems)' : ''), 1); }
  const data = V.upgradeBackup(o, DEF());
  if (!confirm('Restore backup from ' + o.at.slice(0, 10) + '? This REPLACES all current data with ' + data.trips.length + ' legs, ' + data.dests.length + ' destinations, ' + data.exc.length + ' outings and ' + data.reports.length + ' reports. A copy of your current data will be downloaded first.')) return;
  await backup(false, 'before-restore');
  data.audit = data.audit.concat(aud('restore', '', file.name + ' restored').put);
  try { await DB.replaceAll(data); } catch (e) { return msg('The restore failed and your existing data was not changed: ' + e.message, 1); }
  for (const n of LIVE) ST[n] = await DB.all(n);
  ST.meta = Object.assign(DEF(), (await DB.all('meta'))[0] || {});
  if (ST.meta.needsRebuild) { const r = await saveWithRecalc([{ s: 'meta', put: Object.assign({}, ST.meta, { needsRebuild: false }) }]); void r; }
  await ensureVehicles();
  await keepOldRule(o.meta && o.meta[0] ? o.meta[0].confirmOn : undefined, true);
  msg('Backup restored.');
}


/* ---------- reminders (in-app, plus a calendar file for real phone alerts) ---------- */
const RMD = () => Object.assign({ report: 'monthly', imp: 'monthly', backup: 14, snooze: {} }, ST.meta.remind || {});
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function periodEnd(freq, t = today()) { /* last day of the most recent fully finished month or quarter */
  const y = +t.slice(0, 4), m = +t.slice(5, 7), first = freq === 'quarterly' ? Math.floor((m - 1) / 3) * 3 + 1 : m;
  return new Date(Date.UTC(y, first - 1, 0)).toISOString().slice(0, 10);
}
function remDue() {
  const R = RMD(), M = ST.meta, t0 = today(), sn = R.snooze || {}, out = [];
  const add = (k, text, view, x, label, act) => { if (!(sn[k] && sn[k] > t0)) out.push({ k, text, view, x, label, act }); };
  const age = M.lastBackup ? Math.floor((Date.now() - Date.parse(M.lastBackup)) / 864e5) : null, hasData = ST.trips.length || ST.dests.length || ST.imports.length;
  if (R.backup && hasData && (age === null || age >= R.backup)) add('backup', age === null ? 'You have not backed up yet. Your data lives only in this browser, so one lost or reset phone would erase it.' : 'Your last backup was ' + age + ' days ago.', 'settings', '', 'Back up now', 'bknow');
  if (R.report && R.report !== 'off') {
    const end = periodEnd(R.report), L = ST.trips.filter(t => ['suggested', 'review', 'confirmed'].includes(t.status) && t.date <= end), ok = L.filter(t => t.status === 'confirmed').length;
    if (L.length) add('report', L.length + ' legs through ' + fd(end) + ' are not in a report yet (' + ok + ' approved, ' + (L.length - ok) + ' still to review). Time to review and create your ' + (R.report === 'quarterly' ? 'quarterly' : 'monthly') + ' report.', ok === L.length ? 'reports' : 'trips', ok === L.length ? '' : 'todo', ok === L.length ? 'Create report' : 'Review trips');
  }
  if (R.imp && R.imp !== 'off') {
    const ends = ST.imports.filter(i => i.status === 'complete' && i.range && i.range[1]).map(i => i.range[1]).sort(), last = ends[ends.length - 1];
    if (last) { const days = Math.floor((Date.parse(t0 + 'T12:00:00Z') - Date.parse(last + 'T12:00:00Z')) / 864e5); if (days > (R.imp === 'quarterly' ? 90 : 30)) add('imp', 'Your latest Timeline import ends ' + fd(last) + ' (' + days + ' days ago). Export a fresh Timeline file from Google Maps and import it so no trips are missed.', 'help', '', 'See the steps'); }
  }
  const unpaid = ST.reports.filter(r => r.submitted && !r.paid && Date.parse(r.created) < Date.now() - 30 * 864e5).length;
  if (unpaid) add('paid', unpaid + (unpaid === 1 ? ' report was' : ' reports were') + ' created over 30 days ago, submitted, and still marked unpaid. Check on the payment.', 'reports', '', 'Open reports');
  return out;
}
const remCard = () => { const D_ = remDue(); return D_.length ? `<div class=card role=region aria-label="Reminders"><h2>Reminders</h2>${D_.map(r => `<div class=rem><span>${esc(r.text)}</span><div class=row>${r.act ? `<button class=pri data-act=${r.act}>${esc(r.label)}</button>` : `<button class=pri data-act=go data-id=${r.view} data-x="${r.x || ''}">${esc(r.label || 'Open')}</button>`}<button data-act=snz data-id=${r.k}>Remind me in 7 days</button></div></div>`).join('')}</div>` : ''; };
const ical = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = l => { const b = []; let cur = l; while (cur.length > 70) { b.push(cur.slice(0, 70)); cur = ' ' + cur.slice(70); } b.push(cur); return b.join('\r\n'); };
function icsText(freq, day, time) {
  const t = today(), [y, m, d0] = t.split('-').map(Number), [hh, mm] = time.split(':').map(Number), p2 = n => String(n).padStart(2, '0');
  let yy = y, mo = m; if (d0 > day) { mo++; if (mo > 12) { mo = 1; yy++; } }
  const ds = yy + p2(mo) + p2(day) + 'T' + p2(hh) + p2(mm) + '00', end = yy + p2(mo) + p2(day) + 'T' + p2(hh) + p2((mm + 15) % 60) + '00', e2 = (hh * 60 + mm + 15) >= 1440 ? ds : end;
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), what = 'Timeline Mileage: export your Timeline from Google Maps, import it, review trips and create the mileage report.', url = location.href.split('#')[0];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Timeline Mileage//Reminder//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:timeline-mileage-' + stamp + '@local', 'DTSTAMP:' + stamp, 'DTSTART:' + ds, 'DTEND:' + e2,
    'RRULE:FREQ=MONTHLY;INTERVAL=' + (freq === 'quarterly' ? 3 : 1) + ';BYMONTHDAY=' + day, 'SUMMARY:' + ical('Timeline Mileage: time for your mileage report'), 'DESCRIPTION:' + ical(what + '\n' + url), 'URL:' + url,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + ical('Time for your mileage report'), 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
const remSettings = () => { const R = RMD(), o = (v, l, c) => `<option value="${v}" ${String(c) === String(v) ? 'selected' : ''}>${l}</option>`;
  return `<div class=card><h2>Reminders</h2><small>Reminders appear at the top of Home whenever you open the app. An app on its own cannot wake your phone, so for alerts that arrive even when the app is closed, add the repeating calendar reminder below.</small>
 <label>Remind me to create a report<select data-f=remrep>${o('monthly', 'Every month', R.report)}${o('quarterly', 'Every quarter', R.report)}${o('off', 'Never', R.report)}</select></label>
 <label>Remind me to import a new Timeline<select data-f=remimp>${o('monthly', 'When the last import is over 30 days old', R.imp)}${o('quarterly', 'When the last import is over 90 days old', R.imp)}${o('off', 'Never', R.imp)}</select></label>
 <label>Remind me to back up<select data-f=rembak>${o(7, 'After 7 days', R.backup)}${o(14, 'After 14 days', R.backup)}${o(30, 'After 30 days', R.backup)}${o(0, 'Never', R.backup)}</select></label>
 <h2>Phone calendar reminder</h2><div class=row><label>Repeat<select id=icsFreq>${o('monthly', 'Monthly', R.report === 'quarterly' ? 'quarterly' : 'monthly')}${o('quarterly', 'Every 3 months', R.report)}</select></label><label>Day of month<select id=icsDay>${Array.from({ length: 28 }, (_, i) => o(i + 1, i + 1, 1)).join('')}</select></label><label>Time<input type=time id=icsTime value="09:00"></label></div>
 <button data-act=ics>Download calendar reminder (.ics)</button><small>Open the downloaded file and your calendar app will offer to add it, with an alert at the time you chose. Nothing about your trips is in the file.</small></div>`; };

/* ---------- charts: plain SVG and CSS, no libraries ---------- */
const MON3 = MON.map(m => m.slice(0, 3));
const niceMax = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)); for (const k of [1, 2, 4, 8, 10]) if (k * p >= v) return k * p; return 10 * p; };
function colChart(keys, series, fmt, title) {
  const W = 360, H = 200, L = 38, R = 6, T = 16, B = 24, pw = W - L - R, ph = H - T - B, n = keys.length, tot = keys.map((k, i) => series.reduce((a, q) => a + q.vals[i], 0)), mx = niceMax(Math.max(0, ...tot)), bw = pw / n, bar = bw * .68;
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = T + ph - ph * i / 4; g += `<line x1=${L} x2=${W - R} y1=${y} y2=${y} class=gl /><text x=${L - 4} y=${y + 3} class=ax text-anchor=end>${esc(fmt(mx * i / 4))}</text>`; }
  keys.forEach((k, i) => {
    let y = T + ph; const x = L + i * bw + (bw - bar) / 2;
    for (const q of series) { const h = q.vals[i] / mx * ph; if (h > 0) { y -= h; g += `<rect x=${x.toFixed(1)} y=${y.toFixed(1)} width=${bar.toFixed(1)} height=${h.toFixed(1)} fill="${q.color}"><title>${esc(MON3[+k.slice(5) - 1] + ' ' + k.slice(0, 4) + ', ' + q.name + ': ' + fmt(q.vals[i]))}</title></rect>`; } }
    if (tot[i] > 0) g += `<text x=${(x + bar / 2).toFixed(1)} y=${(y - 2).toFixed(1)} class=vl text-anchor=middle>${esc(fmt(tot[i]))}</text>`;
    g += `<text x=${(x + bar / 2).toFixed(1)} y=${H - 10} class=ax text-anchor=middle>${MON3[+k.slice(5) - 1]}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class=chart role=img aria-label="${esc(title)}">${g}</svg>`;
}
const legendOf = series => `<div class=lgd>${series.map(q => `<span><i style="background:${q.color}"></i>${esc(q.name)}</span>`).join('')}</div>`;
const hbars = (items, fmt) => { const mx = Math.max(0, ...items.map(i => i.v)); return items.length ? items.map(i => `<div class=hb><div class=row><span>${esc(i.label)}</span><b>${esc(fmt(i.v))}</b></div><div class=hbt><div class=hbf style="width:${mx ? Math.max(1, i.v / mx * 100).toFixed(1) : 0}%;${i.c ? 'background:' + i.c : ''}"></div></div></div>`).join('') : '<small>No data in this range.</small>'; };
function vCharts() {
  const S = stats(), t0 = today(), rg = UI.crange || '12m', from = rg === 'all' ? '' : rg === 'year' ? t0.slice(0, 4) + '-01-01' : addDays(t0, -365);
  const L = ST.trips.filter(t => ['confirmed', 'reported'].includes(t.status)), keys = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(+t0.slice(0, 4), +t0.slice(5, 7) - 1 - i, 1)); keys.push(d.toISOString().slice(0, 7)); }
  const mo = {}; for (const k of keys) mo[k] = { out: 0, ret: 0, chain: 0, amt: 0 };
  const dst = {}, veh = {};
  for (const t of L) {
    const c = calc(t, S), m_ = c.miles || 0, k = t.date.slice(0, 7);
    if (mo[k]) { mo[k][t.dir === 'ret' ? 'ret' : t.dir === 'chain' ? 'chain' : 'out'] += m_; mo[k].amt += c.amt || 0; }
    if (!from || t.date >= from) { dst[t.dest] = (dst[t.dest] || 0) + m_; const v = t.vehicle || ST.meta.defaultVehicle; veh[v] = (veh[v] || 0) + m_; }
  }
  const ms = [{ name: 'Outbound', color: 'var(--c1)', vals: keys.map(k => mo[k].out) }, { name: 'Return', color: 'var(--c2)', vals: keys.map(k => mo[k].ret) }, { name: 'Between destinations', color: 'var(--c3)', vals: keys.map(k => mo[k].chain) }];
  const as = [{ name: 'Estimated reimbursement', color: 'var(--c1)', vals: keys.map(k => mo[k].amt) }];
  const f1 = n => n >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10), fu = n => '$' + (n >= 100 ? Math.round(n) : Math.round(n * 100) / 100);
  const dItems = Object.entries(dst).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ label: D(id).name, v })), vItems = Object.entries(veh).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ label: VN(id), v }));
  const appr = ST.trips.filter(t => t.status === 'confirmed').reduce((a, t) => a + (calc(t, S).amt || 0), 0), R_ = ST.reports, sum = f => R_.filter(f).reduce((a, r) => a + (r.total || 0), 0);
  const pipe = [{ label: 'Approved, not in a report', v: appr, c: 'var(--c3)' }, { label: 'In a report, not submitted', v: sum(r => !r.submitted), c: 'var(--dim)' }, { label: 'Submitted, awaiting payment', v: sum(r => r.submitted && !r.paid), c: 'var(--c2)' }, { label: 'Paid', v: sum(r => r.paid), c: 'var(--c1)' }];
  const tbl = (hd, rows) => `<details><summary>Show as a table</summary><div class=scroll tabindex=0 role=region aria-label="The numbers as a table"><table><tr>${hd.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div></details>`;
  const any = L.length > 0;
  return `<h1>Charts</h1><div class=row><button data-act=go data-id=home>Back to Home</button><label>Range for the lists below<select data-f=crange><option value=12m ${rg === '12m' ? 'selected' : ''}>Last 12 months</option><option value=year ${rg === 'year' ? 'selected' : ''}>This year</option><option value=all ${rg === 'all' ? 'selected' : ''}>All time</option></select></label></div>
 ${any ? '' : '<p class=dim>Charts use approved and reported legs. Approve some trips and they will appear here. All amounts are estimates.</p>'}
 <div class=card><h2>Miles per month</h2>${colChart(keys, ms, f1, 'Business miles per month for the last 12 months, split into outbound, return and between destinations')}${legendOf(ms)}${tbl(['Month', 'Outbound', 'Return', 'Between', 'Total'], keys.map(k => [k, f1(mo[k].out), f1(mo[k].ret), f1(mo[k].chain), f1(mo[k].out + mo[k].ret + mo[k].chain)]))}</div>
 <div class=card><h2>Estimated reimbursement per month</h2>${colChart(keys, as, fu, 'Estimated reimbursement in dollars per month for the last 12 months')}${tbl(['Month', 'Estimate'], keys.map(k => [k, usd(mo[k].amt)]))}</div>
 <div class=card><h2>Miles by destination</h2>${hbars(dItems, f1)}</div>
 ${ST.meta.vehicles.length > 1 || vItems.length > 1 ? `<div class=card><h2>Miles by vehicle</h2>${hbars(vItems, f1)}</div>` : ''}
 <div class=card><h2>Where the money stands</h2><small>Estimates, from approved legs and your reports.</small>${hbars(pipe, fu)}</div>`;
}

/* ---------- the picture for feedback ----------
   The app's own words that never change. Only these show in the picture, and only these name a window in feedback. Everything else is covered,
   so a new heading or button is covered until it's added here. Never add a place, a customer, a date, miles, money or anything a person typed. */
const FIXED = new Set(['Home', 'Places', 'Trips', 'Reports', 'Charts', 'Settings', 'Instructions', 'Trip review', 'Create report', 'More', 'Help', 'Approve', 'Exclude', 'Reopen', 'Delete', 'Different place?', 'Verify on Google Maps', 'See it on Google Maps', 'Open in Google Maps', 'Use newer data', 'Keep existing', 'Use Timeline value and review again', 'Keep my approved value', 'Dismiss', 'Estimate: use outbound miles', 'Vehicle', 'Verified miles', 'Reported miles (adjust)', 'Detour reason', 'Business purpose', 'List', 'Calendar', '+ Add missing drive', '+ Add missing drive on this day', 'Show more', 'Exclude shown', 'Confirm shown', 'Approve eligible shown', 'Today', '‹ Prev', 'Next ›', 'Add a drive that Timeline missed', 'Date', 'Destination', 'Direction', 'Miles driven', 'Left at (optional)', 'Arrived (optional)', 'Starting destination (between-destination drives only)', 'Why is this missing from Timeline? (required)', '+ New destination (enter a name and location)', '+ New destination', 'Add drive', 'Cancel', 'No destinations yet.', '+ Add destination', 'Add a destination', 'Add destination', 'Name', 'Address (optional)', 'Default business purpose', 'Default business purpose (optional)', 'Notes or customer reference', 'Latitude', 'Longitude', 'Merge into another destination', 'Split visits…', 'Set aside (remove approval)', 'Set aside (not approved)', 'Approve destination', 'Address, miles and more', 'Return to review list', 'Show more places', 'Search your places', 'Search your reports', 'Search place, month or date', 'Create new destination', 'Name for the new destination', 'Period preset', 'From', 'To', 'Template', 'Format', 'Save as template', 'Preview the rows', 'Finalize report and download', 'Excel', 'PDF', 'CSV', 'Draft email', 'Back to Home', 'Miles per month', 'Estimated reimbursement per month', 'Miles by destination', 'Miles by vehicle', 'Where the money stands', 'Show as a table', 'Range for the lists below', 'Reminders', 'Remind me in 7 days', 'Back up now', 'Review trips', 'See the steps', 'Open reports', 'Set up the app', 'Finish setting up', 'Start setup', 'Continue setup', 'Hide this', 'Set your home location', 'Confirm your home location', 'Save home', 'Confirm home', 'Use a different location', 'Use my current location', 'Use my current location or another way', 'Paste coordinates from Google Maps', 'Or look up an address in Google Maps', 'Open address in Google Maps', 'Import Timeline', 'Choose Timeline.json', 'Business miles by month', 'View charts', 'Tighter place matching is recommended', 'Use recommended (100 m)', 'Keep my settings', 'Back to Settings', 'Colors and text', 'Home location', 'Vehicles', 'Mileage rates', 'Reimbursement policy', 'Matching and decimals', 'Email draft', 'Backup and restore', 'History and recalculate', 'Reset', 'Home name', 'Save and recalculate legs', 'Vehicle name', 'New vehicle name', 'Make default', 'Remove', 'Add vehicle', 'Starts on', 'Cents per mile', 'Rate type', 'Source or note', 'Add rate', 'Rate schedule used', 'Reimbursement mileage basis', 'What to confirm', 'Remind me to create a report', 'Remind me to import a new Timeline', 'Remind me to back up', 'Phone calendar reminder', 'Repeat', 'Day of month', 'Time', 'Download calendar reminder (.ics)', 'Recipient', 'Your CC', 'Back up now (share or save to Drive or Files)', 'Download complete backup', 'Download encrypted backup', 'Restore backup', 'Export audit history', 'Recalculate legs', 'Clear imported trips only', 'Erase everything and start fresh', 'Quick walkthrough', 'Run setup again', 'Reload', 'Import your Timeline', 'Set your home', 'Name your work places', 'Name your vehicle', 'Choose your mileage rate', 'Any rule for which trips count?', 'Good start', 'You are ready', 'How do I get this file? (Android)', 'Which rate do you get paid?', 'Approve for work', 'Starting on', 'Back', 'Next', 'Skip', 'Done', 'Close', 'Finish later', 'Save and continue', 'Check my trips', 'Month', 'Out', 'Return', 'Estimate', 'Outbound', 'Between', 'Total']);
const wordsOf = e => e.textContent.replace(/\s+/g, ' ').trim();
// Compares whole texts. A field shows its label, but never what is in it. A choice that can be ticked stays covered, because a tick can be private.
function markFixed(root) {
  for (const e of root.querySelectorAll('button,a,h1,h2,h3,legend,summary,th,.ln>span,label.btn')) if (FIXED.has(wordsOf(e))) e.setAttribute('data-safe', '');
  for (const e of root.querySelectorAll('label:not(.btn,:has([type=checkbox],[type=radio]))')) if (FIXED.has([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').replace(/\s+/g, ' ').trim()) && [...e.children].every(c => c.matches('input,select,textarea'))) e.setAttribute('data-safe', '');
}

/* ---------- accessibility: names for unlabeled fields, state for toggle buttons, focus after navigation ---------- */
const FLN = { dq: 'Search your places', rq: 'Search your reports', name: 'Name', purpose: 'Default business purpose (optional)', dname: 'Name', daddr: 'Address (optional)', dpurpose: 'Default business purpose', dnote: 'Notes or customer reference', dmerge: 'Merge into another destination', vname: 'Vehicle name', vnew: 'New vehicle name', rf: 'Starts on', rr: 'Cents per mile', rt: 'Rate type', rn: 'Source or note', nm_name: 'Name', nm_addr: 'Address (optional)', nm_purpose: 'Default business purpose (optional)', sp_name: 'Name for the new destination', sp_purpose: 'Default business purpose (optional)', md_purpose: 'Business purpose', md_why: 'Why is this missing from Timeline? (required)', q: 'Search place, month or date', from: 'From date', to: 'To date', preset: 'Period preset', tpl: 'Report template', fmt: 'Report format', hname: 'Home name', email: 'Recipient email', cc: 'Your CC email', tpurpose: 'Business purpose', tcomment: 'Comments (tolls, parking, circumstances)', tmi: 'Verified miles', tadj: 'Reported miles', dsname: 'Name', hpaste: 'Pasted coordinates', import: 'Choose Timeline file' };
function a11y(root) {
  const m = root || $('#main'); if (!m) return;
  // Every field gets a visible label, not only a placeholder that disappears while typing.
  m.querySelectorAll('input,select,textarea').forEach(el => {
    if (el.type === 'hidden' || el.hasAttribute('aria-label') || el.closest('label') || (el.id && m.querySelector('label[for="' + el.id + '"]'))) return;
    const l = document.createElement('label'); l.textContent = FLN[el.dataset.f || el.dataset.r || el.id] || el.getAttribute('placeholder') || el.dataset.f || el.type;
    el.replaceWith(l); l.append(el);
    if (el.placeholder && el.placeholder === l.textContent) el.removeAttribute('placeholder');
  });
  m.querySelectorAll('th:not([scope])').forEach(t => { t.scope = 'col'; });
  m.querySelectorAll('.tabs button,[data-act=tview]').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false'));
  // "Approve" alone says little to a screen reader, so add which record it belongs to.
  m.querySelectorAll('[data-name]').forEach(c => c.querySelectorAll('button,a').forEach(b => { b.setAttribute('aria-label', (b.getAttribute('aria-label') || b.textContent.trim()) + ', ' + c.dataset.name); }));
  markFixed(m);
  document.querySelectorAll('nav button').forEach(b => { if (b.classList.contains('on')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
}
/* The page is redrawn after every change, so remember where the reader was, what was open and what was half typed. */
const keyOf = e => [e.tagName, e.id, e.dataset.act, e.dataset.f, e.dataset.r, e.dataset.id, e.dataset.s, e.dataset.fmt].join('|');
const boxes = m => [...m.querySelectorAll('article')];
const openKey = d => { const a = d.closest('article'), q = a && a.querySelector('[data-id]'); return (q ? q.dataset.id : '') + '|' + ((d.querySelector('summary') || {}).textContent || '').replace(/\d+/g, ''); };
function remember(m, keepAll) {
  const el = document.activeElement, inM = m.contains(el) && el !== m, dirty = e => 'value' in e && e.type !== 'file' && e.type !== 'checkbox' && (e.tagName === 'SELECT' ? ![...e.options].some(o => o.defaultSelected && o.selected) && e.selectedIndex > 0 : e.value !== e.defaultValue);
  const typed = [...m.querySelectorAll('input,select,textarea')].filter(e => dirty(e) && ((e === el) || (keepAll && !e.dataset.f))).map(e => [keyOf(e) + '#' + (e.closest('[data-i]') || { dataset: {} }).dataset.i, e.value, e === el && !!e.dataset.f]);
  const art = inM && el.closest('article');
  return { key: inM ? keyOf(el) : '', at: art ? boxes(m).indexOf(art) : -1, typed, open: new Set([...m.querySelectorAll('details[open]')].map(openKey)), view: UI.view + (UI.tview || '') + (UI.set || '') };
}
function putBack(m, r) {
  if (r.view !== UI.view + (UI.tview || '') + (UI.set || '') && !/tview/.test(r.key)) return;
  m.querySelectorAll('details').forEach(d => { if (r.open.has(openKey(d))) d.open = true; });
  const all = [...m.querySelectorAll('button,a,input,select,textarea,summary,[tabindex]')];
  for (const [k, v, late] of r.typed) {
    const e = all.find(x => keyOf(x) + '#' + (x.closest('[data-i]') || { dataset: {} }).dataset.i === k); if (!e) continue;
    e.value = v;
    if (late) { let done = false; e.addEventListener('change', () => { done = true; }, { once: true }); e.addEventListener('blur', () => { if (!done && e.isConnected) e.dispatchEvent(new Event('change', { bubbles: true })); }, { once: true }); }
  }
  if (!r.key) return;
  let e = all.find(x => keyOf(x) === r.key && !x.disabled);
  if (!e && r.at >= 0) { const b = boxes(m), n = b[Math.min(r.at, b.length - 1)]; e = n && n.querySelector('[tabindex="-1"]'); }
  e = e || $('#main h1'); if (!e) return;
  if (e.tagName === 'H1') e.tabIndex = -1;
  e.focus({ preventScroll: true });
}
const speak = t => { const e = $('#say'); if (e) { e.textContent = ''; setTimeout(() => { e.textContent = t; }, 60); } };

/* ---------- home and settings ---------- */
/* Tools for choosing home: current location, pasted coordinates, or a Google Maps lookup. Nothing is sent anywhere by the app itself. */
const homeTools = (p = 'h') => `<div class=row><button type=button data-act=hgeo data-p=${p}>Use my current location</button></div><small id=${p}geo></small>
 <label>Paste coordinates from Google Maps<input data-f=hpaste data-p=${p} placeholder="40.6892474, -74.0445404" autocomplete=off></label>
 <label>Or look up an address in Google Maps<input id=${p}addr placeholder="123 Main St, City, State" autocomplete=street-address></label><div class=row><button type=button data-act=haddr data-p=${p}>Open address in Google Maps</button></div>
 <small>To get coordinates for an address: open it in Google Maps, press and hold on the spot (or right-click on a computer), and tap the coordinates shown at the top or in the menu to copy them. Then paste them above. The app does not look up addresses itself, so your address is never sent anywhere.</small>`;
const homeFields = (h, p = 'h') => `<div class=row><label>Latitude<input id=${p}lat value="${h ? h.lat : ''}" inputmode=decimal></label><label>Longitude<input id=${p}lng value="${h ? h.lng : ''}" inputmode=decimal></label></div>`;
const sumLine = sm => sm ? `${sm.segments} segments: ${sm.visits} visits, ${sm.vehicle} car drives${sm.vehicleQuestionable ? ' (' + sm.vehicleQuestionable + ' questionable)' : ''}, ${sm.otherActivity} other activities and ${sm.pathOnly} GPS-only paths not used${sm.skippedTotal ? '; ' + sm.skippedTotal + ' skipped (' + Object.entries(sm.skipped).map(([k, v]) => k + ' ' + v).join(', ') + ')' : ''}.` : '';
function vHome() {
  const M = ST.meta, T_ = ST.trips, act = T_.filter(t => ['suggested', 'review'].includes(t.status)), R = ST.reports;
  const age = M.lastBackup ? Math.floor((Date.now() - Date.parse(M.lastBackup)) / 864e5) : null, imp = ST.imports.filter(i => i.status === 'complete').slice(-1)[0];
  const conf = T_.filter(FL.conflicts).length, ac = cands().length;
  const al = [[ac, ac + ' places in your Timeline await a decision', 'dest', ''], [conf, conf + ' legs have data conflicts', 'trips', 'conflicts'], [act.length, act.length + ' legs awaiting review', 'trips', 'todo'], [act.filter(t => t.conf === 'low').length, act.filter(t => t.conf === 'low').length + ' low-confidence legs', 'trips', 'todo'], [act.filter(t => t.tentative && !t.occurred).length, act.filter(t => t.tentative && !t.occurred).length + ' missing legs, possibly another driver', 'trips', 'tentative'], [act.filter(t => !ruleOk(t)).length, act.filter(t => !ruleOk(t)).length + ' legs need your trip confirmation', 'trips', 'passenger'], [T_.filter(t => t.status === 'confirmed').length, T_.filter(t => t.status === 'confirmed').length + ' approved legs not yet in a report', 'reports', ''], [R.filter(r => !r.submitted).length, R.filter(r => !r.submitted).length + ' reports awaiting submission', 'reports', ''], [R.filter(r => r.submitted && !r.paid).length, R.filter(r => r.submitted && !r.paid).length + ' reports awaiting payment', 'reports', '']]
    .filter(a => a[0]).map(a => `<button class=ln data-act=go data-id=${a[2]} data-x="${a[3]}"><span>${esc(a[1])}</span><small>Open</small></button>`);
  const tight = !M.tightenAsked && (M.clusterM > 150 || M.matchM > 100) ? `<div class=card><h2>Tighter place matching is recommended</h2><small>Your places are grouped within ${M.clusterM} m and matched to destinations within ${M.matchM} m. That is looser than the new recommended 100 m and 100 m, and can merge two different places that are close together. Switching re-matches your visits; approved legs stay approved, and any whose match changes are flagged for you to review.</small><div class=row><button class=pri data-act=tighten>Use recommended (100 m)</button><button data-act=keeploose>Keep my settings</button></div></div>` : '';
  const hc = !M.home ? `<div class=card><h2>Set your home location</h2><small>Mileage is measured from home, so this is needed before trips can be approved. Stand at home and use your current location, or enter it another way below, then tap Save home. (Importing a Timeline file will also suggest a home for you to confirm.)</small>${homeFields(null)}${homeTools()}<button class=pri data-act=hok>Save home</button></div>`
    : !M.homeOk ? `<div class=card><h2>Confirm your home location</h2><small>Detected from your Timeline. Mileage legs are measured from here, and nothing can be approved until you confirm it.</small><a href="${esc(mapUrl(M.home.lat, M.home.lng))}" target=_blank rel=noopener>Open in Google Maps</a>${homeFields(M.home)}<details><summary>Use a different location</summary>${homeTools()}</details><button class=pri data-act=hok>Confirm home</button></div>` : '';
  const mm = {}; for (const t of T_) if (['confirmed', 'reported'].includes(t.status)) { const c = calc(t, {}), k = t.date.slice(0, 7), m = mm[k] = mm[k] || { o: 0, r: 0, a: 0 }; m[t.dir === 'ret' ? 'r' : 'o'] += c.miles || 0; m.a += c.amt || 0; }
  const st = UI.status ? `<div class="card ${UI.status.bad ? 'bad' : ''}" role=status><span>${esc(UI.status.text)}</span><button data-act=dismiss>Dismiss</button></div>` : '';
  return `<h1>Home</h1>${st}${setupCard()}${hc}${remCard()}${tight}<div class=card><div class=nums><div><small>Current rate</small><b>${rateFor(today()) == null ? '—' : (rateFor(today()) * 100).toFixed(1) + '¢'}</b></div>${cnt('Destinations', ST.dests.filter(d => d.status === 'approved').length)}${cnt('Legs on file', T_.length)}</div>${imp ? `<small>Latest import: ${esc(imp.name)}, ${imp.range[0]} to ${imp.range[1]}, ${imp.visits} visits.</small>` : ''}${al.length ? `<div class="lns todo">${al.slice(0, 4).join('')}</div>${al.length > 4 ? `<details><summary>${al.length - 4} more to look at</summary><div class="lns todo">${al.slice(4).join('')}</div></details>` : ''}` : '<small>All caught up.</small>'}</div>
 <div class=card><h2>Import Timeline</h2><small>Export it from your phone, then choose the file. It is read on this device and never sent.</small><label class="btn pri">Choose Timeline.json<input type=file accept=".json,application/json" data-f=import class=sr></label></div>
 ${Object.keys(mm).length ? `<details class=card><summary><b>Business miles by month</b></summary><button data-act=go data-id=charts>View charts</button><div class=scroll tabindex=0 role=region aria-label="Miles by month"><table><tr><th>Month</th><th>Out</th><th>Return</th><th>Estimate</th></tr>${Object.keys(mm).sort().reverse().slice(0, 12).map(k => `<tr><td>${k}</td><td>${mi(mm[k].o)}</td><td>${mi(mm[k].r)}</td><td>${usd(mm[k].a)}</td></tr>`).join('')}</table></div></details>` : ''}
 <details class=card><summary><b>Import history (${ST.imports.length})</b></summary>${ST.imports.slice().reverse().map(i => `<div class=card><b>${esc(i.name)}</b><small>${i.range[0]} to ${i.range[1]}. Imported ${esc(i.at.slice(0, 10))}. ${esc(i.visits)} visits in ${esc(i.outings)} outings.${i.merge ? ' ' + i.merge.added + ' new, ' + i.merge.updated + ' updated, ' + (i.merge.identical + i.merge.ignored) + ' already on file, ' + i.merge.conflicts + ' conflicts.' : ''} ${i.legs ?? 0} new legs.</small><small>${esc(sumLine(i.summary))}</small></div>`).join('') || '<small>No imports yet.</small>'}</details>`;
}
/* Settings: a short list, and each one opens on its own screen. now is the short answer shown beside its name. */
const SETS = { home: ['Home location', () => ST.meta.home ? (ST.meta.homeOk ? 'Set' : 'Needs a check') : 'Not set', 'phone'], cars: ['Vehicles', () => VN()], rates: ['Mileage rates', () => rateFor(today()) == null ? '' : (rateFor(today()) * 100).toFixed(1) + '¢'], policy: ['Reimbursement policy', () => ST.meta.rateType === 'IRS' ? 'IRS rate' : 'Employer rate'], match: ['Matching and decimals', () => ST.meta.matchM + ' m'], remind: ['Reminders', () => ({ monthly: 'Monthly', quarterly: 'Quarterly', off: 'Off' })[RMD().report] || ''], email: ['Email draft', () => ST.meta.email ? 'Set' : ''], backup: ['Backup and restore', () => ST.meta.lastBackup ? fd(ST.meta.lastBackup.slice(0, 10)) : 'Never'], data: ['History and recalculate', () => ''], reset: ['Reset', () => ''] };
async function vSettings() {
  const M = ST.meta, est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null, sel = (f, v, o) => `<select data-f=${f}>${o.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const R = V.RANGES, numIn = k => `<label>${R[k][3]} (${R[k][0]} to ${R[k][1]})<input type=number data-f=${k} value="${M[k]}"></label>`;
  const panel = {
    home: () => `<div class=card>${M.home ? `<input data-f=hname value="${esc(M.home.name)}">${homeFields(M.home)}<details><summary>Use my current location or another way</summary>${homeTools()}</details><button data-act=hok>Save and recalculate legs</button><small>${M.homeOk ? 'Confirmed.' : 'Not confirmed yet.'} If you move home, re-import your Timeline files so outings are regrouped.</small>` : `<small>Not set yet. Stand at home and use your current location, or enter it below.</small>${homeFields(null)}${homeTools()}<button class=pri data-act=hok>Save home</button>`}</div>`,
    cars: () => vVehicles().replace('<h2>Vehicles</h2>', ''),
    rates: () => `<div class=card>${[...M.rates].sort((a, b) => a.from < b.from ? -1 : 1).map(r => `<div class=row><span>${r.from}: ${(r.rate * 100).toFixed(1)}¢ ${esc(r.type)}</span><small>${esc(r.note)}</small><button data-act=rdel data-id="${M.rates.indexOf(r)}">Remove</button></div>`).join('')}
 <div class=row><input type=date id=rf><input type=number step=.01 id=rr placeholder="¢ per mile"><select id=rt><option>IRS</option><option>Employer</option></select><input id=rn placeholder="Source or note"><button data-act=radd>Add rate</button></div><small>Each leg uses the rate in effect on its travel date. Finalized reports keep their own copy, and a rate used by a finalized report cannot be removed. Add a new rate with a later date instead. The IRS rate is a default, not a requirement: add an Employer schedule and select it below if your employer uses a different rate.</small></div>`,
    policy: () => `<div class=card><label>Rate schedule used ${sel('rateType', M.rateType, [['IRS', 'IRS standard rate'], ['Employer', 'Employer-specific rate']])}</label><label>Reimbursement mileage basis ${sel('basis', M.basis, [['actual', 'Actual mileage'], ['shortest', 'Shortest recorded mileage']])}</label>
 <label class=chk><input type=checkbox data-f=ruleon ${ruleOn() ? 'checked' : ''}> Ask me to confirm something on each trip before it can be approved</label>${ruleOn() ? `<label>What to confirm<input data-f=ruletext maxlength=120 value="${esc(ruleText())}"></label>` : ''}<small>Turn this on if your employer or client only pays for certain trips. Turning it off never changes a finalized report.</small></div>`,
    match: () => `<div class=card>${['dec', 'detourPct', 'anomalyPct', 'clusterM', 'matchM', 'legGapMin'].map(numIn).join('')}</div>`,
    remind: () => remSettings().replace('<h2>Reminders</h2>', ''),
    email: () => `<div class=card><label>Recipient<input type=email data-f=email value="${esc(M.email)}"></label><label>Your CC<input type=email data-f=cc value="${esc(M.cc)}"></label><small>Opens your email app with a draft. You attach the report yourself. Sending does not mark anything submitted.</small></div>`,
    backup: () => `<div class=card><small>Last backup: ${M.lastBackup ? M.lastBackup.slice(0, 10) : 'never'}. Data lives only in this browser on this device; clearing browser data erases it.${est ? ' Storage used: ' + (est.usage / 1048576).toFixed(1) + ' MB of ' + (est.quota / 1048576).toFixed(0) + ' MB.' : ''}</small>
 <button class=pri data-act=bknow>Back up now (share or save to Drive or Files)</button><button data-act=backup>Download complete backup</button><button data-act=backupe>Download encrypted backup</button><small>An encrypted backup needs its password to restore; a lost password cannot be recovered. The app itself has no lock, and browser storage is not encrypted.</small><label class=btn>Restore backup<input type=file accept=".json" data-f=restore class=sr></label><small>Restore checks the whole file first, downloads a copy of your current data, then replaces everything in one step.</small></div>`,
    data: () => '<div class=card><small>The audit history lists every change the app has recorded.</small><button data-act=aexp>Export audit history</button><small>Recalculating rebuilds the legs from your saved Timeline data. Approved legs stay approved.</small><button data-act=recalc>Recalculate legs</button></div>',
    reset: () => `<div class=card><small>Both options download a backup first and ask you to type RESET. Restore that backup from this page if you change your mind.</small>
 <button data-act=rst1>Clear imported trips only</button><small>Removes imported Timeline outings, trip legs, manual drives and import history. Keeps your home, approved destinations, vehicles, rates, settings, finalized reports (and the legs inside them).</small>
 <button data-act=rst2 class=danger>Erase everything and start fresh</button><small>Removes all data in this browser, including reports and history, and returns the app to a first launch.</small></div>`
  };
  if (panel[UI.set]) return `<button class=back data-act=set data-id="">Back to Settings</button><h1>${SETS[UI.set][0]}</h1>${panel[UI.set]()}`;
  return `<h1>Settings</h1><div class=lns><button class=ln data-do=look><span>Colors and text</span><small>${LOOKS[L.look]}</small></button>${Object.entries(SETS).map(([k, x]) => `<button class=ln data-act=set data-id=${k}><span>${x[0]}</span><small>${esc(x[1]())}</small></button>`).join('')}</div>`;
}


/* ---------- help for each screen, quick walkthrough and setup wizard ---------- */
const seen = { get: k => { try { return localStorage.getItem('tm.' + k); } catch (e) { return UI['seen_' + k] || null; } }, set: (k, v) => { UI['seen_' + k] = v; try { localStorage.setItem('tm.' + k, v); } catch (e) { /* storage blocked: remembered until the app closes */ } } };
const HELP = {
  home: ['Home', ['<b>Choose Timeline.json</b> imports the file you exported from your phone. Importing the same dates twice never creates duplicates.', 'The list shows what needs you next. Tap <b>Open</b> to go straight there.', '<b>Reminders</b> tell you when it is time to import, back up or make a report. You can hide one for 7 days.', '<b>View charts</b> shows your miles and estimates by month.']],
  dest: ['Places', ['Name the places you drive to for work, then tap <b>Approve destination</b>. Only approved places create trips.', 'Not sure what a place is? <b>Verify on Google Maps</b> shows you.', 'Use <b>Set aside</b> for places that are not work, such as a gas station. You can bring them back later.', '<b>+ Add destination</b> adds a place your Timeline has not found.', '<b>Split visits</b> separates two places that are close together. <b>Merge</b> joins two that are the same.']],
  trips: ['Trips', ['Each drive to or from an approved place is one <b>leg</b>. Check the miles, add a business purpose, then tap <b>Approve</b>.', 'Tap <b>Exclude</b> for a drive that was not for work. You can reopen it later.', 'The buttons across the top choose which legs you see. The number is how many there are.', 'Search by place, month or date. Type <b>December</b>, <b>Dec</b> or <b>December 2026</b>. Tap <b>All</b> to look through every leg.', '<b>Missing leg</b> means your Timeline has no matching drive. Confirm it only if it really happened.', '<b>+ Add missing drive</b> is for a real drive that Timeline did not record.']],
  cal: ['Trips calendar', ['Each day shows its legs and miles. The marks are: … needs review, ✓ approved, ★ reported, ! has a conflict.', 'Tap a day to see and approve its legs below the calendar.', 'Striped days have no Timeline data imported. That does not mean you didn\'t drive.']],
  reports: ['Reports', ['Choose the dates, then check the totals. Only approved legs are included.', 'Pick a template and a format: Excel, PDF or CSV.', '<b>Finalize report and download</b> locks those legs so they can\'t be reported twice.', 'Send the file yourself, then tick <b>Submitted</b>, and <b>Paid</b> when the money arrives.', 'Download any earlier report again under <b>Report history</b>.']],
  charts: ['Charts', ['Charts use approved and reported legs only.', '<b>Show as a table</b> gives the same numbers as text.', 'All amounts are estimates. Your employer or client decides what it pays.']],
  settings: ['Settings', ['<b>Home</b> is where your mileage is measured from.', '<b>Mileage rates</b> are applied by travel date. Add an Employer rate if yours differs from the IRS rate, then select it under <b>Reimbursement policy</b>.', 'You can have the app ask you to confirm something on each trip, for example that a customer was with you.', '<b>Back up</b> regularly. Your data is only on this device.']]
};
const READ = `<button type=button class=rd data-do=read aria-label="Read this aloud">${Kit.icon('aloud')}</button>`;
const PRIVACY = ['Privacy', ['Your Timeline file is read on this device and never sent. Your trips, places and reports are saved only here. There are no accounts, ads or tracking.', 'Tapping a Google Maps link opens that spot in Google Maps, so Google sees which place you looked up.', 'If you send feedback, it includes your stars, your comment, the app’s version and a random number that stays the same for this app on this phone. It doesn’t include your name or email. Leave out addresses and customer names.', 'It can also say which screen and look you were using. You see those words first, and can untick them.', 'A picture of the screen goes only if you tick its box. Places, customers, dates, miles and money in it are covered, and you can see all of it first.', Vote.privacy]];
const TALK = ['Feedback', ['The speech bubble is on every screen and window, also in the walkthrough and setup. Tap a star, or tell us an idea, a problem, a question or a comment.', 'You can send another without starting over, and then go back to where you were.']];
const BACKKEY = ['Your phone’s Back button', ['It closes what’s open. If you typed something that isn’t saved, it asks first.', 'From another screen, it goes to Home. From a screen in Settings, it goes back to Settings.', 'On Home, press it twice to leave the app.']];
const UPDATES = ['Installing and updates', ['<button class="btn" type="button" data-do="install">Put it on your phone</button>', 'When there’s an update, a message says which version you have, which one is ready and the main change. It installs only when you tap Update now, and your data stays as it is.']];
/* ---------- themes, text size, the More menu and sharing ---------- */
const LOOKS = { green: 'Green', ocean: 'Ocean', sunset: 'Sunset', road: 'Road', graphite: 'Graphite', fantastic: 'Fantastic' };
const cleanLook = o => ({ look: Object.hasOwn(LOOKS, o && o.look) ? o.look : 'green', mode: Object.hasOwn(Kit.MODES, o && o.mode) ? o.mode : 'auto', text: Object.hasOwn(Kit.TEXTS, o && o.text) ? o.text : 'normal', contrast: !!(o && o.contrast === true) });
let L = cleanLook(Kit.store.get('look'));
function paint() { const d = document.documentElement.dataset; Object.assign(d, { look: L.look, mode: L.mode, text: L.text, contrast: L.contrast ? 'high' : '' }); Kit.store.set('look', L); const c = document.querySelector('meta[name=theme-color]'); if (c) c.content = getComputedStyle(document.body).backgroundColor; }
Object.assign(Kit.ACTIONS, {
  more: () => { Kit.open('More', `<div class="menu">${Kit.row('gear', 'Settings', 'settings', LOOKS[L.look])}${Kit.row('help', 'Help', 'helpk')}${Kit.row('walk', 'Walkthrough', 'tour')}${Kit.row('share', 'Share this app', 'share')}${Kit.row('talk', 'Feedback and rating', 'feedback')}${Vote.mark(Kit.row('talk', 'Vote on ideas', 'vote'))}${Kit.row('phone', 'Put it on your phone', 'install')}${Kit.row('news', 'What’s new', 'news', APP.version)}${Kit.row('apps', 'More of our apps', 'apps')}${Kit.row('info', 'About this app', 'credits')}</div>`); Kit.allSafe(); },
  settings: () => { Kit.close(); go('settings'); }, tour: () => { Kit.close(); A.tour(); }, setup: () => { Kit.close(); A.setup(); }, helpk: () => A.help(), guide: () => { Kit.close(); go('help'); },
  look: () => { Kit.open('Colors and text', `<form id="lookf" data-saved>${Kit.looks(LOOKS, L.look)}<h3>Light or dark</h3>${Kit.seg('mode', Kit.MODES, L.mode)}<h3>Text size</h3>${Kit.seg('text', Kit.TEXTS, L.text)}${Kit.tick('contrast', L.contrast, 'High contrast')}<p class="soft small">Reports always stay plain. Light or dark: System matches your phone.</p></form>`, 'Done'); Kit.allSafe(); const f = $('#lookf'); f.onsubmit = e => e.preventDefault(); f.onchange = e => { const t = e.target; L[t.name] = t.type === 'checkbox' ? t.checked : t.value; paint(); if (UI.view === 'settings') render(); }; }
});
APP.careful = 'Please leave out addresses and customer names.';
APP.invite = 'Try Timeline Mileage. It turns your Google Maps Timeline into a mileage report.';
APP.thanks = 'With thanks to Google Maps Timeline for travel history, and the IRS for its published mileage rates. This app isn’t connected with Google or the IRS. Read aloud icon by Microsoft, from Fluent System Icons.';
function openSheet(title, html, buttons, plain) { // plain: only the app's own words, so a picture for feedback shows them
  const d = $('#sheet');
  if (!d.open) d.from = document.activeElement;
  Kit.hush(); d.innerHTML = `<div class=dh><h2 id=sheetT tabindex=-1>${title}</h2>${Kit.speech ? READ : ''}${Kit.talkBtn()}</div>${html}<p class=wmsg role=alert></p><div class=wbtn>${buttons}</div>`;
  d.toggleAttribute('data-safe', !!plain); a11y(d); d.scrollTop = 0;
  if (!d.open) d.showModal();
  $('#sheetT').focus();
}
const closeSheet = () => { const d = $('#sheet'); if (d.open) d.close(); };
$('#sheet') && $('#sheet').addEventListener('close', () => { Kit.hush(); const f = $('#sheet').from; if (UI.touring) { seen.set('tour', '1'); UI.touring = false; } UI.wiz = null; render(); const back = f && f.isConnected && f !== document.body ? f : $('#main h1'); if (back) { if (back.tagName === 'H1') back.tabIndex = -1; back.focus({ preventScroll: true }); } });

/* Quick walkthrough: what the app does for you, then the main steps. Nothing is saved from here. */
const TOUR = [
  ['Mileage reports without the logbook', '<p>Timeline Mileage finds your work drives in the location history your phone already keeps.</p><ul class=tips><li>It fills in the dates, places and miles for you.</li><li>It uses the right mileage rate for each date.</li><li>It keeps you from reporting the same trip twice.</li><li>Your location history stays on this device.</li></ul>'],
  ['1. Import your Timeline', '<p>Export the Timeline file from your phone, then choose it on <b>Home</b>. Every month or every quarter works well.</p><p>Importing overlapping dates is safe. Nothing is counted twice.</p>'],
  ['2. Name your work places', '<p><b>Places</b> lists where you stopped. Name and approve the ones you visit for work, and set the rest aside.</p><p>You only do this once for each place.</p>'],
  ['3. Check your trips', '<p><b>Trips</b> shows each drive with its miles. Approve the ones for work and exclude the rest. You can use a list or a calendar.</p>'],
  ['4. Make your report', '<p><b>Reports</b> adds it all up as Excel, PDF or CSV. Send the file yourself, then mark it submitted and paid so you can see what you are still owed.</p><p>Remember to back up. Your data is only on this device.</p>']
];
function tourCard(i) {
  const n = TOUR.length, last = i === n - 1; UI.touring = true;
  openSheet(TOUR[i][0], `<p class=step>Card ${i + 1} of ${n}</p><div class=wbar aria-hidden=true><i style="width:${(i + 1) / n * 100}%"></i></div>${TOUR[i][1]}`,
    `${i ? `<button data-act=tourgo data-id=${i - 1}>Back</button>` : ''}${last ? '' : '<button data-act=closesheet>Skip</button>'}${last ? (setupLeft().length ? '<button data-act=closesheet>Done</button><button class=pri data-act=setup>Set up the app</button>' : '<button class=pri data-act=closesheet>Done</button>') : `<button class=pri data-act=tourgo data-id=${i + 1}>Next</button>`}`, true);
}

/* Setup wizard: every step saves a real setting, and can be skipped, repeated or finished later. */
const hasImport = () => ST.imports.some(i => i.status === 'complete'), hasPlace = () => ST.dests.some(d => d.status === 'approved');
const SETUP = [
  { k: 'import', t: 'Import your Timeline', done: hasImport, html: () => `<p>Choose the <b>Timeline.json</b> file from your phone. The app reads it on this device and does not keep or send it.</p>
<label class="btn pri">Choose Timeline.json<input type=file accept=".json,application/json" data-f=wimport class=sr></label>
<details><summary>How do I get this file? (Android)</summary><ol class=tips><li>Open your phone's <b>Settings</b>.</li><li>Tap <b>Location</b>, <b>Location services</b>, then <b>Timeline</b>.</li><li>Tap <b>Export Timeline data</b>, then <b>Continue</b>.</li><li>Save it to <b>Downloads</b>.</li></ol><p>If Timeline was off, turn it on in Google Maps and come back later. You can skip this for now.</p></details>` },
  { k: 'home', t: 'Set your home', done: () => !!(ST.meta.home && ST.meta.homeOk), save: () => saveHome('w'), html: () => { const h = ST.meta.home; return `<p>${h ? (ST.meta.homeOk ? 'Your home is already set. Change it here if you moved.' : 'The app found this home in your Timeline. Check that it is right.') : 'Mileage is measured from home. If you are there now, use your current location.'}</p>${h ? `<a href="${esc(mapUrl(h.lat, h.lng))}" target=_blank rel=noopener>See it on Google Maps</a>` : ''}
${homeFields(h, 'w')}${h ? `<details><summary>Use a different location</summary>${homeTools('w')}</details>` : homeTools('w')}`; } },
  { k: 'place', t: 'Name your work places', done: hasPlace, html: () => { const c = cands().slice(0, 5), ap = ST.dests.filter(d => d.status === 'approved'); return `<p>Name the places you visit for work. You can do the rest later on the Places screen.</p>${ap.length ? `<p><b>Approved so far:</b> ${ap.map(d => esc(d.name)).join(', ')}</p>` : ''}
${c.map(x => `<fieldset data-name="place ${x.i + 1}"><legend>Place ${x.i + 1}: ${x.n} visit${x.n > 1 ? 's' : ''}, last ${fd(x.last)}</legend><a href="${esc(mapUrl(x.pos[0], x.pos[1], x.pids[0]))}" target=_blank rel=noopener>See it on Google Maps</a><input data-r=name id=wp${x.i} maxlength=80><button data-act=wplace data-id=${x.i}>Approve for work</button></fieldset>`).join('') || (ap.length ? '<p>There are no more places waiting.</p>' : '<p>Your places appear here after you import a Timeline file. Skip this for now, or add one by hand later on Places.</p>')}`; } },
  { k: 'car', t: 'Name your vehicle', done: () => ST.meta.vehicles.length > 1 || ST.meta.vehicles[0].name !== 'My vehicle', html: () => `<p>This name can appear on your reports. Add more vehicles later in Settings.</p><label>Vehicle name<input id=wcar maxlength=60 value="${esc(VN())}"></label>`,
    save: async () => { const M = ST.meta, n = $('#wcar').value.trim(); if (!n) return msg('Type a name for your vehicle.', 1); if (M.vehicles.some(v => v.id !== M.defaultVehicle && v.name.toLowerCase() === n.toLowerCase())) return msg('Another vehicle already has that name.', 1); await setMeta({ vehicles: M.vehicles.map(v => v.id === M.defaultVehicle ? { ...v, name: n } : v) }, 'vehicle renamed'); return true; } },
  { k: 'rate', t: 'Choose your mileage rate', done: () => !!seen.get('rate') || ST.meta.rateType === 'Employer', html: () => { const e = ST.meta.rateType === 'Employer', irs = rateFor(today(), 'IRS'), er = rateFor(today(), 'Employer'), first = ST.trips.map(t => t.date).sort()[0], jan = today().slice(0, 4) + '-01-01'; return `<fieldset><legend>Which rate do you get paid?</legend><label class=chk><input type=radio name=wrate value=IRS ${e ? '' : 'checked'}> IRS standard rate${irs == null ? '' : ' (' + (irs * 100).toFixed(1) + '¢ a mile today)'}</label><label class=chk><input type=radio name=wrate value=Employer ${e ? 'checked' : ''}> My employer has its own rate</label></fieldset>
<div id=wemp class=stack ${e ? '' : 'hidden'}><label>Cents per mile<input id=wcents type=number step=.01 min=0 inputmode=decimal value="${er == null ? '' : rnd(er * 100, 2)}"></label><label>Starting on<input id=wfrom type=date value="${first && first < jan ? first : jan}"></label></div><p><small>The app picks the rate for each trip by its date.</small></p>`; },
    save: async () => {
      const M = ST.meta, own = $('#sheet [name=wrate]:checked').value === 'Employer';
      if (own) {
        const c = parseFloat($('#wcents').value), f = $('#wfrom').value, had = rateFor(today(), 'Employer');
        if (!(c > 0)) return msg('Enter the cents per mile, for example 60.', 1);
        const same = had != null && Math.abs(had - c / 100) < 1e-6;
        if (!same) { const r = { from: f, rate: rnd(c / 100, 5), type: 'Employer', note: 'Added in setup' }, e = V.checkNewRate(r, M.rates); if (e) return msg(e, 1); await setMeta({ rates: M.rates.concat(r), rateType: 'Employer' }, 'employer rate from setup'); } else await setMeta({ rateType: 'Employer' }, 'rateType');
      } else await setMeta({ rateType: 'IRS' }, 'rateType');
      seen.set('rate', '1'); return true;
    } },
  { k: 'rule', t: 'Any rule for which trips count?', done: () => !!seen.get('rule') || !!ST.meta.confirmOn, html: () => `<p>Some employers only pay for certain trips. The app can ask you to confirm that before you approve each one.</p><label class=chk><input type=checkbox id=wrule ${ruleOn() ? 'checked' : ''}> Ask me to confirm this on each trip</label><label>What to confirm<input id=wruletext maxlength=120 value="${esc(ruleText())}"></label>`,
    save: async () => { const on = $('#wrule').checked, t = $('#wruletext').value.trim(); if (on && !t) return msg('Type what you need to confirm, or untick the box.', 1); await setMeta({ confirmOn: on, confirmText: t || CONFIRM_TEXT }, 'trip confirmation rule'); seen.set('rule', '1'); return true; } }
];
const setupLeft = () => SETUP.filter(s => ['import', 'home', 'place'].includes(s.k) && !s.done());
function setupCard() {
  const left = setupLeft(); if (!left.length || seen.get('setup') === 'hide') return '';
  return `<div class=card><h2>${left.length === 3 ? 'Set up the app' : 'Finish setting up'}</h2><p style="margin:0">${left.length === 3 ? 'A few short steps, and you can stop at any time.' : 'Still to do: ' + left.map(s => s.t.toLowerCase()).join(', ') + '.'}</p><div class=row><button class=pri data-act=setup>${left.length === 3 ? 'Start setup' : 'Continue setup'}</button><button data-act=setuphide>Hide this</button></div></div>`;
}
function setupStep(i) {
  const n = SETUP.length; UI.wiz = i;
  if (i >= n) {
    const left = setupLeft(), legs = ST.trips.filter(FL.todo).length;
    return openSheet(left.length ? 'Good start' : 'You are ready', left.length ? `<p>You can finish these any time from Home:</p><ul class=tips>${left.map(s => '<li>' + s.t + '</li>').join('')}</ul>` : `<p>${legs ? legs + ' legs are waiting for you to check.' : 'Your settings are saved.'} After that, make your report and back up.</p>`,
      `<button data-act=setupgo data-id=${n - 1}>Back</button>${legs ? '<button data-act=closesheet>Close</button><button class=pri data-act=go data-id=trips data-x=todo>Check my trips</button>' : '<button class=pri data-act=closesheet>Done</button>'}`);
  }
  const s = SETUP[i], done = s.done();
  openSheet(s.t, `<p class=step>Step ${i + 1} of ${n}${done ? ' (already done)' : ''}</p><div class=wbar aria-hidden=true><i style="width:${(i + 1) / n * 100}%"></i></div><div class=stack>${s.html()}</div>`,
    `${i ? `<button data-act=setupgo data-id=${i - 1}>Back</button>` : ''}<button data-act=closesheet>Finish later</button>${s.save ? `<button data-act=setupgo data-id=${i + 1}>Skip</button><button class=pri data-act=setupsave>Save and continue</button>` : `<button ${done ? 'class=pri' : ''} data-act=setupgo data-id=${i + 1}>${done ? 'Next' : 'Skip'}</button>`}`);
}
const GUIDE = {
  help: () => { const k = UI.view === 'trips' && UI.tview === 'cal' ? 'cal' : HELP[UI.view] ? UI.view : 'home', list = [k, ...Object.keys(HELP).filter(x => x !== k)].map((x, i) => [HELP[x][0] + (i ? '' : ' (this screen)'), HELP[x][1]]).concat([TALK, Vote.topic('Open <b>More</b>, then <b>Vote on ideas</b>.'), PRIVACY, BACKKEY, UPDATES]);
    vHelp(); const more = SECTIONS;
    Kit.help(list, `<div class="two"><button class="btn main" type="button" data-do="tour">Walkthrough</button><button class="btn" type="button" data-do="setup">${setupLeft().length ? 'Set up the app' : 'Setup again'}</button></div>${Kit.row('news', 'Full instructions', 'guide')}`, more); Kit.allSafe(); },
  tour: () => tourCard(0), tourgo: b => tourCard(+b.dataset.id), closesheet: closeSheet,
  setup: () => { if (UI.touring) { seen.set('tour', '1'); UI.touring = false; } const i = SETUP.findIndex(s => !s.done()); setupStep(setupLeft().length && i >= 0 ? i : 0); },
  setupgo: b => setupStep(+b.dataset.id),
  setupsave: async () => { const i = UI.wiz; if (await SETUP[i].save()) { const again = SETUP[i].k === 'home' && UI.needHome && !hasImport(); if (again) UI.needHome = false; setupStep(again ? 0 : i + 1); if (again) $('#sheet .wmsg').textContent = 'Home saved. Now choose your Timeline file again.'; } },
  setuphide: () => { seen.set('setup', 'hide'); render(); speak('Hidden. You can run setup from Help.'); },
  wplace: async b => { const c = cands()[+b.dataset.id], name = $('#wp' + b.dataset.id).value.trim(); if (await addPlace(c, name, '')) { setupStep(UI.wiz); const m = $('#sheet .wmsg'); m.textContent = '"' + name + '" is approved.'; } }
};

/* ---------- full instructions ---------- */
let SECTIONS = []; // the instructions as titles and words, so Help can search them without reading them back from the page
function vHelp() {
  SECTIONS = []; const S = (t, b, open) => { SECTIONS.push([t, [b]]); return `<details class=card ${open ? 'open' : ''}><summary><b>${t}</b></summary>${b}</details>`; };
  return `<h1>Instructions</h1><p class=dim>Everything you need, from turning on Timeline to sending a report. Open a section to read it.</p><div class=row><button data-act=tour>Quick walkthrough</button><button data-act=setup>Run setup again</button></div>
${S('1. What this app does', `<p>Timeline Mileage reads the location history exported from the Google Maps app, finds trips from your home to your approved customer destinations, and prepares a mileage report you can send to your employer or client. It works offline once installed. Your Timeline file is processed on this device and is not uploaded anywhere; only the visits and drives needed to review trips are saved in this browser.</p><p>The dollar amounts are <b>estimates</b> to help you prepare a report. Your employer or client decides what it reimburses.</p><p><b>What counts:</b> only trips to destinations you approved, and only after you approve each trip. If your employer only pays for certain trips, you can also have the app ask you to confirm that on each one (Settings, Reimbursement policy).</p>`, 1)}
${S('2. Turn on Timeline in Google Maps (Android)', `<p>Timeline records where you go only while it is on, and only in the Google Maps <b>app on your phone</b>. Google now stores Timeline on the device, so turn it on and set up its backup <b>before</b> the trips you want to report.</p><ol><li>Open the <b>Google Maps</b> app.</li><li>Tap your <b>profile picture</b> (upper right).</li><li>Tap <b>Your Timeline</b>.</li><li>Tap the <b>three-dot menu</b> or the settings icon (it depends on your Maps version).</li><li>Under Location settings, make sure <b>Location is on</b> and <b>Timeline is on</b>. Turn on whichever is off.</li><li>Check the phone's app permission: <b>Settings, Apps, Maps, Permissions, Location</b>, choose <b>Allow all the time</b> (if offered) and turn on <b>Use precise location</b>. This lets Maps record trips when you are not using the app.</li></ol><p><b>Set up Timeline backup</b> (separate from turning Timeline on):</p><ol><li>In Google Maps, tap your profile picture, then <b>Your Timeline</b>.</li><li>Tap the <b>cloud icon</b> in the upper right.</li><li>Turn on <b>Backup</b>, then tap <b>Turn on</b> to confirm.</li><li>If backup will not turn on, first stop automatic deletion: <b>Your Timeline, three dots, Location &amp; privacy settings, Auto-delete Timeline, Don't auto-delete activity</b>.</li></ol><p><b>Recommended settings:</b> Timeline on, Location on, Precise location on, Location permission "Allow all the time", Timeline backup on, Auto-delete set to "Don't auto-delete", and export to your Downloads folder.</p><small>Backup protects your data in case you change phones. It is not the file this app imports; that comes from Export (next section). On an iPhone the menus differ: open Your Timeline in the Maps app and look for its settings and export option.</small>`)}
${S('3. Export Timeline from your phone (Android)', `<p>Exporting is done from the phone's <b>Settings</b> app, not from inside Google Maps. Export one quarter's worth at a time if you can, to keep the file small.</p><ol><li>Open <b>Settings</b> on the phone.</li><li>Tap <b>Location</b>.</li><li>Tap <b>Location services</b>.</li><li>Tap <b>Timeline</b>.</li><li>Under Timeline, tap <b>Export Timeline data</b>.</li><li>Tap <b>Continue</b>.</li><li>Choose where to save it. <b>Downloads</b> is recommended.</li><li>Tap <b>Save</b>. Android shows <b>Export complete</b> when it is done.</li></ol><p>The file is named <b>Timeline.json</b>. If you export more than once, rename each copy (for example <code>Timeline-2026-Q4.json</code>) so you can tell them apart, then pick it with <b>Choose Timeline.json</b> on the Home tab.</p><small>The file contains your detailed location history. Keep it private and delete it once imported; this app does not keep it. Timeline is a record of where the phone was, so if you left the phone behind or turned Location off, that time will be missing. Use <b>+ Add missing drive</b> for drives it missed.</small>`)}
${S('4. First-time setup in this app', `<ol><li><b>Install the app</b> (optional but recommended). Open <b>More</b>, then <b>Put it on your phone</b>.</li><li>Go to <b>Home</b> and import your first Timeline file (section 5). The app detects your home location from the file.</li><li><b>Set or confirm home.</b> If you have not imported yet, the Home tab asks you to set home: tap <b>Use my current location</b> while you are at home (allow location when your browser asks), or paste coordinates copied from Google Maps, or type an address and tap <b>Open address in Google Maps</b> to find it and copy its coordinates. Then tap <b>Save home</b>. After an import, check the detected location (the link opens it in Google Maps) and tap <b>Confirm home</b>. Nothing can be approved until home is confirmed. You can change home later under Settings.</li><li>Open <b>Settings</b> and check the <b>mileage rates</b> (IRS rates are preloaded by date), the rate schedule (IRS or Employer), the mileage basis (actual or shortest recorded) and the decimal places. Add an Employer rate if your employer uses its own.</li><li>Optionally enter the email recipient and your own address for CC under <b>Email draft</b>.</li></ol>`)}
${S('5. Import a Timeline file', `<ol><li>Go to <b>Home</b>, tap <b>Choose Timeline.json</b> and pick the exported file.</li><li>A progress box appears. You can tap <b>Cancel import</b> at any time; nothing is saved unless the import finishes.</li><li>When it finishes you will see a summary: new outings, outings updated with more complete data, outings already on file, and conflicts to review. Skipped or invalid records are counted in the <b>Import history</b> on Home.</li></ol><p><b>Importing more than once is safe.</b> Re-importing the same file adds nothing, and importing overlapping date ranges merges them without duplicates. If a newer export disagrees with data you already approved, the app keeps your approved data and shows a conflict you can resolve.</p><p><b>If you get an error</b> saying the file is truncated or incomplete, the download did not finish: export it again. A message about an older format means you need the on-device export from the phone app.</p>`)}
${S('6. Approve destinations (Places tab)', `<p>Timeline lists places by coordinates, not names, and the app never sends them to Google, so you name them yourself.</p><ol><li>Open <b>Places</b>. Under <b>Places found in your Timeline</b> the most visited places are listed first.</li><li>Tap <b>Verify on Google Maps</b> to see the place and read its name.</li><li>Type the customer name, optionally a default business purpose, and tap <b>Approve destination</b>. Tap <b>Set aside (not approved)</b> for places like gas stations or your own workplace.</li><li>Approving a destination creates its trip legs for review. You can later rename it, add an address or notes, fix its coordinates, mark favorites, merge duplicates, or remove approval.</li></ol>`)}
${S('6c. Name a place, set it aside, bring it back', `<p>Every place in <b>Places found in your Timeline</b> can be named, even if you do not approve it. Type a name (and use <b>Verify on Google Maps</b> if you are unsure what it is), then choose <b>Approve destination</b> to use it for reimbursement, or <b>Set aside (not approved)</b> to keep it out of your reports. A set-aside place leaves the review list but is kept, with its name, under <b>Set-aside places</b> at the top of Places. Approved destinations can also be set aside with <b>Set aside (remove approval)</b>.</p><p>In <b>Set-aside places</b> you can rename a place, check it on the map, and tap <b>Approve</b> to use it again (its excluded legs are reopened for review), or <b>Return to review list</b> to put it back in the Timeline list (this forgets its name).</p>`)}
${S('6b. Add a destination by hand', `<p>If a place was never found in your Timeline, or you want it set up ahead of time, add it yourself: on <b>Places</b> tap <b>+ Add destination</b> (or tap <b>+ New destination</b> while adding a missing drive). Enter a name, then set the location with <b>Use my current location</b> (while you are there), coordinates pasted from Google Maps, or an address looked up in Google Maps. Optional: an address and a default business purpose for your records.</p><p>The new destination is approved right away. Any Timeline visits within about 25 m of it are matched to it and their legs appear under Trips for review. Drives for it that Timeline missed can be added with <b>+ Add missing drive</b>.</p>`)}
${S('6a. Two places close together', `<p>If you visited a place near an approved destination that is not the same place, split it out so it gets its own name and its own legs.</p><ol><li>On a leg under <b>Trips</b>, tap <b>Different place?</b> (or on <b>Places</b>, open the destination and tap <b>Split visits…</b>).</li><li>Tick the visits that were really the other place. The list shows each visit's date and how far it was from the saved spot; use the map link to check.</li><li>Type the new name and tap <b>Create new destination</b>.</li></ol><p>The app then re-sorts every visit, so each goes to the nearest destination. Legs already made for the moved visits are re-evaluated: unapproved ones disappear and approved ones are reopened for review. Finalized reports never change. Future imports keep sending those visits to the new destination. To undo, use <b>Merge into…</b> on the new destination. If places are still being grouped together, lower <b>Destination match distance</b> in Settings.</p>`)}
${S('7. Review trips (Trips tab)', `<p>Each trip is split into <b>legs</b>, and each leg shows its route (for example <i>Home → Acme</i>, <i>Acme → Home</i>).</p><ul><li><b>Outbound</b>: home to the first approved destination. <b>Return</b>: the last approved destination to home. <b>Between destinations</b>: one approved destination to the next. Between-destination legs are <u>never</u> counted unless you tick the box saying the trip started at the previous destination.</li><li><b>Evidence</b> (tap to expand) shows the drives that make up the leg.</li><li>Confidence is <b>high</b>, <b>medium</b> or <b>low</b>. Low-confidence legs ask you to confirm before approving.</li><li>A <b>tentative</b> leg means the Timeline has no matching drive (for example the customer rode with another driver, or the phone missed it). Tick <b>I confirm this leg actually happened</b> only if it did.</li></ul><p><b>To approve a leg:</b> tick your confirmation box if you use one, check or correct <b>Verified miles</b> if needed, add a <b>Business purpose</b> and comments, then tap <b>Approve</b>. Use <b>Exclude</b> for trips that do not qualify. Each outbound and each return leg is approved separately.</p><p><b>Other controls:</b> <b>Reported miles (adjust)</b> overrides the miles that go on the report while keeping the actual miles on record. <b>Estimate: use outbound miles</b> is available on return legs when no drive was recorded; it is labeled as an estimate. A <b>Detour reason</b> is requested when a trip is much longer than your shortest recorded route to the same place.</p><p><b>Filters</b> across the top: To review, Missing leg, Needs confirmation (if you use one), Conflicts, Approved, Excluded, Reported, Manually verified, All. <b>Search</b> finds a place, a date such as 2026-12-08, or a month: type December, Dec or December 2026. It looks only in the filter you chose, so tap All to look through every leg. <b>Bulk</b> buttons set a purpose, <b>confirm every leg shown</b> (use a filter first, and only if it is true for each one), exclude, or approve many legs at once; bulk approval only applies to high-confidence legs that are confirmed and have no warnings.</p><p><b>Conflicts:</b> an orange box means newer Timeline data differs from what you have. Choose <b>Use newer data</b> or <b>Keep existing</b>, or <b>Use Timeline value / Keep my approved value</b> for a changed mileage.</p>`)}
${S('7a. Add a drive Timeline missed (manual drive)', `<p>If Timeline did not record a real drive, add it yourself so it can still be reviewed and reported.</p><ol><li>On <b>Trips</b>, tap <b>+ Add missing drive</b> (or open the Calendar, tap a day, and use <b>Add missing drive on this day</b>).</li><li>Choose the <b>date</b>, the <b>approved destination</b> and the <b>direction</b>: Outbound (Home to destination), Return (destination to Home), or Between destinations (also pick the starting destination).</li><li>Enter the <b>miles driven</b>. Get this from Google Maps (the route you actually drove) or your odometer, not a guess. Times are optional.</li><li>Pick the <b>vehicle</b>, add the <b>business purpose</b>, and explain <b>why Timeline missed it</b> (required, and saved in the audit history).</li><li>Tap <b>Add drive</b>. It appears as a <b>Manual</b> leg under To review. Approve it like any other leg; your trip confirmation still applies.</li></ol><p>Manual drives are labeled "Manually added" in the Mileage source column of reports, are never overwritten or removed by a later Timeline import, and can be deleted until they are in a finalized report. If a leg for the same date and destination already exists, the app asks you to confirm so you do not enter a drive twice.</p>`)}
${S('7b. Calendar view', `<p>On <b>Trips</b>, tap <b>Calendar</b> to see a month at a time. Each day shows how many legs and miles it has, with a color and a mark for its status: amber … needs review, green ✓ approved, gray ★ already reported, red ! has a conflict. Hatched days have <b>no Timeline data imported</b>, so a blank day there may just mean you have not imported that period or Timeline was off, not that you did not drive.</p><p>Tap a day to see and approve its legs, or to add a missing drive. Use Prev, Next and Today to move between months. The box under the calendar totals the month's approved miles and estimate.</p>`)}
${S('7c. Vehicles', `<p>Add each vehicle you drive under <b>Settings, Vehicles</b>. One is the <b>default</b>. On each leg's card under Trips, choose which vehicle was used (the choice appears once you have more than one vehicle, and for any leg that has one set). Reports show the vehicle in the <b>Vehicle</b> column (included in the Detailed, Audit and Personal Review templates; add it to any other under Columns) and include a <b>Vehicle Summary</b> sheet in Excel. Removing a vehicle moves its legs to the default vehicle; finalized reports keep the name they were created with.</p>`)}
${S('8. Create a report (Reports tab)', `<ol><li>Open <b>Reports</b>. Pick a <b>period preset</b> (this month, last quarter, and so on) or set <b>From</b> and <b>To</b> dates.</li><li>The summary shows approved legs, outbound, return and between-destination miles, and the estimated amount. Legs in the period that are <b>not</b> included (not approved, not confirmed, conflict, or already in an earlier report) are listed under "excluded" with the reason.</li><li>Choose a <b>Template</b> (Standard, Detailed, Audit, Personal Review) and <b>Format</b> (Excel, PDF or CSV). Under <b>Columns</b> you can add or remove columns and <b>Save as template</b>.</li><li>Tick the <b>certification</b> box, then tap <b>Finalize report and download</b>.</li></ol><p><b>Finalizing locks the report.</b> Its legs are marked Reported and cannot be placed in another report, and the rates used are saved with it, so later rate changes never alter it. The report is created all at once or not at all.</p><p>The <b>Report history</b> section lets you download any past report again in Excel, PDF (opens the print dialog, choose Save as PDF) or CSV.</p>`)}
${S('9. Send the report by email', `<ol><li>Enter the recipient and your CC address once under <b>Settings, Email draft</b>.</li><li>In <b>Reports, Report history</b>, tap <b>Draft email</b>. Your email app opens with a subject and message filled in.</li><li><b>Attach the downloaded report yourself</b> (a web page cannot attach files for you), then send.</li><li>Back in the app, tick <b>Submitted</b> on that report. Drafting or sending an email does not mark anything automatically.</li></ol>`)}
${S('10. Track submitted and paid', `<p>In <b>Report history</b>, tick <b>Submitted</b> once you have sent the report, and <b>Paid</b> when reimbursed (Paid requires Submitted). Home shows reminders for reports awaiting submission or payment.</p>`)}
${S('11. Back up and restore your data', `<p>Your data lives only in this browser on this device. Clearing browser data or losing the phone erases it, so back up regularly (the Home screen reminds you).</p><ul><li><b>Settings, Download complete backup</b> saves a file with everything. <b>Download encrypted backup</b> protects it with a password; a lost password cannot be recovered.</li><li><b>Restore backup</b> checks the whole file first. If anything is wrong it is rejected and your data stays unchanged. If it is good, the app downloads a copy of your current data and then replaces everything.</li><li><b>Export audit history</b> saves a record of every change.</li></ul>`)}
${S('11a. Reset and start over', `<p>Under <b>Settings, Reset</b> there are two options, and both download a backup first and ask you to type RESET.</p><ul><li><b>Clear imported trips only</b> removes imported Timeline data, trip legs, manual drives and import history, but keeps your home, destinations, vehicles, rates, settings and finalized reports. Use it if an import went wrong and you want to re-import.</li><li><b>Erase everything</b> removes all data in this browser and returns the app to a first launch.</li></ul><p>To undo, use <b>Restore backup</b> with the file that was downloaded.</p>`)}
${S('11b. Reminders, charts and updates', `<p><b>Reminders.</b> Reminders appear at the top of <b>Home</b> each time you open the app: create your report when a month or quarter ends with legs not yet reported, import a new Timeline when the last one is getting old, back up, and check on reports that are still unpaid after 30 days. Tap <b>Remind me in 7 days</b> to hide one for a week. Choose how often under <b>Settings, Reminders</b>.</p><p>A web app cannot wake your phone by itself. For an alert that arrives even when the app is closed, go to <b>Settings, Reminders, Phone calendar reminder</b>, pick how often, the day and the time, and tap <b>Download calendar reminder</b>. Open the downloaded file and your calendar app will offer to add a repeating event with an alert.</p><p><b>Charts.</b> On <b>Home</b>, tap <b>View charts</b>. You get miles per month (outbound, return and between destinations), estimated reimbursement per month, miles by destination, miles by vehicle (when you have more than one) and where the money stands (approved, in a report, submitted, paid). Each chart can also be shown as a table. They use approved and reported legs, and the amounts are estimates.</p><p><b>Backup.</b> <b>Back up now</b> (on the reminder and in Settings) opens your phone's share sheet so you can send the file straight to Drive, Files or email; on a computer it downloads.</p><p><b>Updates.</b> When a new version is ready, a message at the top shows your version, the new one and the main change. Nothing changes until you tap <b>Update now</b>. To check yourself, open <b>More, What\'s new</b>. The app works offline.</p><p><b>Place matching.</b> If your matching distances are looser than the recommended 100 m, Home offers to tighten them once. You can keep your own values.</p>`)}
${S('12. Troubleshooting', `<ul><li><b>"Confirm your home location first"</b>: use the Confirm home button on Home.</li><li><b>No trips appear</b>: approve destinations on the Places tab first.</li><li><b>A trip is missing a return</b>: look under the <i>Missing leg</i> filter. Confirm it happened or exclude it.</li><li><b>Mileage looks wrong</b>: expand Evidence, compare with Google Maps, and enter <b>Verified miles</b> if needed.</li><li><b>Import takes long or times out</b>: export a shorter date range.</li><li><b>App will not update</b>: close it fully and reopen; if needed, clear the site's cached files (not site data) in the browser.</li><li><b>Moved house?</b> Change home in Settings, then re-import your Timeline files so outings are regrouped.</li></ul>`)}
${S('13. Privacy and limits', `<ul><li>No Google account sign-in, no location lookups and no data sent anywhere. The app only opens Google Maps links when you tap them.</li><li>Browser storage is not encrypted, and the app has no password lock. Protect the device with a screen lock.</li><li>Amounts are estimates, not a guarantee of payment.</li></ul>`)}`;
}

/* ---------- shell ---------- */
const loadFailHtml = () => `<div class="card bad"><b>The app could not load your data.</b><p>${esc(UI.loadError || 'Still starting. If this stays, tap Reload.')}</p><p>Your saved data has not been changed. Try Reload first. If it keeps happening, take a screenshot of this message so the problem can be fixed.</p><small>${esc(navigator.userAgent)}</small><div class=row><button class=pri data-act=reload>Reload</button></div></div>`;
const TITLES = { home: 'Home', trips: 'Trips', dest: 'Places', reports: 'Reports', charts: 'Charts', settings: 'Settings', help: 'Instructions' };
async function render(keepAll) {
  if (!ST.meta) { $('#main').innerHTML = loadFailHtml(); return; }
  const y = scrollY; let h;
  try { h = UI.view === 'home' ? vHome() : UI.view === 'trips' ? vTrips() : UI.view === 'dest' ? vDest() : UI.view === 'reports' ? vReports() : UI.view === 'charts' ? vCharts() : UI.view === 'help' ? vHelp() : await vSettings(); } catch (e) { h = '<p class="msg bad">Display error: ' + esc(e.message) + '</p>'; }
  const m = $('#main'), was = remember(m, keepAll === true);
  m.innerHTML = Kit.speech ? h.replace(/<h1>.*?<\/h1>/, x => `<div class=hd>${x}${READ}</div>`) : h; document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.id === UI.view || (b.dataset.id === 'home' && UI.view === 'charts') || (b.dataset.id === 'more' && ['settings', 'help'].includes(UI.view)))); a11y(); putBack(m, was); scrollTo(0, y);
  document.title = TITLES[UI.view] + ' - Timeline Mileage'; Back.need(depth());
}

/* ---------- the phone's Back button ----------
   Home is the first screen. Settings has screens of its own, and a form opened inside a page counts as one more step. */
const pageForm = () => UI.view === 'trips' && (UI.newDest && UI.newDest.fromDrive ? 'newDest' : UI.adding ? 'adding' : '') || UI.view === 'dest' && (UI.newDest ? 'newDest' : UI.split ? 'split' : '') || '';
const depth = () => (!ST.meta || UI.view === 'home' ? 1 : UI.view === 'settings' && UI.set ? 3 : 2) + (pageForm() ? 1 : 0);
// Typed, but not saved. Fields with data-f save by themselves when someone leaves them, and a search is nothing to lose.
const unsaved = () => [...$('#main').querySelectorAll('input:not([data-f],[type=checkbox],[type=radio],[type=file],[type=search],#icsTime)')].some(e => e.value !== e.defaultValue)
  || UI.view === 'trips' && !!UI.adding && ['mi', 'purpose', 'why', 't0', 't1'].some(k => UI.adding[k]) || !!UI.newDest && ['name', 'address', 'purpose'].some(k => UI.newDest[k]) || UI.view === 'dest' && !!UI.split && UI.split.sel.length > 0;
function goBack() {
  if (!$('#busy').hidden) return true; // an import has its own Cancel button
  if (document.activeElement && $('#main').contains(document.activeElement)) document.activeElement.blur(); // a field that saves by itself does it now
  const form = pageForm(), set = UI.view === 'settings' && UI.set;
  const leave = () => { if (form) { UI[form] = null; render(); } else if (set) A.set({ dataset: { id: '' } }); else go('home'); };
  if (!form && (!ST.meta || UI.view === 'home')) return false;
  if (unsaved()) Back.ask(leave); else leave();
  return true;
}
// A few words about the app for feedback, shown on the form first. Never a place, a trip or money.
APP.context = () => {
  const name = { ...TITLES, settings: 'Settings' + (UI.set && SETS[UI.set] ? ', ' + SETS[UI.set][0] : '') }[UI.view], own = $('#sheet').open, top = $('#ksheet').open ? $('#sheet-title') : own ? $('#sheetT') : null;
  const over = own && UI.touring ? 'Walkthrough' : top ? FIXED.has(wordsOf(top)) ? wordsOf(top) : 'Details' : { adding: 'Adding a drive', newDest: 'Adding a destination', split: 'Splitting a place' }[pageForm()] || (UI.view === 'trips' && UI.tview === 'cal' ? 'Calendar' : '');
  return `Screen: ${ST.meta ? name : 'The app could not open the data'}${over ? ', ' + over : ''}. Theme: ${LOOKS[L.look]}, ${Kit.MODES[L.mode]}. Text: ${Kit.TEXTS[L.text]}.${L.contrast ? ' High contrast.' : ''}`;
};
const go = async (v, f) => { if ($('#sheet').open) { $('#sheet').from = null; $('#sheet').close(); } Kit.hush(); UI.view = v; UI.set = ''; if (f) UI.filter = f; UI.lim = 40; await render(); scrollTo(0, 0); const h = $('#main h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
// Every button and field goes through here. If saving takes a moment, a message covers the screen until it's finished. Nothing is saved without saying so.
const SLOW = { rmake: 'Making the report…', rx: 'Making the file…', backup: 'Making the backup…', backupe: 'Making the backup…', bknow: 'Making the backup…', restore: 'Bringing back the backup…', recalc: 'Recalculating…', aexp: 'Making the file…' };
const SAID = { confirmed: 'Leg approved.', excluded: 'Leg excluded.', suggested: 'Back in your review list.', review: 'Back in your review list.' };
const guard = (fn, name) => async (...a) => {
  const own = !/import$/.test(name || ''); let over = false; UI.wrote = UI.told = false; // an import has its own message
  if (own) setTimeout(() => { if (!over && (SLOW[name] || UI.wrote) && !Working.on) Working.show(SLOW[name] || 'Saving…'); }, 120);
  try { const r = await fn(...a); if (own && UI.wrote && !UI.told && !($('#sheet') && $('#sheet').open)) toast(name === 'st' && SAID[a[0].dataset.s] || 'Saved.'); return r; } catch (e) { toast('Could not save: ' + (e && e.message ? e.message : e) + ' Nothing was changed.', 1); try { render(); } catch (_) { /* ignore */ } } finally { over = true; if (own && Working.on) Working.off(); }
};
async function saveHome(p) {
  const M = ST.meta, la = $('#' + p + 'lat').value.trim(), ln = $('#' + p + 'lng').value.trim(), a = la === '' ? NaN : Number(la), b = ln === '' ? NaN : Number(ln);
  if (!Number.isFinite(a) || a < -90 || a > 90) return msg(la ? 'Latitude must be a number between -90 and 90 (you entered "' + la + '").' : 'Enter your home location first. Use your current location, or paste coordinates.', 1);
  if (!Number.isFinite(b) || b < -180 || b > 180) return msg('Longitude must be a number between -180 and 180 (you entered "' + ln + '").', 1);
  const r = await saveWithRecalc([{ s: 'meta', put: Object.assign({}, M, { home: Object.assign({ name: 'Home' }, M.home, { lat: a, lng: b }), homeOk: true }) }, aud('home', 'settings', 'Home confirmed', M.home && [M.home.lat, M.home.lng], [a, b])]);
  msg('Home saved. ' + (r.stats ? r.stats.created + ' new legs created, ' + r.stats.updated + ' refreshed.' : ''));
  return true;
}
const A = {
  reload: () => location.reload(), // no onclick here: the security policy blocks it
  dundo: async b => { const d = D(b.dataset.id); if (!d || d.status !== 'excluded') return; UI.dismOpen = true; await save([{ s: 'dests', del: d.id }, aud('dest-undismiss', d.id, (d.name || '') + ' returned to the review list', 'excluded', null)]); msg('Returned to the review list below. Name and approve it there.'); },
  dreapp: async b => {
    const d0 = D(b.dataset.id); if (!d0 || d0.status !== 'excluded') return;
    const nm = (b.closest('.card').querySelector('[data-f=dsname]').value || '').trim();
    if (!nm) return msg('Give this place a name before approving it. Use the verify link to read it from Google Maps.', 1);
    if (ST.dests.some(x => x.status === 'approved' && x.name.toLowerCase() === nm.toLowerCase())) return msg('A destination named "' + nm + '" is already approved.', 1);
    const d = Object.assign({}, d0, { name: nm });
    const old = ST.trips.filter(t => t.dest === d.id && t.status === 'excluded');
    if (!confirm('Approve "' + d.name + '"?' + (old.length ? ' ' + old.length + ' of its legs that were excluded will be reopened for review (you can exclude any again).' : ''))) return;
    UI.dismOpen = true;
    const ops = [{ s: 'dests', put: Object.assign({}, d, { status: 'approved', approvedAt: new Date().toISOString() }) }, aud('dest-reapprove', d.id, d.name, 'excluded', 'approved')];
    for (const t of old) ops.push({ s: 'trips', put: Object.assign({}, t, { status: 'review' }) });
    const r = await saveWithRecalc(ops); msg('"' + d.name + '" is approved again.' + (r.stats ? ' ' + (r.stats.created + old.length) + ' legs are ready to review.' : ''));
  },
  dsplit: b => { UI.split = { dest: b.dataset.id, sel: [] }; render(); setTimeout(() => { const f = $('#splitpanel'); if (f) f.scrollIntoView({ block: 'start' }); }, 50); },
  dsplitx: () => { UI.split = null; render(); }, dsplitgo: splitGo,
  dsplitleg: b => { const t = T(b.dataset.id), x = X(t.x); if (!x) return; const sel = []; x.stops.forEach((s, i) => { const m = matchDest(s); if (m && m.id === t.dest) sel.push(stopKey(x, i)); }); UI.split = { dest: t.dest, sel }; UI.view = 'dest'; render(); scrollTo(0, 0); },
  tview: b => { UI.tview = b.dataset.id; render(); },
  adrv: b => { UI.adding = { date: b.dataset.id || UI.day || today() }; render(); setTimeout(() => { const f = $('#addform'); if (f) f.scrollIntoView({ block: 'start' }); }, 50); },
  adrvcancel: () => { UI.adding = null; render(); }, adrvsave: addDrive,
  mdel: async b => { const t = T(b.dataset.id); if (!t || t.status === 'reported') return; if (!confirm('Delete this manually added drive?')) return; await save([{ s: 'trips', del: t.id }, aud('manual-delete', t.id, D(t.dest).name + ' ' + t.date + ' ' + t.manualMi + ' mi', t.status, null)]); render(); },
  cday: b => { UI.day = b.dataset.id; render(); }, cmon: b => { const d = +b.dataset.id, [y, m] = (UI.cal || today().slice(0, 7)).split('-').map(Number), n = d === 0 ? new Date() : new Date(y, m - 1 + d, 1); UI.cal = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0'); UI.day = d === 0 ? today() : null; render(); speak(MON[n.getMonth()] + ' ' + n.getFullYear()); },
  vadd: async () => { const n = $('#vnew').value.trim(), M = ST.meta; if (!n || n.length > 60) return msg('Enter a vehicle name of 1 to 60 characters.', 1); if (M.vehicles.some(v => v.name.toLowerCase() === n.toLowerCase())) return msg('A vehicle with that name already exists.', 1); await setMeta({ vehicles: M.vehicles.concat({ id: uid('v'), name: n }) }, 'vehicle added ' + n); render(); },
  vdef: async b => { await setMeta({ defaultVehicle: b.dataset.id }, 'default vehicle'); render(); },
  vdel: async b => {
    const M = ST.meta, v = M.vehicles.find(x => x.id === b.dataset.id); if (!v || M.vehicles.length < 2 || M.defaultVehicle === v.id) return;
    const aff = ST.trips.filter(t => t.vehicle === v.id), rep = aff.filter(t => t.status === 'reported').length;
    if (!confirm('Remove "' + v.name + '"? ' + aff.length + ' legs will move to the default vehicle.' + (rep ? ' ' + rep + ' are already in finalized reports; those reports keep the vehicle name they were created with.' : ''))) return;
    await save([{ s: 'meta', put: Object.assign({}, M, { vehicles: M.vehicles.filter(x => x.id !== v.id) }) }, ...aff.map(t => ({ s: 'trips', put: Object.assign({}, t, { vehicle: null }) })), aud('vehicle-remove', v.id, v.name)]); render();
  },
  hgeo: b => {
    const p = b.dataset.p || 'h', out = $('#' + p + 'geo'), say = t => { if (out) out.textContent = t; };
    if (!navigator.geolocation) return say('This browser cannot get your location. Paste coordinates instead.');
    say('Getting your location…');
    navigator.geolocation.getCurrentPosition(pos => {
      const la = pos.coords.latitude, ln = pos.coords.longitude;
      if (!validCoord(la, ln)) return say('The location returned was not valid. Try again or paste coordinates.');
      $('#' + p + 'lat').value = rnd(la, 6); $('#' + p + 'lng').value = rnd(ln, 6);
      say('Location found (accuracy about ' + Math.round(pos.coords.accuracy) + ' m). ' + (p === 'h' ? 'Make sure you are at home, then tap Save home.' : p === 'w' ? 'Make sure you are at home, then tap Save and continue.' : 'Make sure you are at the place, then save.') + (pos.coords.accuracy > 100 ? ' The accuracy is low: move outside or retry for a better fix.' : ''));
    }, er => say(er.code === 1 ? 'Location permission was denied. Allow location for this site in your browser settings, or paste coordinates instead.' : er.code === 3 ? 'Timed out getting your location. Try again or paste coordinates.' : 'Your location is not available right now. Paste coordinates instead.'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  },
  haddr: b => { const q = $('#' + (b.dataset.p || 'h') + 'addr').value.trim(); if (!q) return msg('Type an address first.', 1); window.open('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q), '_blank', 'noopener'); },
  dnew: () => { UI.newDest = UI.newDest || {}; render(); setTimeout(() => { const f = $('#newdest'); if (f) f.scrollIntoView({ block: 'start' }); }, 50); },
  dnewx: () => { UI.newDest = null; render(); }, dnewsave: saveNewDest,
  adrvnew: () => { captureAdd(); UI.newDest = { fromDrive: true }; render(); setTimeout(() => { const f = $('#newdest'); if (f) f.scrollIntoView({ block: 'start' }); }, 50); },
  rst1: async () => {
    const keepT = ST.trips.filter(t => t.status === 'reported' || ST.reports.some(r => r.rows.some(w => w.tripId === t.id))), keepX = new Set(keepT.map(t => t.x));
    const dropT = ST.trips.filter(t => !keepT.includes(t)), dropX = ST.exc.filter(x => !keepX.has(x.id));
    if (!confirm('Clear ' + ST.imports.length + ' imports, ' + dropX.length + ' outings and ' + dropT.length + ' trip legs (including manual drives)? ' + keepT.length + ' legs in finalized reports are kept. A backup will be downloaded first.')) return;
    if ((prompt('Type RESET to confirm.') || '').trim() !== 'RESET') return msg('Cancelled. Nothing was changed.');
    await backup(false, 'before-clear-imports');
    await save([...ST.imports.map(i => ({ s: 'imports', del: i.id })), ...dropX.map(x => ({ s: 'exc', del: x.id })), ...dropT.map(t => ({ s: 'trips', del: t.id })), aud('reset-imports', '', 'Cleared ' + ST.imports.length + ' imports, ' + dropX.length + ' outings, ' + dropT.length + ' legs; kept ' + keepT.length + ' reported legs')]);
    UI.status = null; UI.day = null; UI.adding = null; go('home'); msg('Imported trips cleared. Your destinations, vehicles, rates and reports were kept. Import a Timeline file to start again.');
  },
  rst2: async () => {
    if (!confirm('ERASE EVERYTHING in this browser: imports, trips, destinations, reports, settings and history? A backup will be downloaded first.')) return;
    if ((prompt('Type RESET to erase everything.') || '').trim() !== 'RESET') return msg('Cancelled. Nothing was changed.');
    await backup(false, 'before-erase');
    await DB.replaceAll({ meta: [DEF()] });
    for (const n of LIVE) ST[n] = []; ST.meta = DEF(); UI.status = null; UI.day = null; UI.adding = null; UI.cal = null; UI.filter = 'todo'; UI.q = ''; UI.from = ''; UI.to = ''; UI.cols = null; UI.tview = 'list';
    go('home'); msg('Everything was erased. The app is back to a first launch.');
  },
  go: b => go(b.dataset.id, b.dataset.x), filt: b => { UI.filter = b.dataset.id; UI.lim = 40; render(); speak(shown().length + ' legs shown'); }, more: () => { UI.lim += 40; render(); }, morec: () => { UI.cl += 25; render(); }, dismiss: () => { UI.status = null; render(); },
  st: async b => { const t = T(b.dataset.id), s = b.dataset.s; if (s === 'confirmed') await approve(t); else await edit(t, 'trips', 'status', s, 'status'); render(); },
  est: async b => { const t = T(b.dataset.id), o = ST.trips.find(x => x.x === t.x && x.dest === t.dest && x.dir === 'out'), m = o && (o.manualMi ?? o.actualMi); if (m == null) return msg('No outbound mileage to base an estimate on.', 1); await editMany(t, 'trips', { manualMi: rnd(m, 2), est: true }, 'return estimated from outbound'); render(); },
  bpur: () => bulk('pur'), bpass: () => bulk('pass'), bexc: () => bulk('exc'), bapp: () => bulk('app'), dapp, dnot,
  fav: async b => { const d = D(b.dataset.id); await edit(d, 'dests', 'fav', !d.fav); render(); },
  dexcl: async b => {
    const d = D(b.dataset.id); if (!confirm('Set aside "' + d.name + '"? Its unreported legs are excluded. You can approve it again later from Set-aside places.')) return;
    UI.dismOpen = true;
    const ops = [{ s: 'dests', put: Object.assign({}, d, { status: 'excluded', setAsideAt: new Date().toISOString() }) }, aud('dest-unapprove', d.id, d.name)];
    for (const t of ST.trips.filter(t => t.dest === d.id && t.status !== 'reported' && t.status !== 'excluded')) ops.push({ s: 'trips', put: Object.assign({}, t, { status: 'excluded' }) });
    await saveWithRecalc(ops); render();
  },
  hok: () => saveHome('h'),
  recalc: async () => { const r = await saveWithRecalc([aud('recalc', 'settings', 'Manual recalculation')]); msg(r.error || ('Legs recalculated: ' + r.stats.created + ' new, ' + r.stats.updated + ' refreshed, ' + r.stats.conflicts + ' conflicts.'), !!r.error); },
  cnew: async b => { const t = T(b.dataset.id); await editMany(t, 'trips', { actualMi: t.conflict.incoming, conflict: null, status: 'review' }, 'accepted recalculated mileage'); render(); },
  ckeep: async b => { await edit(T(b.dataset.id), 'trips', 'conflict', null, 'kept approved value'); render(); },
  cexc: async b => { await editMany(T(b.dataset.id), 'trips', { conflict: null, status: 'excluded' }, 'excluded orphaned leg'); render(); },
  ocadopt: b => resolveOuting(b.dataset.id, true), ockeep: b => resolveOuting(b.dataset.id, false),
  rmake: mkReport, rx: async b => { await exportReport(ST.reports.find(r => r.id === b.dataset.id), b.dataset.fmt); },
  rmail: b => { const r = ST.reports.find(x => x.id === b.dataset.id), M = ST.meta; location.href = 'mailto:' + encodeURIComponent(M.email) + '?' + (M.cc ? 'cc=' + encodeURIComponent(M.cc) + '&' : '') + 'subject=' + encodeURIComponent('Mileage reimbursement ' + r.from + ' to ' + r.to) + '&body=' + encodeURIComponent('Mileage report for ' + r.from + ' to ' + r.to + ': ' + r.miles + ' miles, estimated ' + usd(r.total) + '. Report attached.\n\n(Attach the downloaded report. Mark it Submitted in the app after you send it.)'); },
  tsave: async () => { const n = prompt('Template name'); if (!n) return; await setMeta({ templates: Object.assign({}, ST.meta.templates, { [n]: cols() }) }, 'template saved'); UI.tpl = n; UI.cols = null; render(); },
  radd: async () => {
    const f = $('#rf').value, c = parseFloat($('#rr').value), M = ST.meta, r = { from: f, rate: isNaN(c) ? NaN : rnd(c / 100, 5), type: $('#rt').value, note: $('#rn').value.trim() };
    const e = V.checkNewRate(r, M.rates); if (e) return msg(e, 1);
    await setMeta({ rates: M.rates.concat(r) }, 'rate added ' + f + ' ' + c + 'c ' + r.type); render();
  },
  rdel: async b => {
    const M = ST.meta, r = M.rates[+b.dataset.id], use = V.rateInUse(r, M.rates, ST.reports);
    if (use) return msg('This rate is used by the finalized report "' + use.name + '" and cannot be removed. Add a new rate with a later effective date instead.', 1);
    if (!confirm('Remove this rate? Unreported legs will be recalculated.')) return;
    await setMeta({ rates: M.rates.filter((_, i) => i !== +b.dataset.id) }, 'rate removed ' + r.from + ' ' + r.rate); render();
  },
  snz: async b => { const R = RMD(); await save([{ s: 'meta', put: Object.assign({}, ST.meta, { remind: Object.assign({}, R, { snooze: Object.assign({}, R.snooze, { [b.dataset.id]: addDays(today(), 7) }) }) }) }]); msg('Okay, I will remind you again in 7 days.'); },
  tighten: async () => { const M = ST.meta, r = await saveWithRecalc([{ s: 'meta', put: Object.assign({}, M, { clusterM: Math.min(M.clusterM, 100), matchM: Math.min(M.matchM, 100), tightenAsked: true }) }, aud('settings', 'settings', 'Tighter place matching adopted', [M.clusterM, M.matchM], [Math.min(M.clusterM, 100), Math.min(M.matchM, 100)])]); msg('Place matching tightened to 100 m.' + (r.stats ? ' ' + r.stats.updated + ' legs refreshed, ' + r.stats.conflicts + ' flagged for review.' : '')); },
  keeploose: async () => { await save([{ s: 'meta', put: Object.assign({}, ST.meta, { tightenAsked: true }) }]); msg('Okay, your matching settings are unchanged. You can change them any time in Settings.'); },
  ics: () => { const f = $('#icsFreq').value, d = +$('#icsDay').value, t = $('#icsTime').value || '09:00'; if (!(d >= 1 && d <= 28)) return msg('Pick a day from 1 to 28.', 1); dl('timeline-mileage-reminder.ics', icsText(f, d, t), 'text/calendar'); msg('Calendar reminder downloaded. Open it to add it to your calendar.'); },
  set: async b => { UI.set = b.dataset.id; await render(); scrollTo(0, 0); const h = $('#main h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); },
  ...GUIDE,
  backup: () => backup(), backupe: () => backup(1), bknow: () => backup(false, null, true), aexp: async () => dl('audit-history-' + today() + '.json', JSON.stringify(await DB.all('audit'), null, 1), 'application/json')
};
const TF = (f, k, d) => async e => { await edit(T(e.dataset.id), 'trips', f, k(e), d); render(); };
const num_ = e => e.value === '' ? null : +e.value;
const nonNeg = (e, label) => { const v = num_(e); if (v != null && (!Number.isFinite(v) || v < 0)) { msg(label + ' must be a number of at least 0.', 1); return false; } return true; };
const H = {
  remrep: e => setRem({ report: e.value }), remimp: e => setRem({ imp: e.value }), rembak: e => setRem({ backup: Number(e.value) }), crange: e => { UI.crange = e.value; render(); },
  import: e => e.files[0] && doImport(e.files[0]),
  wimport: async e => { const f = e.files[0]; if (!f) return; $('#sheet').close(); await doImport(f); const st = UI.status; go('home'); setupStep(UI.needHome || (hasImport() && !(st && st.bad)) ? 1 : 0); if (st) { const m = $('#sheet .wmsg'); m.textContent = st.bad || !hasImport() ? st.text : 'Import finished. ' + cands().length + ' places are ready to name in the next step.'; m.classList.toggle('bad', st.bad); } }, restore: e => e.files[0] && restore(e.files[0]),
  dname: async e => { if (!e.value.trim()) { msg('A destination needs a name.', 1); return; } await edit(D(e.dataset.id), 'dests', 'name', e.value.trim(), 'destination name'); render(); },
  daddr: e => edit(D(e.dataset.id), 'dests', 'address', e.value.trim(), 'address'), dpurpose: e => edit(D(e.dataset.id), 'dests', 'purpose', e.value.trim(), 'default purpose'), dnote: e => edit(D(e.dataset.id), 'dests', 'note', e.value.trim(), 'notes'),
  dmerge: e => dmerge(e.dataset.id, e.value), dlat: dcoord, dlng: dcoord,
  hpaste: e => { const p = e.dataset.p || 'h', c = ll(e.value); if (!c) { msg('Could not read those coordinates. Paste them as "latitude, longitude", for example 40.689247, -74.044540.', 1); return; } $('#' + p + 'lat').value = c[0]; $('#' + p + 'lng').value = c[1]; e.value = ''; const o = $('#' + p + 'geo'); if (o) o.textContent = 'Coordinates entered. Review them, then save.'; },
  mddest: e => { if (e.value === '__new') { captureAdd(); if (UI.adding) UI.adding.dest = ''; UI.newDest = { fromDrive: true }; render(); setTimeout(() => { const f = $('#newdest'); if (f) f.scrollIntoView({ block: 'start' }); }, 50); } },
  dsname: async e => { const d = D(e.dataset.id), n = e.value.trim().slice(0, 80); await edit(d, 'dests', 'name', n || PLACEHOLDER, 'set-aside place name'); UI.dismOpen = true; render(); },
  splitsel: e => { const s = new Set(UI.split.sel); e.checked ? s.add(e.dataset.id) : s.delete(e.dataset.id); UI.split.sel = [...s]; },
  tveh: TF('vehicle', e => e.value || null, 'vehicle'),
  vname: async e => { const n = e.value.trim(); if (!n || n.length > 60 || ST.meta.vehicles.some(v => v.id !== e.dataset.id && v.name.toLowerCase() === n.toLowerCase())) { msg('Vehicle names must be 1 to 60 characters and unique.', 1); return; } await setMeta({ vehicles: ST.meta.vehicles.map(v => v.id === e.dataset.id ? { ...v, name: n } : v) }, 'vehicle renamed'); render(); },
  pass: TF('pass', e => e.checked, 'trip confirmation'),
  occ: async e => { await editMany(T(e.dataset.id), 'trips', { occurred: e.checked, status: 'review' }, 'leg occurrence confirmed'); render(); },
  chainok: TF('chainOk', e => e.checked, 'between-destination trip confirmed'),
  tmi: async e => { if (!nonNeg(e, 'Verified miles')) return; await editMany(T(e.dataset.id), 'trips', { manualMi: num_(e), est: false }, 'verified miles'); render(); },
  tadj: async e => { if (!nonNeg(e, 'Reported miles')) return; await edit(T(e.dataset.id), 'trips', 'adjMi', num_(e), 'reported miles'); render(); },
  dwhy: TF('dwhy', e => e.value, 'detour reason'),
  tpurpose: e => edit(T(e.dataset.id), 'trips', 'purpose', e.value.trim(), 'trip purpose'), tcomment: e => edit(T(e.dataset.id), 'trips', 'comment', e.value.trim(), 'comment'),
  dq: e => { if (UI.dq !== e.value) { UI.dq = e.value; render(); } }, rq: e => { if (UI.rq !== e.value) { UI.rq = e.value; render(); } },
  q: e => { if (UI.q === e.value) return; /* already shown while typing, so a tap elsewhere isn't lost */ UI.q = e.value; UI.lim = 40; render(); speak(shown().length + ' legs shown'); }, from: e => { UI.from = e.value; render(); }, to: e => { UI.to = e.value; render(); }, preset: e => { period(e.value); render(); },
  tpl: e => { UI.tpl = e.value; UI.cols = ST.meta.templates[e.value] || null; render(); }, fmt: e => { UI.fmt = e.value; },
  col: e => { const s = new Set(cols()); e.checked ? s.add(e.dataset.id) : s.delete(e.dataset.id); UI.cols = [...s]; render(); },
  rsub: async e => { const r = ST.reports.find(x => x.id === e.dataset.id); if (e.checked && !confirm('Record this report as submitted?')) { e.checked = false; return; } await edit(r, 'reports', 'submitted', e.checked, 'submitted status'); render(); },
  rpaid: async e => { const r = ST.reports.find(x => x.id === e.dataset.id); if (e.checked && !r.submitted) { e.checked = false; return msg('Mark it submitted first.', 1); } await edit(r, 'reports', 'paid', e.checked, 'paid status'); render(); },
  ruleon: async e => { await setMeta({ confirmOn: e.checked }, 'trip confirmation rule'); render(); },
  ruletext: async e => { const v = e.value.trim(); if (!v) { msg('Type what you need to confirm, or untick the box above.', 1); return; } await setMeta({ confirmText: v }, 'trip confirmation wording'); render(); },
  hname: async e => { await setMeta({ home: Object.assign({}, ST.meta.home, { name: e.value }) }, 'home name'); },
  email: e => setMeta({ email: e.value.trim() }, 'email'), cc: e => setMeta({ cc: e.value.trim() }, 'cc')
};
for (const k of ['basis', 'rateType']) H[k] = async e => { await setMeta({ [k]: e.value }, k); render(); };
for (const k of Object.keys(V.RANGES)) H[k] = async e => { const er = V.checkSetting(k, e.value); if (er) { msg(er, 1); return; } await setMeta({ [k]: Number(e.value) }, k); render(); };
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && A[b.dataset.act] && !b.disabled) guard(A[b.dataset.act], b.dataset.act)(b); });
// Searches follow along while typing.
let findT = 0; document.addEventListener('input', e => { const f = e.target.dataset && e.target.dataset.f; if (!['q', 'dq', 'rq'].includes(f)) return; UI[f] = e.target.value; UI.lim = 40; clearTimeout(findT); findT = setTimeout(async () => { await render(); const n = $('#main [data-f=' + f + ']'); if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(n.value.length, n.value.length); } catch (x) { /* fine */ } speak(f === 'q' ? shown().length + ' legs shown' : $('#main').querySelectorAll('article').length + ' shown'); } }, 250); });
document.addEventListener('change', e => { if (e.target.name === 'wrate') $('#wemp').hidden = e.target.value !== 'Employer'; const f = e.target.dataset && e.target.dataset.f; if (f && H[f]) guard(H[f], f)(e.target); });
if (typeof document !== 'undefined' && document.getElementById) {
  (async () => {
    try {
      $('#busyX').onclick = () => UI.cancel && UI.cancel();
      paint(); Back.start({ back: goBack, depth }); await load(); render();
      const nav = $('nav'), fit = () => document.documentElement.style.setProperty('--nav', nav.offsetHeight + 'px'); new ResizeObserver(fit).observe(nav); fit();
      if (!seen.get('tour')) A.tour();
Kit.startUpdates(seen.get('tour') ? '17.0.0' : null);
    } catch (e) { UI.loadError = (e && e.name && e.name !== 'Error' ? e.name + ': ' : '') + (e && e.message || 'Storage is unavailable in this browser. Private browsing blocks it.'); $('#main').innerHTML = loadFailHtml(); }
  })();
}
