/* Timeline import worker and shared coordinate helpers.
   Streams the export (no full parse), classifies every segment explicitly, validates each one,
   keeps only visits and personal-vehicle drives, and groups them into outings that start and end at home. */

/* ---- coordinate and timestamp safeguards (P1-2, P3-2) ---- */
function validCoord(lat, lng) {
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}
const LL_RE = /^\s*(?:geo:)?(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?\s*$/;
/* Returns [lat, lng] or null. Never returns out-of-range or non-finite values. */
function ll(s) {
  if (typeof s !== 'string') return null;
  const m = LL_RE.exec(s);
  if (!m) return null;
  const a = +m[1], b = +m[2];
  return validCoord(a, b) ? [a, b] : null;
}
/* Great-circle distance in meters. Returns Infinity for any invalid input, so every
   "is it near?" test fails safe and every "is it far?" test flags the record. */
function hav(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !validCoord(a[0], a[1]) || !validCoord(b[0], b[1])) return Infinity;
  const r = Math.PI / 180;
  const x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(x)));
}
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
function ts(s) {
  if (typeof s !== 'string' || !TS_RE.test(s)) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/* ---- segment classification (P0-1, P2-3) ----
   Every segment is judged by its own fields. The presence of "timelinePath" (or any other property)
   never causes a segment to be dropped.
   kind: visit | vehicle | other-activity | path | invalid | unknown */
function classify(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { kind: 'invalid', reason: 'not-an-object' };
  const t0 = ts(s.startTime), t1 = ts(s.endTime);
  if (t0 == null || t1 == null) return { kind: 'invalid', reason: 'bad-timestamp' };
  if (t1 < t0) return { kind: 'invalid', reason: 'end-before-start' };
  if (s.visit !== undefined) {
    const v = s.visit;
    if (!v || typeof v !== 'object') return { kind: 'invalid', reason: 'bad-visit' };
    const tc = v.topCandidate;
    const pos = tc && tc.placeLocation && ll(tc.placeLocation.latLng);
    if (!pos) return { kind: 'invalid', reason: 'visit-bad-location' };
    return { kind: 'visit', t0, t1, pos };
  }
  if (s.activity !== undefined) {
    const a = s.activity;
    if (!a || typeof a !== 'object') return { kind: 'invalid', reason: 'bad-activity' };
    const type = a.topCandidate && a.topCandidate.type;
    if (type !== 'IN_PASSENGER_VEHICLE') return { kind: 'other-activity', reason: type || 'no-type' };
    const sp = a.start && ll(a.start.latLng), ep = a.end && ll(a.end.latLng);
    if (!sp || !ep) return { kind: 'invalid', reason: 'vehicle-bad-location' };
    const d = a.distanceMeters;
    if (typeof d !== 'number' || !Number.isFinite(d) || d < 0) return { kind: 'invalid', reason: 'vehicle-bad-distance' };
    if (d === 0) return { kind: 'other-activity', reason: 'zero-distance' };
    const hrs = (t1 - t0) / 36e5, miles = d / 1609.344;
    let q = null;
    if (hrs === 0) q = 'zero duration';
    else if (miles / hrs > 120) q = 'implausible speed';
    else if (miles > 1000) q = 'implausible distance';
    return { kind: 'vehicle', t0, t1, sp, ep, m: d, q };
  }
  if (s.timelinePath !== undefined) return { kind: 'path' };
  return { kind: 'unknown', reason: 'unrecognized-structure' };
}

function newSummary() {
  return { segments: 0, visits: 0, vehicle: 0, vehicleQuestionable: 0, otherActivity: 0, pathOnly: 0, skipped: {}, skippedTotal: 0, warnings: [] };
}
function skip(sm, reason, seg) {
  sm.skipped[reason] = (sm.skipped[reason] || 0) + 1;
  sm.skippedTotal++;
  if (sm.warnings.length < 25) sm.warnings.push({ reason, at: seg && typeof seg.startTime === 'string' ? seg.startTime.slice(0, 16) : '' });
}
/* Turns one raw segment into a normalized record, or counts why it was not used. */
function take(raw, sm, out) {
  sm.segments++;
  const c = classify(raw);
  switch (c.kind) {
    case 'visit': {
      sm.visits++;
      const tc = raw.visit.topCandidate;
      out.push({ kind: 'visit', t0: c.t0, t1: c.t1, date: raw.startTime.slice(0, 10), arrive: raw.startTime.slice(11, 16), depart: raw.endTime.slice(11, 16),
        pos: c.pos, pid: typeof tc.placeId === 'string' ? tc.placeId : '', sem: tc.semanticType || '', prob: Number.isFinite(tc.probability) ? tc.probability : 0 });
      break;
    }
    case 'vehicle': {
      sm.vehicle++;
      if (c.q) { sm.vehicleQuestionable++; skipWarn(sm, 'questionable-drive:' + c.q, raw); }
      out.push({ kind: 'vehicle', t0: c.t0, t1: c.t1, d1: raw.endTime.slice(0, 10), s: c.sp, e: c.ep, m: c.m, q: c.q });
      break;
    }
    case 'other-activity': sm.otherActivity++; break;
    case 'path': sm.pathOnly++; break;
    default: skip(sm, c.reason, raw);
  }
}
function skipWarn(sm, reason, seg) {
  if (sm.warnings.length < 25) sm.warnings.push({ reason, at: seg && typeof seg.startTime === 'string' ? seg.startTime.slice(0, 16) : '' });
}

async function fingerprint(f) {
  const n = Math.min(2097152, f.size), h = await f.slice(0, n).arrayBuffer(), t = await f.slice(Math.max(0, f.size - n)).arrayBuffer();
  const d = await crypto.subtle.digest('SHA-256', await new Blob([h, t, String(f.size)]).arrayBuffer());
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* Streams the file, extracting each element of "semanticSegments" and the "userLocationProfile" object. */
async function scan(file, prog) {
  const recs = [], keys = new Set(), sm = newSummary();
  let profile = null, depth = 0, inStr = false, esc = false, key = '', kb = '', cap = false, capD = 0, capT = '', acc = '', read = 0, lastP = 0;
  const fin = txt => {
    let v;
    try { v = JSON.parse(txt); } catch (e) { if (capT === 'seg') { sm.segments++; skip(sm, 'unparseable-segment', null); } return; }
    if (capT === 'prof') profile = v; else take(v, sm, recs);
  };
  const rd = file.stream().getReader(), dec = new TextDecoder('utf-8', { fatal: true });
  let top = false;
  const proc = c => {
    let st = cap ? 0 : -1;
    for (let i = 0; i < c.length; i++) {
      const ch = c.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (ch === 92) esc = true;
        else if (ch === 34) { inStr = false; if (depth === 1) { key = kb; keys.add(key); } }
        else if (depth === 1) kb += c[i];
        continue;
      }
      if (ch === 34) { inStr = true; if (depth === 1) kb = ''; continue; }
      if (ch === 123 || ch === 91) {
        depth++; if (depth === 1) top = true;
        if (ch === 123 && !cap) {
          if (depth === 3 && key === 'semanticSegments') { cap = true; capD = 3; capT = 'seg'; st = i; }
          else if (depth === 2 && key === 'userLocationProfile') { cap = true; capD = 2; capT = 'prof'; st = i; }
        }
      } else if (ch === 125 || ch === 93) {
        if (cap && ch === 125 && depth === capD) { acc += c.slice(st, i + 1); fin(acc); acc = ''; cap = false; st = -1; }
        depth--;
        if (depth < 0) throw new Error('The file is not valid JSON (unbalanced brackets).');
      }
    }
    if (cap) acc += c.slice(st < 0 ? 0 : st);
  };
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      read += value.length;
      proc(dec.decode(value, { stream: true }));
      if (prog && read - lastP > 1048576) { lastP = read; prog(read / file.size); }
    }
    proc(dec.decode()); // flush any bytes the decoder is still holding (P3-3)
  } catch (e) {
    if (e instanceof TypeError) throw new Error('The file is not valid UTF-8 text, so it cannot be a Timeline export.');
    throw e;
  }
  if (!top) throw new Error('The file is empty or is not a JSON Timeline export.');
  if (inStr || depth !== 0 || cap) throw new Error('The file is truncated or incomplete (it ends in the middle of the data), so nothing was imported. Export the Timeline again and retry.');
  return { recs, keys, profile, depth, summary: sm };
}

