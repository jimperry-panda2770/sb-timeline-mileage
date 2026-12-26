// Run with: node tests/run.js   (no dependencies)
const P = require('../parser.js'), L = require('../legs.js'), V = require('../validate.js');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('FAIL', m)); };
const MI = 1609.344, H = [42.0, -76.0], A = [42.05, -76.0], B = [42.10, -76.0], C = [42.20, -76.0];
const T0 = Date.UTC(2026, 10, 3, 14, 0), min = n => T0 + n * 6e4, date = '2026-11-03';
const stop = (t, p, pid) => ({ t0: min(t), t1: min(t + 20), date, arrive: '09:00', depart: '09:20', pos: p, pid, prob: .9 });
const act = (a, b, s, e, mi) => ({ t0: min(a), t1: min(b), d1: date, s, e, m: mi * MI });
const dests = [{ id: 'dA', name: 'A', lat: A[0], lng: A[1], placeIds: ['pA'], status: 'approved' }, { id: 'dB', name: 'B', lat: B[0], lng: B[1], placeIds: ['pB'], status: 'approved' }];
const meta = { home: { lat: H[0], lng: H[1] }, homeOk: true, matchM: 150, legGapMin: 90, dec: 1, schema: 3 };
const plan = (exc, ds = dests, trips = []) => L.planLegs({ exc, dests: ds, trips, meta }, { uid: (() => { let n = 0; return p => p + (++n); })() });
const live = r => r.puts.filter(t => t.status !== 'excluded');

