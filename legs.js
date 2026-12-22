/* Travel-leg model, outing merge policy and leg planning. Pure functions: no DOM, no database.
   Loaded as a classic script (exports TMLegs) and as a Node module for tests.

   Model
   - An OUTING is one trip away from home: home departure, ordered stops, drives, home arrival.
   - A SEGMENT is the travel between two consecutive points of an outing (home, stop 1, stop 2, ..., home).
     Every drive belongs to exactly one segment, so no mile can be counted twice.
   - A LEG is a reimbursable record built from whole segments:
       out    home -> first approved destination   (segments 0..k; unapproved stops in between are ignored)
       ret    last approved destination -> home    (segments k+1..end; stops in between are ignored)
       chain  approved destination -> next approved destination in the same outing.
              Never reimbursable unless the user explicitly confirms it as a separate trip.
   Segments are never reused across legs. */
(function (root) {
  'use strict';
  const P = (typeof module !== 'undefined' && module.exports) ? require('./parser.js') : root;
  const { hav, validCoord } = P;
  const MI = 1609.344;
  const miTol = (a, b) => Math.max(0.05, 0.03 * Math.max(a, b)); // "materially different" threshold, in miles
  const sumMi = x => x.acts.reduce((t, a) => t + a.m, 0) / MI;

  /* ---------- segments ---------- */
  function segmentsOf(x, home) {
    const pts = [{ kind: 'home', t1: x.hd != null ? x.hd : null, pos: home || null, open: x.hd == null }];
    x.stops.forEach((s, i) => pts.push({ kind: 'stop', i, t0: s.t0, t1: s.t1, pos: s.pos }));
    pts.push({ kind: 'home', t0: x.ha ? x.ha.t : null, pos: home || null, open: !x.ha });
    const segs = pts.slice(0, -1).map((p, i) => ({ i, from: p, to: pts[i + 1], acts: [] }));
    const dist = (m, lo, hi) => (m < lo ? lo - m : m > hi ? m - hi : 0);
    for (const a of x.acts) {
      const m = (a.t0 + a.t1) / 2;
      let best = 0, bd = Infinity;
      segs.forEach((sg, i) => {
        const d = dist(m, sg.from.t1 != null ? sg.from.t1 : -Infinity, sg.to.t0 != null ? sg.to.t0 : Infinity);
        if (d < bd) { bd = d; best = i; }
      });
      segs[best].acts.push(a);
    }
    for (const sg of segs) {
      sg.acts.sort((a, b) => a.t0 - b.t0);
      sg.m = sg.acts.reduce((t, a) => t + a.m, 0) / MI;
      const f = sg.acts[0], l = sg.acts[sg.acts.length - 1];
      sg.startErr = f ? hav(f.s, sg.from.pos) : 0;
      sg.endErr = l ? hav(l.e, sg.to.pos) : 0;
      sg.missing = !sg.acts.length && hav(sg.from.pos, sg.to.pos) > 300;
      sg.bad = sg.missing || (sg.acts.length > 0 && (sg.startErr > 3000 || sg.endErr > 3000)) || sg.acts.some(a => a.q);
    }
    return { pts, segs };
  }

  /* ---------- legs ---------- */
  const ROLE = { out: 'Outbound', ret: 'Return', chain: 'Between destinations' };
  /* Which destination does a visit belong to? Distinct nearby places must not be absorbed into each other:
     1. a destination with a user-pinned location within PIN_M of the visit wins outright;
     2. otherwise a destination that has the visit's Google place id wins over distance-only matches;
     3. otherwise the nearest destination within matchM. Among equal kinds the nearest wins (never "first in the list"). */
  const PIN_M = 25;
  function matchBest(dests, s, matchM) {
    let best = null, bs = Infinity;
    for (const d of dests) {
      if (d.status === 'merged') continue;
      let dist = hav([d.lat, d.lng], s.pos), dp = Infinity;
      for (const p of d.pins || []) { const q = hav(p, s.pos); if (q < dp) dp = q; }
      dist = Math.min(dist, dp);
      const pin = dp <= PIN_M, exact = !!(s.pid && (d.placeIds || []).includes(s.pid));
      if (!(pin || exact || dist <= matchM)) continue;
      const score = (pin ? 0 : exact ? 1000 : 2000) + dist;
      if (score < bs) { bs = score; best = d; }
    }
    return best;
  }
  function deriveLegs(x, home, destAt, o) {
    o = o || {};
    const gapMin = o.legGapMin != null ? o.legGapMin : 90;
    const { segs } = segmentsOf(x, home), n = x.stops.length;
    const hits = [];
    x.stops.forEach((s, k) => { const d = destAt(s); if (d) hits.push({ k, s, d }); });
    if (!hits.length) return [];
    const multi = hits.length > 1, first = hits[0], last = hits[hits.length - 1];
    const legs = [];

    function mk(role, a, b, hit, fromHit, nS) {
      const S = segs.slice(a, b + 1), acts = S.flatMap(g => g.acts), s = hit.s, nAct = acts.length;
      const miles = nAct ? acts.reduce((t, v) => t + v.m, 0) / MI : null;
      const f = acts[0], l = acts[nAct - 1];
      const sd = nAct ? hav(f.s, S[0].from.pos) : null, ed = nAct ? hav(l.e, S[S.length - 1].to.pos) : null;
      const gapA = f && S[0].from.t1 != null ? Math.abs(f.t0 - S[0].from.t1) / 6e4 : 0;
      const gapB = l && S[S.length - 1].to.t0 != null ? Math.abs(S[S.length - 1].to.t0 - l.t1) / 6e4 : 0;
      const gap = Math.max(gapA, gapB);
      const startUnknown = role === 'out' && x.hd == null, endUnknown = role === 'ret' && !x.ha;
      const flags = [];
      let tent = false, why = '';
      if (!nAct) {
        if (role === 'chain') return null;
        tent = true;
        why = 'No matching Timeline vehicle activity was found for the drive ' + (role === 'out' ? 'from home.' : 'home.');
      } else if (role === 'ret' && l.d1 !== s.date) {
        tent = true;
        why = 'The Timeline shows the drive home ending on a different calendar day.';
      }
      if (tent) why += ' The customer may have traveled with another driver, or the Timeline may not have captured it.';
      const missingSeg = S.some(g => g.missing), qAct = acts.some(v => v.q);
      if (!tent) {
        why = nAct + ' vehicle ' + (nAct > 1 ? 'activities' : 'activity') + ' across ' + S.length + ' segment' + (S.length > 1 ? 's' : '') + '; starts ' +
          (sd / MI).toFixed(1) + ' mi from ' + (role === 'out' ? 'home' : 'the departure point') + ', ends ' + (ed / MI).toFixed(1) + ' mi from ' +
          (role === 'ret' ? 'home' : 'the arrival point') + ', ' + Math.round(gap) + ' min from the visit.';
        if (nS) why += ' ' + nS + ' intermediate stop' + (nS > 1 ? 's' : '') + ' ignored.';
      }
      if (missingSeg) flags.push('Missing drive data between stops');
      if (qAct) flags.push('Questionable drive record');
      if (startUnknown) flags.push('Outing began away from home');
      if (endUnknown && !tent) flags.push('Arrival at home not confirmed');
      if (role === 'chain') flags.push('Not reimbursable unless you confirm this trip started at the previous destination');
      if (multi) flags.push('Outing visits ' + hits.length + ' approved destinations');
      let conf;
      if (tent) conf = 'low';
      else {
        const bad = S.some(g => g.bad) || startUnknown || endUnknown || hit.s.prob < .3 || gap > gapMin || sd > 3000 || ed > 3000;
        const high = nAct === 1 && sd < 1000 && ed < 1000 && gap <= 30 && nS === 0 && !multi;
        conf = bad || role === 'chain' ? 'low' : high ? 'high' : 'medium';
      }
      return {
        role, hit, fromDest: fromHit ? fromHit.d.id : null, from: role === 'out' ? 'home' : role === 'chain' ? fromHit.d.id : hit.d.id, to: role === 'ret' ? 'home' : hit.d.id, date: s.date, arrive: s.arrive, depart: s.depart, t0: s.t0,
        miles, tent, why, conf, multi, nS, flags,
        evidence: {
          segs: S.map(g => ({ i: g.i, mi: +g.m.toFixed(3), n: g.acts.length, bad: g.bad, missing: g.missing })),
          acts: acts.map(v => ({ t0: v.t0, t1: v.t1, m: Math.round(v.m), s: v.s, e: v.e, q: v.q || null }))
        }
      };
    }

    const out = mk('out', 0, first.k, first, null, first.k);
    if (out) legs.push(out);
    for (let h = 1; h < hits.length; h++) {
      const a = hits[h - 1], b = hits[h];
      const c = mk('chain', a.k + 1, b.k, b, a, b.k - a.k - 1);
      if (c) legs.push(c);
    }
    const ret = mk('ret', last.k + 1, n, last, null, n - 1 - last.k);
    if (ret) legs.push(ret);
    // pairing: a single approved destination in an outing yields a matched (or one-sided) outbound/return pair
    const pairKey = x.id + '|' + first.k;
    for (const L of legs) {
      if (multi) L.pairStatus = 'chained';
      else {
        L.pair = pairKey;
        L.pairStatus = out && ret && !out.tent && !ret.tent ? 'matched' : (out && out.tent ? 'missing-out' : 'missing-ret');
      }
    }
    return legs;
  }

  /* ---------- plan trip records for a set of outings (P0-2, P1-3) ---------- */
  const OPEN = ['suggested', 'review'];
  function planLegs(S, o) {
    o = o || {};
    const { exc, dests, trips, meta } = S;
    const home = meta.home && validCoord(meta.home.lat, meta.home.lng) ? [meta.home.lat, meta.home.lng] : null;
    if (!home) return { error: 'Home location is not set or is invalid. Confirm it in Settings.' };
    const approved = dests.filter(d => d.status === 'approved');
    const destAt = s => matchBest(approved, s, meta.matchM);
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const byKey = new Map(trips.map(t => [t.key, t]));
    const puts = new Map(), audits = [], seen = new Set();
    const stats = { created: 0, updated: 0, conflicts: 0, orphaned: 0, reopened: 0, resolved: 0 };
    const put = t => puts.set(t.id, t);
    const now = o.now || new Date().toISOString();

    for (const x of exc) {
      const legs = deriveLegs(x, home, destAt, { legGapMin: meta.legGapMin });
      const used = {};
      for (const L of legs) {
        const d = L.hit.d;
        const base = x.id + '|' + d.id + '|' + L.role;
        used[base] = (used[base] || 0) + 1;
        const key = used[base] > 1 ? base + '#' + used[base] : base;
        seen.add(key);
        const ev = {
          actualMi: L.miles, conf: L.conf, why: L.why, flags: L.flags, evidence: L.evidence, multi: L.multi, nS: L.nS,
          pair: L.pair || null, pairStatus: L.pairStatus || null, fromDest: L.fromDest, from: L.from, to: L.to
        };
        const t = byKey.get(key);
        if (!t) {
          const n = Object.assign({
            id: o.uid ? o.uid('L') : 'L' + key, key, x: x.id, dest: d.id, dir: L.role, role: L.role, date: L.date, arrive: L.arrive, depart: L.depart,
            t0: L.t0, imp: x.imp, tentative: L.tent, occurred: !L.tent, status: L.tent || L.conf === 'low' ? 'review' : 'suggested',
            pass: false, manualMi: null, est: false, adjMi: null, purpose: d.purpose || '', comment: '', dwhy: '', chainOk: false, conflict: null
          }, ev);
          put(n); byKey.set(key, n); stats.created++;
          if (L.tent) audits.push({ action: 'tentative-created', ref: n.id, desc: d.name + ' ' + L.role + ' ' + L.date + ': ' + L.why });
          continue;
        }
        const changedMi = (t.actualMi == null) !== (L.miles == null) ||
          (t.actualMi != null && L.miles != null && Math.abs(t.actualMi - L.miles) > miTol(t.actualMi, L.miles));
        if (t.status === 'reported' || t.status === 'confirmed') {
          const adopted = o.adopted && o.adopted.has(x.id) && t.status === 'confirmed';
          if (changedMi && adopted) {
            put(Object.assign({}, t, ev, { status: 'review', conflict: null }));
            audits.push({ action: 'reopened-after-adopt', ref: t.id, desc: 'Newer Timeline data adopted; re-approval required', before: t.actualMi, after: L.miles });
            stats.reopened++;
          } else if (changedMi) {
            const c = t.conflict;
            if (!c || c.incoming == null || Math.abs((c.incoming || 0) - (L.miles || 0)) > 0.001 || c.existing !== t.actualMi) {
              put(Object.assign({}, t, { conflict: { kind: 'recalc', existing: t.actualMi, incoming: L.miles, at: now } }));
              audits.push({ action: 'conflict-flagged', ref: t.id, desc: 'Recalculated mileage differs from the approved value', before: t.actualMi, after: L.miles });
              stats.conflicts++;
            }
          } else if (t.conflict && t.conflict.kind === 'recalc') {
            put(Object.assign({}, t, { conflict: null })); // evidence agrees again
          }
          continue;
        }
        if (!OPEN.includes(t.status)) continue; // excluded: leave as the user left it
        const patch = Object.assign({}, ev, { date: L.date, arrive: L.arrive, depart: L.depart, t0: L.t0 });
        if (t.tentative && !L.tent) {
          patch.tentative = false; patch.occurred = true; stats.resolved++;
          audits.push({ action: 'tentative-resolved', ref: t.id, desc: 'Matched Timeline evidence from a later import', after: L.miles });
        } else if (!t.tentative && L.tent && t.manualMi == null) { patch.tentative = true; patch.occurred = false; }
        if (L.conf === 'low' && t.status === 'suggested') patch.status = 'review';
        const next = Object.assign({}, t, patch);
        if (!eq(next, t)) { put(next); stats.updated++; }
      }
    }

    // trips whose leg no longer exists under the current model (for example a flawed second-destination "outbound")
    for (const t of trips) {
      if (t.manual || seen.has(t.key) || puts.has(t.id)) continue; // hand-entered legs are never superseded by Timeline data
      if (t.status === 'reported' || t.status === 'excluded') continue;
      if (OPEN.includes(t.status)) {
        put(Object.assign({}, t, { status: 'excluded', comment: (t.comment ? t.comment + ' ' : '') + '(Superseded: this leg is not part of the current travel-leg model.)' }));
        audits.push({ action: 'leg-superseded', ref: t.id, desc: 'Open leg no longer exists after re-evaluation', before: t.status, after: 'excluded' });
        stats.orphaned++;
      } else if (t.status === 'confirmed') {
        put(Object.assign({}, t, { status: 'review', conflict: { kind: 'orphan', existing: t.actualMi, incoming: null, at: now } }));
        audits.push({ action: 'leg-orphaned', ref: t.id, desc: 'Approved leg no longer matches any leg under the current model; reopened for review', before: 'confirmed', after: 'review' });
        stats.orphaned++;
      }
    }
    return { puts: [...puts.values()], audits, stats };
  }

  /* ---------- outing merge policy (P1-1) ---------- */
  function sameStop(a, b, matchM, tolMin) {
    const tol = (tolMin == null ? 30 : tolMin) * 6e4;
    const place = (a.pid && b.pid && a.pid === b.pid) || hav(a.pos, b.pos) <= (matchM || 150);
    return place && a.t0 < b.t1 + tol && b.t0 < a.t1 + tol;
  }
  function matchAct(a, b) { return a.t0 < b.t1 && b.t0 < a.t1 && Math.abs(a.m - b.m) <= Math.max(80, 0.03 * Math.max(a.m, b.m)); }
  /* does `big` hold every piece of information that `small` holds? */
  function covers(big, small, o) {
    return small.stops.every(s => big.stops.some(t => sameStop(s, t, o.matchM))) &&
      small.acts.every(a => big.acts.some(b => matchAct(a, b))) &&
      (!small.ha || !!big.ha) && (small.hd == null || big.hd != null);
  }
  /* same stops and about the same total distance, even if Google split the drives differently */
  function equivalent(a, b, o) {
    return a.stops.length === b.stops.length && a.stops.every(s => b.stops.some(t => sameStop(s, t, o.matchM))) &&
      !!a.ha === !!b.ha && Math.abs(sumMi(a) - sumMi(b)) <= miTol(sumMi(a), sumMi(b));
  }
  const describe = x => x.stops.length + ' stop' + (x.stops.length === 1 ? '' : 's') + ', ' + sumMi(x).toFixed(1) + ' mi' + (x.ha ? '' : ', no return home');

  /* Outings are physical events: one person cannot be on two outings at once. Two outings from different exports
     that overlap in time (or share a stop) are therefore the same outing described twice. */
  function span(x) {
    const lo = [x.hd, ...x.acts.map(a => a.t0), ...x.stops.map(s => s.t0)].filter(v => v != null);
    const hi = [x.ha ? x.ha.t : null, ...x.acts.map(a => a.t1), ...x.stops.map(s => s.t1)].filter(v => v != null);
    return [Math.min(...lo), Math.max(...hi)];
  }
  function sameOuting(a, b, o) {
    const p = span(a), q = span(b);
    return (p[0] < q[1] && q[0] < p[1]) || a.stops.some(s => b.stops.some(t => sameStop(s, t, o.matchM)));
  }
  const completeness = x => x.stops.length + x.acts.length + (x.ha ? 1 : 0) + (x.hd != null ? 1 : 0);
  const data = x => ({ hd: x.hd, ha: x.ha, stops: x.stops, acts: x.acts });

  /* existing: current outings; incoming: outings from a new file; isProtected(id): the outing has approved,
     reported or hand-edited legs. Returns records to write, audit notes and a summary. Nothing is ever discarded:
       identical, or the new file holds less    -> provenance only
       new file is strictly more complete, unprotected -> replace; the old version is kept in revs
       protected, or not strictly more complete but different -> keep existing; the newer version is kept in alts and,
                                                   when legs are protected, an open conflict is flagged for review */
  function planMerge(existing, incoming, impId, isProtected, o) {
    o = o || {};
    const now = o.now || new Date().toISOString();
    const puts = new Map(), audits = [], sum = { added: 0, identical: 0, updated: 0, conflicts: 0, ignored: 0 };
    const ids = new Set(existing.map(e => e.id));
    const cur = id => puts.get(id) || existing.find(e => e.id === id);
    const prov = (rec, action) => (rec.prov || []).concat({ imp: impId, at: now, action }).slice(-20);
    for (const x of incoming) {
      const ms = existing.filter(old => sameOuting(old, x, o));
      if (!ms.length) {
        let id = x.id; while (ids.has(id)) id += 'b';
        ids.add(id);
        puts.set(id, Object.assign({}, x, { id, imp: impId, prov: [{ imp: impId, at: now, action: 'added' }] }));
        sum.added++; continue;
      }
      const old = cur(ms[0].id);
      const oc = covers(old, x, o), xc = covers(x, old, o);
      if ((oc && xc) || equivalent(old, x, o)) { puts.set(old.id, Object.assign({}, old, { prov: prov(old, 'seen') })); sum.identical++; continue; }
      if (oc) { puts.set(old.id, Object.assign({}, old, { prov: prov(old, 'seen-subset') })); sum.ignored++; continue; }
      const protectedAny = ms.some(m => isProtected(m.id));
      if (ms.length === 1 && !protectedAny && completeness(x) > completeness(old)) {
        puts.set(old.id, Object.assign({}, x, {
          id: old.id, imp: old.imp, prov: prov(old, 'updated'), conflict: null, alts: old.alts || [],
          revs: (old.revs || []).concat({ at: now, imp: old.imp, desc: describe(old), data: data(old) }).slice(-3)
        }));
        audits.push({ action: 'outing-updated', ref: old.id, desc: 'Unreviewed outing replaced by a strictly more complete version from a later import; previous version kept', before: describe(old), after: describe(x) });
        sum.updated++; continue;
      }
      const sig = describe(x);
      const alts = (old.alts || []).filter(a => a.sig !== sig);
      alts.push({ imp: impId, at: now, sig, x: data(x) });
      const flag = protectedAny || ms.length > 1;
      puts.set(old.id, Object.assign({}, old, {
        alts: alts.slice(-3), prov: prov(old, 'conflict'),
        conflict: flag ? { open: true, imp: impId, at: now, desc: 'Existing: ' + describe(old) + '. Newer import: ' + sig + '.' + (completeness(x) > completeness(old) ? ' The newer data is more complete.' : '') } : old.conflict || null
      }));
      if (flag) { sum.conflicts++; audits.push({ action: 'outing-conflict', ref: old.id, desc: 'Newer import differs from an outing with approved or edited legs', before: describe(old), after: sig }); }
      else sum.ignored++;
    }
    return { puts: [...puts.values()], audits, summary: sum };
  }
  /* resolution of an open conflict */
  function adoptAlt(old) {
    const a = (old.alts || [])[(old.alts || []).length - 1];
    if (!a) return null;
    return Object.assign({}, old, { hd: a.x.hd, ha: a.x.ha, stops: a.x.stops, acts: a.x.acts, conflict: null, alts: [],
      revs: (old.revs || []).concat({ at: new Date().toISOString(), desc: describe(old) }).slice(-5) });
  }
  function keepExisting(old) { return Object.assign({}, old, { conflict: null, alts: [] }); }

  const api = { matchBest, PIN_M, segmentsOf, deriveLegs, planLegs, planMerge, adoptAlt, keepExisting, sameStop, sameOuting, span, covers, equivalent, sumMi, miTol, ROLE, MI };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TMLegs = api;
})(typeof self !== 'undefined' ? self : globalThis);
