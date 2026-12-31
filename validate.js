/* Validation and schema-upgrade helpers. Pure functions; loaded as a classic script (TMValid) and as a Node module. */
(function (root) {
  'use strict';
  const P = (typeof module !== 'undefined' && module.exports) ? require('./parser.js') : root;
  const { validCoord } = P;
  const SCHEMA = 3;
  const STORES = ['imports', 'dests', 'exc', 'trips', 'reports', 'audit', 'meta', 'legacy'];
  const TRIP_STATUS = ['suggested', 'review', 'confirmed', 'excluded', 'reported'];
  const DEST_STATUS = ['approved', 'excluded', 'merged'];
  const DIRS = ['out', 'ret', 'chain'];
  const RATE_TYPES = ['IRS', 'Employer'];

  const isStr = v => typeof v === 'string' && v.length > 0;
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const numOrNull = v => v == null || (isNum(v) && v >= 0);
  function validDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }

  /* ---------- settings and rates (P2-1) ---------- */
  const RANGES = { dec: [0, 4, true, 'Decimal places'], detourPct: [0, 500, false, 'Detour warning %'], anomalyPct: [0, 500, false, 'Average-difference warning %'],
    clusterM: [10, 5000, false, 'Grouping distance (m)'], matchM: [10, 2000, false, 'Destination match distance (m)'], legGapMin: [5, 720, false, 'Visit-to-drive gap (min)'] };
  /* returns an error message, or null when the value is acceptable */
  function checkSetting(name, v) {
    const r = RANGES[name];
    if (!r) return null;
    if (typeof v === 'string' && v.trim() === '') return r[3] + ' is required.';
    const n = typeof v === 'string' ? Number(v) : v;
    if (!isNum(n)) return r[3] + ' must be a number.';
    if (r[2] && !Number.isInteger(n)) return r[3] + ' must be a whole number.';
    if (n < r[0] || n > r[1]) return r[3] + ' must be between ' + r[0] + ' and ' + r[1] + '.';
    return null;
  }
  function checkRate(r) {
    if (!r || typeof r !== 'object') return 'Rate entry is malformed.';
    if (!validDate(r.from)) return 'Effective date "' + (r && r.from) + '" is not a valid date (use YYYY-MM-DD).';
    if (!isNum(r.rate) || r.rate < 0) return 'Rate must be a number of at least 0.';
    if (r.rate > 5) return 'Rate of $' + r.rate + ' per mile is outside the sensible range (enter cents per mile, for example 72.5).';
    if (!RATE_TYPES.includes(r.type)) return 'Rate type must be IRS or Employer.';
    return null;
  }
  /* validates one candidate against an existing schedule, rejecting duplicate effective dates per type */
  function checkNewRate(r, list) {
    const e = checkRate(r);
    if (e) return e;
    if (list.some(x => x.type === r.type && x.from === r.from)) return 'A ' + r.type + ' rate effective ' + r.from + ' already exists. Add a rate with a different date instead.';
    return null;
  }
  function checkRates(list) {
    const errs = [];
    if (!Array.isArray(list)) return ['Rate schedule is missing.'];
    const seen = new Set();
    list.forEach((r, i) => {
      const e = checkRate(r);
      if (e) errs.push('rates[' + i + ']: ' + e);
      else { const k = r.type + '|' + r.from; if (seen.has(k)) errs.push('rates[' + i + ']: duplicate ' + r.type + ' rate for ' + r.from); seen.add(k); }
    });
    return errs;
  }
  /* is this rate entry the one in force for any row of a finalized report? */
  function rateInUse(rate, rates, reports) {
    const same = rates.filter(r => r.type === rate.type).sort((a, b) => (a.from < b.from ? -1 : 1));
    const i = same.findIndex(r => r.from === rate.from);
    const next = i >= 0 && i + 1 < same.length ? same[i + 1].from : '9999-12-31';
    return reports.find(rp => rp.rateType === rate.type && rp.rows.some(w => w.date >= rate.from && w.date < next)) || null;
  }
  function validateSettings(m) {
    const errs = [];
    if (!m || m.id !== 'settings') return ['Settings record is missing.'];
    if (m.home != null && !(m.home && validCoord(m.home.lat, m.home.lng))) errs.push('Home coordinates are invalid.');
    for (const k of Object.keys(RANGES)) { const e = checkSetting(k, m[k]); if (e) errs.push(e); }
    if (!['actual', 'shortest'].includes(m.basis)) errs.push('Mileage basis is invalid.');
    if (!RATE_TYPES.includes(m.rateType)) errs.push('Rate schedule selection is invalid.');
    if (m.vehicles != null) {
      if (!Array.isArray(m.vehicles) || !m.vehicles.length) errs.push('Vehicle list is invalid.');
      else {
        const seen = new Set();
        m.vehicles.forEach(x => { if (!x || typeof x.id !== 'string' || !x.id || typeof x.name !== 'string' || !x.name.trim() || x.name.length > 60) errs.push('A vehicle has an invalid name or id.'); else if (seen.has(x.id)) errs.push('Duplicate vehicle id ' + x.id + '.'); else seen.add(x.id); });
        if (m.defaultVehicle != null && !seen.has(m.defaultVehicle)) errs.push('The default vehicle does not exist.');
      }
    }
    return errs.concat(checkRates(m.rates));
  }

  /* ---------- backup validation (P1-4) ---------- */
  function validateBackup(o) {
    const errs = [];
    const E = m => { if (errs.length < 30) errs.push(m); };
    if (!o || typeof o !== 'object') return { errors: ['The file is not a backup.'], counts: {} };
    if (o.app !== 'timeline-mileage') return { errors: ['This is not a Timeline Mileage backup.'], counts: {} };
    if (![2, 3].includes(o.v)) return { errors: ['Backup version ' + o.v + ' is not supported by this version of the app.'], counts: {} };
    for (const n of STORES.filter(s => s !== 'legacy')) if (!Array.isArray(o[n])) E('Section "' + n + '" is missing or not a list.');
    if (errs.length) return { errors: errs, counts: {} };
    const ids = {};
    for (const n of STORES) {
      ids[n] = new Set();
      (o[n] || []).forEach((r, i) => {
        if (!r || typeof r !== 'object' || !isStr(r.id)) return E(n + '[' + i + ']: record has no id.');
        if (ids[n].has(r.id)) return E(n + '[' + i + ']: duplicate id ' + r.id + '.');
        ids[n].add(r.id);
      });
    }
    (o.imports || []).forEach((r, i) => {
      if (!isStr(r.name)) E('imports[' + i + ']: missing file name.');
      if (!Array.isArray(r.range) || !validDate(r.range[0]) || !validDate(r.range[1])) E('imports[' + i + ']: invalid date range.');
    });
    o.dests.forEach((d, i) => {
      const w = 'dests[' + i + '] ' + d.id;
      if (typeof d.name !== 'string') E(w + ': name is missing.');
      if (!validCoord(d.lat, d.lng)) E(w + ': coordinates are invalid.');
      if (!Array.isArray(d.placeIds) || d.placeIds.some(p => typeof p !== 'string')) E(w + ': place IDs are invalid.');
      if (!DEST_STATUS.includes(d.status)) E(w + ': unknown status "' + d.status + '".');
      if (d.pins != null && (!Array.isArray(d.pins) || d.pins.length > 200 || d.pins.some(p => !Array.isArray(p) || !validCoord(p[0], p[1])))) E(w + ': pinned locations are invalid.');
      if (d.status === 'merged' && !ids.dests.has(d.mergedInto)) E(w + ': merged into a destination that is not in the backup.');
    });
    o.exc.forEach((x, i) => {
      const w = 'exc[' + i + '] ' + x.id;
      if (!Array.isArray(x.stops) || !Array.isArray(x.acts)) return E(w + ': stops or drives are missing.');
      if (x.hd != null && !isNum(x.hd)) E(w + ': home departure time is invalid.');
      if (x.ha != null && !(x.ha && isNum(x.ha.t))) E(w + ': home arrival is invalid.');
      x.stops.forEach((s, j) => { if (!s || !isNum(s.t0) || !isNum(s.t1) || s.t1 < s.t0 || !validDate(s.date) || !Array.isArray(s.pos) || !validCoord(s.pos[0], s.pos[1])) E(w + ' stop ' + j + ': invalid time, date or coordinates.'); });
      x.acts.forEach((a, j) => { if (!a || !isNum(a.t0) || !isNum(a.t1) || a.t1 < a.t0 || !isNum(a.m) || a.m < 0 || !Array.isArray(a.s) || !Array.isArray(a.e) || !validCoord(a.s[0], a.s[1]) || !validCoord(a.e[0], a.e[1])) E(w + ' drive ' + j + ': invalid time, distance or coordinates.'); });
    });
    o.trips.forEach((t, i) => {
      const w = 'trips[' + i + '] ' + t.id;
      if (t.manual ? t.x !== 'manual' : (!isStr(t.x) || !ids.exc.has(t.x))) E(w + ': refers to an outing that is not in the backup.');
      { const vs = o.meta[0] && Array.isArray(o.meta[0].vehicles) ? new Set(o.meta[0].vehicles.map(q => q && q.id)) : null; if (t.vehicle != null && vs && !vs.has(t.vehicle)) E(w + ': refers to a vehicle that is not in the backup.'); }
      if (!isStr(t.dest) || !ids.dests.has(t.dest)) E(w + ': refers to a destination that is not in the backup.');
      if (!DIRS.includes(t.dir)) E(w + ': unknown travel direction "' + t.dir + '".');
      if (!validDate(t.date)) E(w + ': invalid date.');
      if (!TRIP_STATUS.includes(t.status)) E(w + ': unknown status "' + t.status + '".');
      for (const f of ['actualMi', 'manualMi', 'adjMi']) if (!numOrNull(t[f])) E(w + ': ' + f + ' is not a valid distance.');
      if (typeof t.pass !== 'boolean') E(w + ': passenger confirmation is missing.');
      if (t.status === 'reported' && !ids.reports.has(t.reportId)) E(w + ': marked reported but its report is not in the backup.');
    });
    const inReport = new Map();
    o.reports.forEach((r, i) => {
      const w = 'reports[' + i + '] ' + r.id;
      if (!isStr(r.name)) E(w + ': missing name.');
      if (!validDate(r.from) || !validDate(r.to)) E(w + ': invalid period.');
      if (!Array.isArray(r.rows)) return E(w + ': rows are missing.');
      for (const f of ['total', 'miles']) if (!isNum(r[f]) || r[f] < 0) E(w + ': ' + f + ' is invalid.');
      if (typeof r.submitted !== 'boolean' || typeof r.paid !== 'boolean') E(w + ': submitted or paid status is missing.');
      checkRates(r.rates).forEach(e => E(w + ': ' + e));
      r.rows.forEach((x, j) => {
        if (!x || !isStr(x.tripId)) return E(w + ' row ' + j + ': no trip reference.');
        if (!ids.trips.has(x.tripId)) E(w + ' row ' + j + ': trip ' + x.tripId + ' is not in the backup.');
        if (!validDate(x.date) || !numOrNull(x.miles) || !numOrNull(x.amt) || !numOrNull(x.rate)) E(w + ' row ' + j + ': invalid date, miles, rate or amount.');
        if (inReport.has(x.tripId)) E(w + ' row ' + j + ': trip ' + x.tripId + ' is also in another report.'); else inReport.set(x.tripId, r.id);
      });
    });
    o.trips.forEach(t => { if (t.status === 'reported' && t.reportId && ids.reports.has(t.reportId) && inReport.get(t.id) !== t.reportId) E('trip ' + t.id + ': marked reported but is not in report ' + t.reportId + '.'); });
    if (o.meta.length !== 1 || o.meta[0].id !== 'settings') E('Settings: expected exactly one settings record.');
    else {
      const m = o.v === 2 ? upgradeMeta(o.meta[0], { legGapMin: 90 }) : o.meta[0]; // version 2 had no gap setting yet
      validateSettings(Object.assign({ dec: 1, detourPct: 15, anomalyPct: 20, clusterM: 500, matchM: 150, legGapMin: 90, basis: 'actual', rateType: 'IRS' }, m)).forEach(e => E('Settings: ' + e));
    }
    const counts = {}; for (const n of STORES) counts[n] = (o[n] || []).length;
    return { errors: errs, counts };
  }

  /* ---------- schema upgrades (P0-3) ---------- */
  function upgradeTrip(t) {
    if (t.key) return t;
    const dir = t.dir || 'out';
    return Object.assign({}, t, { key: (t.x || '') + '|' + t.dest + '|' + dir, role: dir, evidence: t.evidence || null, flags: t.flags || [], chainOk: !!t.chainOk, conflict: t.conflict && t.conflict.kind ? t.conflict : null });
  }
  function upgradeMeta(m, def) {
    return Object.assign({}, def, m, { schema: SCHEMA, needsRebuild: true, rates: Array.isArray(m.rates) ? m.rates : def.rates, legGapMin: m.legGapMin != null ? m.legGapMin : def.legGapMin });
  }
  function upgradeBackup(o, def) {
    if (o.v === SCHEMA) return o;
    return Object.assign({}, o, { v: SCHEMA, trips: o.trips.map(upgradeTrip), meta: o.meta.map(m => upgradeMeta(m, def)), legacy: o.legacy || [] });
  }

  const api = { SCHEMA, STORES, validDate, checkSetting, checkRate, checkNewRate, checkRates, rateInUse, validateSettings, validateBackup, upgradeTrip, upgradeMeta, upgradeBackup, RANGES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TMValid = api;
})(typeof self !== 'undefined' ? self : globalThis);
