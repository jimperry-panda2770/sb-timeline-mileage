'use strict';
// A made-up driver for the tests. Never use a real Timeline file, home or customer. The day is Wednesday, January 6, 2027, at noon.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const NOON = '2027-01-06T12:00:00', { version } = require('../scripts/project.js').readApp(path.join(__dirname, '..')), PASSWORD = 'made-up password';
// An empty square of open country, so nothing here is anyone's address. North is up: each .05 is about 3.5 miles.
const HOME = [40, -100], ACME = [40.05, -100], BIRCH = [40.1, -100], SHOP = [40, -99.95], MILE = 1609.344;
const at = (day, time) => `${day}T${time}:00.000-05:00`, geo = p => `${p[0].toFixed(7)}°, ${p[1].toFixed(7)}°`;
const visit = (day, from, to, p, pid, more = {}) => ({ startTime: at(day, from), endTime: at(day, to), visit: { probability: .9, topCandidate: { placeId: pid, semanticType: 'UNKNOWN', probability: .9, placeLocation: { latLng: geo(p) }, ...more } } });
const drive = (day, from, to, a, b, miles) => ({ startTime: at(day, from), endTime: at(day, to), activity: { start: { latLng: geo(a) }, end: { latLng: geo(b) }, distanceMeters: miles * MILE, topCandidate: { type: 'IN_PASSENGER_VEHICLE', probability: .9 } } });
const atHome = (day, from, to) => visit(day, from, to, HOME, 'home-1', { semanticType: 'INFERRED_HOME' });
// One day with a single customer: 3.5 miles there and back, or as many as asked.
const simple = (day, p = ACME, pid = 'acme-1', out = 3.5, back = 3.5) => [atHome(day, '06:00', '08:00'), drive(day, '08:00', '08:15', HOME, p, out), visit(day, '08:15', '09:30', p, pid), drive(day, '09:30', '09:45', p, HOME, back), atHome(day, '09:45', '22:00')];
const timeline = (...segments) => JSON.stringify({ semanticSegments: segments.flat(), rawSignals: [], userLocationProfile: { frequentPlaces: [{ placeId: 'home-1', placeLocation: geo(HOME), label: 'HOME' }] } });
/* Four days in December. The 1st and the 8th: Acme. The 9th: Acme, then Birch, then home.
   The 10th: Birch, but the drive home is missing. Every week there is a stop at a shop, too. */
const MONTH = [simple('2026-12-01'), simple('2026-12-08', ACME, 'acme-1', 3.6, 3.4),
  [atHome('2026-12-09', '06:00', '08:00'), drive('2026-12-09', '08:00', '08:15', HOME, ACME, 3.5), visit('2026-12-09', '08:15', '09:00', ACME, 'acme-1'), drive('2026-12-09', '09:00', '09:12', ACME, BIRCH, 3.5), visit('2026-12-09', '09:12', '10:00', BIRCH, 'birch-1'), drive('2026-12-09', '10:00', '10:25', BIRCH, HOME, 7), atHome('2026-12-09', '10:25', '22:00')],
  [atHome('2026-12-10', '06:00', '08:00'), drive('2026-12-10', '08:00', '08:25', HOME, BIRCH, 7), visit('2026-12-10', '08:25', '09:00', BIRCH, 'birch-1'), atHome('2026-12-10', '11:00', '22:00')],
  simple('2026-12-12', SHOP, 'shop-1', 2.6, 2.6)];
const file = (text, name = 'Timeline.json') => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
// What version 18.3.0 really saved, copied out of the app after someone imported the month above, approved both customers and most trips, and made one report. Never edit it: it proves that a new version still opens it.
const saved = (more = {}) => ({ ...JSON.parse(fs.readFileSync(path.join(__dirname, 'saved-18.3.0.json'), 'utf8')), ...more });
const backupOf = (stores, more = {}) => ({ app: 'timeline-mileage', v: 3, at: '2027-01-02T12:00:00.000Z', ...stores, ...more });
// A backup locked with a password, made here the way the app makes one.
const lockedBackup = (stores, password = PASSWORD) => { const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync(password, salt, 250000, 32, 'sha256'), iv), data = Buffer.concat([c.update(JSON.stringify(backupOf(stores)), 'utf8'), c.final(), c.getAuthTag()]); return JSON.stringify({ app: 'timeline-mileage', enc: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), data: data.toString('base64') }); };
const unlocked = (text, password = PASSWORD) => { const f = JSON.parse(text), b = Buffer.from(f.data, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', crypto.pbkdf2Sync(password, Buffer.from(f.salt, 'base64'), 250000, 32, 'sha256'), Buffer.from(f.iv, 'base64')); d.setAuthTag(b.subarray(-16)); return JSON.parse(Buffer.concat([d.update(b.subarray(0, -16)), d.final()]).toString('utf8')); };
const LOOK = { look: 'green', mode: 'light', text: 'normal', contrast: false };
const ideas = () => ({ ok: true, ideas: { limit: 2, week: '2027-01-03', now: [{ id: 'a', idea: 'A bigger map button', group: 'Places' }, { id: 'b', idea: 'A yearly report', more: 'For taxes.', group: 'Reports' }, { id: 'c', idea: 'More charts', group: 'Reports' }], planned: [{ id: 'd', idea: 'A weekly look back', version: '99.0.0' }], live: [{ id: 'e', idea: 'A plain comment choice', version: '18.2.0' }] } });
module.exports = { NOON, version, PASSWORD, HOME, ACME, BIRCH, SHOP, MILE, visit, drive, atHome, simple, timeline, MONTH, file, saved, backupOf, lockedBackup, unlocked, LOOK, ideas };