/* Groups normalized records into outings: home departure, stops, drives, home arrival. */
function build(recs, home0, prof) {
  const fp = ((prof || {}).frequentPlaces || []).find(p => p && p.label === 'HOME');
  let home = home0 && validCoord(home0[0], home0[1]) ? home0 : (fp && ll(fp.placeLocation)) || null;
  const items = [];
  for (const s of recs.slice().sort((a, b) => a.t0 - b.t0)) {
    const p = items[items.length - 1];
    if (s.kind === 'visit' && p && p.kind === 'visit' && p.t0 === s.t0) { if (s.prob > p.prob) items[items.length - 1] = s; } else items.push(s);
  }
  if (!items.length) return { error: 'The file is valid but contains no usable visits or drives.' };
  if (!home) { const h = items.find(s => s.kind === 'visit' && s.sem === 'INFERRED_HOME'); home = h ? h.pos : null; }
  const exc = []; let cur = null, visits = 0;
  const open = (t) => ({ hd: t, ha: null, stops: [], acts: [] });
  const close = h => { if (cur && cur.stops.length) { cur.ha = h; cur.id = 'x' + Math.round((cur.hd != null ? cur.hd : cur.stops[0].t0) / 1000); exc.push(cur); } };
  for (const s of items) {
    if (s.kind === 'vehicle') { if (!cur) cur = open(null); cur.acts.push({ t0: s.t0, t1: s.t1, d1: s.d1, s: s.s, e: s.e, m: s.m, q: s.q }); continue; }
    visits++;
    const isHome = s.sem === 'INFERRED_HOME' || (home && hav(s.pos, home) < 150);
    if (isHome) { close({ t: s.t0, date: s.date }); cur = open(s.t1); }
    else { if (!cur) cur = open(null); cur.stops.push({ t0: s.t0, t1: s.t1, date: s.date, arrive: s.arrive, depart: s.depart, pos: s.pos, pid: s.pid, prob: s.prob }); }
  }
  close(null);
  const dateOf = s => (s.kind === 'vehicle' ? s.d1 : s.date);
  return { exc, visits, home, range: [dateOf(items[0]), dateOf(items[items.length - 1])] };
}