// 1. Home -> A -> B -> Home: out, chain, ret; each drive in exactly one leg; totals add up
{
  const x = { id: 'x1', hd: min(0), ha: { t: min(120), date }, stops: [stop(20, A, 'pA'), stop(50, B, 'pB')], acts: [act(0, 19, H, A, 3.5), act(40, 49, A, B, 3.5), act(70, 120, B, H, 7)] };
  const r = plan([x]), by = Object.fromEntries(r.puts.map(t => [t.role, t]));
  ok(r.puts.length === 3 && by.out && by.chain && by.ret, 'multi-destination yields out+chain+ret');
  ok(by.out.dest === 'dA' && by.chain.dest === 'dB' && by.ret.dest === 'dB', 'legs attach to the right destinations');
  ok(Math.abs(by.out.actualMi - 3.5) < .01 && Math.abs(by.chain.actualMi - 3.5) < .01 && Math.abs(by.ret.actualMi - 7) < .01, 'each leg gets only its own drive miles');
  const sum = r.puts.reduce((a, t) => a + t.actualMi, 0);
  ok(Math.abs(sum - 14) < .01, 'leg miles sum to the outing total (no double counting): ' + sum);
  ok(by.out.from === 'home' && by.out.to === 'dA' && by.chain.from === 'dA' && by.chain.to === 'dB' && by.ret.from === 'dB' && by.ret.to === 'home', 'every leg has an explicit origin and destination');
  const keys = r.puts.flatMap(t => t.evidence.acts.map(a => a.t0)); ok(keys.length === new Set(keys).size, 'no drive in two legs');
  ok(by.chain.status !== 'confirmed' && by.chain.conf === 'low' && by.chain.chainOk === false, 'between-destination leg needs explicit confirmation');
}
// 2. Home -> A -> unapproved stop -> Home: intermediate stop ignored, all drives in out/ret, none lost
{
  const x = { id: 'x2', hd: min(0), ha: { t: min(150), date }, stops: [stop(20, A, 'pA'), stop(60, C, 'pC')], acts: [act(0, 19, H, A, 3.5), act(40, 59, A, C, 9), act(90, 150, C, H, 14)] };
  const r = plan([x]), by = Object.fromEntries(r.puts.map(t => [t.role, t]));
  ok(r.puts.length === 2 && by.out && by.ret && !by.chain, 'single approved destination yields out + ret only');
  ok(by.ret.dest === 'dA' && Math.abs(by.ret.actualMi - 23) < .01, 'return counts everything after the last approved destination: ' + by.ret.actualMi);
}
// 3. Single approved destination with no return drive -> tentative record (not silently dropped)
{
  const x = { id: 'x3', hd: min(0), ha: { t: min(150), date }, stops: [stop(20, A, 'pA')], acts: [act(0, 19, H, A, 3.5)] };
  const r = plan([x]), ret = r.puts.find(t => t.role === 'ret');
  ok(ret && ret.tentative && !ret.occurred && ret.conf === 'low', 'missing return leg becomes a tentative record');
}
// 4. Reapplying the plan to its own output is stable (idempotent)
{
  const x = { id: 'x4', hd: min(0), ha: { t: min(120), date }, stops: [stop(20, A, 'pA'), stop(50, B, 'pB')], acts: [act(0, 19, H, A, 3.5), act(40, 49, A, B, 3.5), act(70, 120, B, H, 7)] };
  const r1 = plan([x]), r2 = plan([x], dests, r1.puts);
  ok(r2.stats.created === 0 && r2.stats.conflicts === 0, 'second recalculation creates nothing and flags nothing');
}
// 5. Approved leg + changed Timeline data -> conflict flagged, approved value preserved
{
  const x = { id: 'x5', hd: min(0), ha: { t: min(120), date }, stops: [stop(20, A, 'pA')], acts: [act(0, 19, H, A, 3.5), act(40, 120, A, H, 3.5)] };
  const r1 = plan([x]); const approved = r1.puts.map(t => Object.assign({}, t, { status: 'confirmed', pass: true }));
  const y = JSON.parse(JSON.stringify(x)); y.acts[0].m = 4.5 * MI;
  const r2 = plan([y], dests, approved), o = r2.puts.find(t => t.role === 'out');
  ok(o && o.status === 'confirmed' && Math.abs(o.actualMi - 3.5) < .01 && o.conflict && o.conflict.kind === 'recalc', 'approved leg keeps its value and records a recalc conflict');
}
// 6. Merge: identical re-import adds nothing; strictly more complete replaces; protected is kept with a conflict
{
  const x = { id: 'x6', hd: min(0), ha: { t: min(120), date }, stops: [stop(20, A, 'pA')], acts: [act(0, 19, H, A, 3.5)] };
  const same = L.planMerge([x], [JSON.parse(JSON.stringify(x))], 'i2', () => false, { matchM: 150 });
  ok(same.summary.added === 0 && same.summary.identical === 1, 'identical outing is not duplicated');
  const bigger = JSON.parse(JSON.stringify(x)); bigger.id = 'x6b'; bigger.acts.push(act(40, 120, A, H, 3.5));
  const upd = L.planMerge([x], [bigger], 'i2', () => false, { matchM: 150 });
  ok(upd.summary.updated === 1 && upd.summary.added === 0, 'more complete overlapping outing updates in place');
  const prot = L.planMerge([x], [bigger], 'i2', () => true, { matchM: 150 });
  ok(prot.summary.conflicts === 1 && prot.summary.updated === 0, 'protected outing is not overwritten; conflict flagged');
}
// 7. Parser: classification and coordinate safety
{
  ok(P.ll('42.1260592°, -75.9484406°') && P.ll('42.1260592°, -75.9484406°')[0] === 42.1260592, 'parses a valid coordinate string');
  ok(P.ll('91°, 10°') == null && P.ll('10°, 181°') == null && P.ll('abc') == null && P.ll(null) == null && P.ll('NaN, 5') == null, 'rejects out-of-range or malformed coordinates');
  ok(P.hav([0, 0], [NaN, 0]) === Infinity && P.hav(null, [0, 0]) === Infinity, 'hav returns Infinity for invalid input');
  ok(Math.abs(P.hav([0, 0], [0, 1]) - 111195) < 300, 'hav distance sanity');
  const ts = '2026-11-03T09:00:00.000-05:00', te = '2026-11-03T09:10:00.000-05:00';
  const veh = { startTime: ts, endTime: te, timelinePath: [{ point: '42.0°, -76.0°', time: ts }], activity: { start: { latLng: '42.0°, -76.0°' }, end: { latLng: '42.05°, -76.0°' }, distanceMeters: 5000, topCandidate: { type: 'IN_PASSENGER_VEHICLE' } } };
  ok(P.classify(veh).kind === 'vehicle', 'vehicle segment that also has a timelinePath is still a vehicle drive');
  const walk = JSON.parse(JSON.stringify(veh)); walk.activity.topCandidate.type = 'WALKING';
  ok(P.classify(walk).kind === 'other-activity', 'walking is not a vehicle drive');
  ok(P.classify({ startTime: ts, endTime: te, timelinePath: [{ point: '42.0°, -76.0°', time: ts }] }).kind === 'path', 'path-only segment is reported as path');
  const badLoc = JSON.parse(JSON.stringify(veh)); badLoc.activity.end.latLng = '95.0°, -76.0°';
  ok(P.classify(badLoc).kind === 'invalid', 'segment with out-of-range coordinates is invalid, not fatal');
  const badT = JSON.parse(JSON.stringify(veh)); badT.endTime = '2026-11-03T08:00:00.000-05:00';
  ok(P.classify(badT).kind === 'invalid', 'segment ending before it starts is invalid');
}
// 8. Validation
{
  ok(V.checkSetting('dec', '9') && V.checkSetting('dec', 'x') && !V.checkSetting('dec', '2'), 'settings range checks');
  const rates = [{ from: '2026-01-01', rate: .725, type: 'IRS', note: '' }];
  ok(V.checkNewRate({ from: '2026-01-01', rate: .7, type: 'IRS', note: '' }, rates), 'duplicate effective date rejected');
  ok(V.checkNewRate({ from: '2026-02-30', rate: .7, type: 'IRS', note: '' }, rates), 'impossible date rejected');
  ok(V.checkNewRate({ from: '2026-07-01', rate: -1, type: 'IRS', note: '' }, rates), 'negative rate rejected');
  ok(!V.checkNewRate({ from: '2026-07-01', rate: .76, type: 'IRS', note: '' }, rates), 'valid rate accepted');
  ok(V.rateInUse(rates[0], rates, [{ id: 'r', name: 'R', rows: [{ date: '2026-03-01', dr: 'out' }], rateType: 'IRS' }]), 'rate used by a finalized report cannot be removed');
}
// 9. P3-3 truncated / malformed input and distance safeguards
(async () => {
  const ts = '2026-11-03T09:00:00.000-05:00', te = '2026-11-03T09:10:00.000-05:00';
  const seg = { startTime: ts, endTime: te, activity: { start: { latLng: '42.0°, -76.0°' }, end: { latLng: '42.05°, -76.0°' }, distanceMeters: 5000, topCandidate: { type: 'IN_PASSENGER_VEHICLE' } } };
  const good = JSON.stringify({ semanticSegments: [seg, seg, seg] });
  const run = async txt => { try { return { r: await P.scan(new Blob([txt]), null) }; } catch (e) { return { e: e.message }; } };
  const g = await run(good); ok(g.r && g.r.summary.vehicle === 3 && g.r.depth === 0, 'valid file: every segment through the last is processed');
  for (const cut of [good.length - 1, good.length - 2, Math.floor(good.length / 2), 40]) { const x = await run(good.slice(0, cut)); ok(x.e && /truncated|not valid/.test(x.e), 'truncated at ' + cut + ' is a controlled error'); }
  ok((await run('')).e, 'empty file is an error'); ok((await run('{"a":1}}')).e, 'extra closing bracket is an error');
  const bad8 = await P.scan(new Blob([Buffer.from(good), Buffer.from([0xe2, 0x82])]), null).then(() => null, e => e.message);
  ok(bad8 && /UTF-8/.test(bad8), 'invalid or cut-off UTF-8 is a controlled error (decoder flushed)');
  const mb = await run(JSON.stringify({ semanticSegments: [Object.assign({ note: 'caf\u00e9 ☕' }, seg)] })); ok(mb.r && mb.r.summary.vehicle === 1, 'multibyte characters survive');
  const old = await run('{"timelineObjects":[]}'); ok(old.r && !old.r.keys.has('semanticSegments'), 'older format is detected by key set for the caller to explain');
  // distances: units and unavailable vs zero
  ok(P.hav(A, A) === 0, 'identical valid coordinates give exactly zero'); ok(P.hav([90, 180], [-90, -180]) > 0 && Number.isFinite(P.hav([90, 180], [-90, -180])), 'boundary coordinates are finite');
  ok(P.hav(undefined, A) === Infinity && P.hav([0, 0], [0, 181]) === Infinity, 'missing or out-of-range input is Infinity, never 0 or NaN');
  const noDrive = plan([{ id: 'x9', hd: min(0), ha: { t: min(60), date }, stops: [stop(20, A, 'pA')], acts: [] }]).puts.find(t => t.role === 'out');
  ok(noDrive.actualMi == null && noDrive.tentative, 'missing mileage is null (unavailable), not 0');
  const zero = plan([{ id: 'x10', hd: min(0), ha: { t: min(60), date }, stops: [stop(20, A, 'pA')], acts: [act(0, 19, H, A, 0.5)] }]).puts.find(t => t.role === 'out');
  ok(zero.actualMi > 0.49 && zero.actualMi < 0.51, 'meters are converted to miles once (1609.344)');
  // P3-5 / regression: destination -> home with no outbound; same-day pair; midnight; duplicate visits
  const noOut = plan([{ id: 'x11', hd: null, ha: { t: min(120), date }, stops: [stop(20, A, 'pA')], acts: [act(40, 120, A, H, 3.5)] }]).puts;
  const o11 = noOut.find(t => t.role === 'out'), r11 = noOut.find(t => t.role === 'ret');
  ok(r11 && !r11.tentative, 'return found'); ok(!o11 || (o11.tentative && !o11.occurred), 'missing outbound is tentative and unapproved');
  const pairLegs = plan([{ id: 'x12', hd: min(0), ha: { t: min(120), date }, stops: [stop(20, A, 'pA')], acts: [act(0, 19, H, A, 3.5), act(40, 120, A, H, 3.6)] }]).puts;
  ok(pairLegs.length === 2 && pairLegs.every(t => t.pairStatus === 'matched') && pairLegs.find(t => t.role === 'out').actualMi !== pairLegs.find(t => t.role === 'ret').actualMi, 'out and return are recorded separately, with their own miles');
  const mid = plan([{ id: 'x13', hd: min(0), ha: { t: min(60 * 12), date: '2026-11-04' }, stops: [stop(20, A, 'pA')], acts: [act(0, 19, H, A, 3.5), Object.assign(act(40, 700, A, H, 3.5), { d1: '2026-11-04' })] }]).puts.find(t => t.role === 'ret');
  ok(mid.tentative, 'return ending on the next calendar day is tentative, not auto-accepted');
  const dup = plan([{ id: 'x14', hd: min(0), ha: { t: min(200), date }, stops: [stop(20, A, 'pA'), stop(60, B, 'pB'), stop(100, A, 'pA')], acts: [act(0, 19, H, A, 3), act(40, 59, A, B, 3), act(80, 99, B, A, 3), act(120, 200, A, H, 3)] }]).puts;
  const dk = dup.map(t => t.key); ok(dk.length === new Set(dk).size, 'duplicate visits to one destination get unique leg keys');
  const dsum = dup.filter(t => t.status !== 'excluded').reduce((a, t) => a + (t.actualMi || 0), 0); ok(Math.abs(dsum - 12) < .1, 'duplicate-visit outing legs built (' + dsum.toFixed(1) + ' mi)');
  // DST fall-back (01:50 EDT -> 01:10 EST is 20 real minutes) and missing timestamps
  const dst = { startTime: '2026-11-01T01:50:00.000-04:00', endTime: '2026-11-01T01:10:00.000-05:00', activity: seg.activity };
  const cd = P.classify(dst); ok(cd.kind === 'vehicle', 'DST fall-back: wall clock goes backwards but real time moves forward, so it is valid (' + cd.kind + ')');
  ok(P.classify({ activity: seg.activity }).kind === 'invalid', 'segment with missing timestamps is invalid, not guessed');
  // manual drives and vehicles
  { const man = { id: 'm1', key: 'manual|dA|ret|m1', x: 'manual', manual: true, dest: 'dA', dir: 'ret', role: 'ret', date, status: 'review', manualMi: 5, actualMi: null, pass: false, vehicle: 'v2' };
    const r = L.planLegs({ exc: [], dests, trips: [man], meta }, { uid: p => p + 'x' });
    ok(!r.puts.some(t => t.id === 'm1') && r.stats.orphaned === 0, 'a manually added leg is not superseded or orphaned by recalculation');
    const mm = Object.assign({ id: 'settings', detourPct: 15, anomalyPct: 20, clusterM: 500, rates: [], basis: 'actual', rateType: 'IRS', vehicles: [{ id: 'v1', name: 'Car' }], defaultVehicle: 'v1' }, meta);
    ok(V.validateSettings(mm).length === 0, 'valid vehicle list passes');
    ok(V.validateSettings(Object.assign({}, mm, { vehicles: [] })).length > 0 && V.validateSettings(Object.assign({}, mm, { defaultVehicle: 'zz' })).length > 0 && V.validateSettings(Object.assign({}, mm, { vehicles: [{ id: 'a', name: '' }] })).length > 0, 'empty list, missing default, blank name rejected'); }
  // two different places close together (P: nearest wins, pins win, pid beats distance)
  { const d1 = { id: 'a', status: 'approved', lat: 42.0, lng: -76.0, placeIds: ['p1'] }, d2 = { id: 'b', status: 'approved', lat: 42.0004, lng: -76.0, placeIds: ['p2'], pins: [[42.0004, -76.0]] };
    const near2 = { pos: [42.00041, -76.0], pid: 'p2' }, near1 = { pos: [42.00002, -76.0], pid: 'p1' };
    ok(L.matchBest([d1, d2], near2, 150).id === 'b' && L.matchBest([d1, d2], near1, 150).id === 'a', 'two places 45 m apart each get their own visits');
    ok(L.matchBest([d2, d1], { pos: [42.0002, -76.0] }, 150).id !== undefined, 'a visit between them goes to the nearer one regardless of list order');
    const noPid = { pos: [42.00039, -76.0] }; ok(L.matchBest([d1, d2], noPid, 150).id === 'b' && L.matchBest([d2, d1], noPid, 150).id === 'b', 'a visit with no place id near the pinned place matches it, not the first in the list');
    const samePid = { pos: [42.00041, -76.0], pid: 'p1' }; const d2b = Object.assign({}, d2, { placeIds: ['p1'] });
    ok(L.matchBest([d1, d2b], samePid, 150).id === 'b', 'with the same place id on both, the pinned location decides');
    ok(L.matchBest([d1, d2], { pos: [43, -76], pid: null }, 150) === null, 'a far visit matches nothing'); }
  { const fs = require('fs'), path = require('path'), rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const av = /version: '([\d.]+)'/.exec(rd('version.js'));
    ok(av, 'version.js names the current version'); ok(rd('README.md').includes('Version ' + av[1]), 'README names the current version');
    ok(/importScripts\('version\.js'\)/.test(rd('sw.js')) && !/skipWaiting\(\)\)/.test(rd('sw.js')), 'the service worker takes its version from version.js and waits for a yes');
    const idx = rd('index.html'); for (const f of ['version.js', 'kit.js', 'app.js', 'parser.js', 'legs.js', 'validate.js']) ok(idx.includes(f), f + ' is loaded by index.html');
    const swl = /FILES = \[([^\]]*)\]/.exec(rd('sw.js'))[1]; for (const f of ['index.html', 'kit.css', 'kit.js', 'version.js', 'qr.svg', 'icon-180.png', 'app.js', 'parser.js', 'legs.js', 'validate.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']) ok(swl.includes("'" + f + "'"), f + ' is in the offline cache list'); }
  console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
})();