if (typeof importScripts === 'function') {
  self.onmessage = async ev => {
    try {
      const { file, home } = ev.data;
      self.postMessage({ phase: 'Fingerprinting file' });
      const hash = await fingerprint(file);
      self.postMessage({ phase: 'Reading segments' });
      const r = await scan(file, p => self.postMessage({ progress: p }));
      if (!r.keys.size || r.depth !== 0) return self.postMessage({ error: 'That file is not complete, valid JSON. Re-export it from Google Maps.' });
      if (!r.keys.has('semanticSegments')) return self.postMessage({ error: r.keys.has('timelineObjects') ? 'This is the older Timeline format, which is not supported. Export Timeline from the Google Maps app on your phone.' : 'Unrecognized file: no "semanticSegments" found. Export Timeline from the Google Maps app on your phone.' });
      self.postMessage({ phase: 'Grouping outings' });
      const o = build(r.recs, home, r.profile);
      if (o.error) return self.postMessage({ error: o.error });
      o.hash = hash; o.summary = r.summary;
      self.postMessage({ done: o });
    } catch (x) { self.postMessage({ error: 'Could not read file: ' + x.message }); }
  };
} else if (typeof module !== 'undefined') module.exports = { scan, build, classify, take, newSummary, hav, ll, ts, validCoord, fingerprint };
