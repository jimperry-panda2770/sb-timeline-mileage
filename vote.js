'use strict';
/* Vote on ideas: thumbs up or down on what might come next, what's planned, and what's already here.
   The same file is in every app that has it. Never change it in one app only. Its looks are in vote.css.
   It needs APP from version.js and Working from working.js, and it uses the app's own pop-up:
     kit.js opens it by itself, through ACTIONS.vote or Kit.ACTIONS.vote
     an app without kit.js gives it one: Vote.host({ open(title, html), toast(text) }), then calls Vote.show()
   The list comes from the App Feedback script, so it can change every week without an update to the app.
   A vote is kept on the phone until it has been received. Only the newest one is ever sent. */
const Vote = (() => {
  const LISTS = { now: 'Vote now', planned: 'Planned', live: 'Now live' };
  const EMPTY = { now: 'There’s nothing to vote on this week. New ideas come out on Sundays.', planned: 'Nothing is planned yet. Ideas move here once they’re chosen.', live: 'Ideas move here once they’re in the app.' };
  const UP = 'M3 11h4v9.500H3zM7 11.500 10.800 3.200c1.800-.2 3.200 1.200 3 3L13.300 9.500h5.500a2.100 2.100 0 0 1 2.100 2.500l-1.300 6.800a2.100 2.100 0 0 1-2.100 1.700H7';
  const thumb = down => `<svg class="ico${down ? ' down' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${UP}"/></svg>`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), words = s => typeof s === 'string' ? s : '';
  const key = k => APP.id + '.' + k;
  const get = k => { try { return JSON.parse(localStorage.getItem(key(k))); } catch { return null; } }, set = (k, v) => { try { localStorage.setItem(key(k), JSON.stringify(v)); return true; } catch { return false; } };
  const random = () => crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  // A random number so each phone counts once. It's made when someone first sends a vote. Where feedback already has one, it's the same number
  const voter = () => { let v = get('voter'); if (!v) set('voter', v = words(get('phone')) || random()); return v; };
  // Takes only what it recognizes, so a bad answer can't break the screen
  const tidy = a => { const list = x => (Array.isArray(x) ? x : []).filter(i => i && words(i.id) && words(i.idea)).map(i => ({ id: i.id, idea: i.idea, group: words(i.group), more: words(i.more), note: words(i.note), version: words(i.version) })); return { now: list(a?.now), planned: list(a?.planned), live: list(a?.live), limit: Math.max(1, Math.min(9, +a?.limit || 1)) }; };
  async function ask(m) { // null means no answer
    try { const r = await fetch(APP.inbox, { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ app: APP.id, ...m }), signal: AbortSignal.timeout(20000) }); return await r.json(); } catch { return null; }
  }

  let given = null; // what an app without kit.js handed over
  const host = () => given || (typeof Kit === 'object' ? { open: Kit.open, toast: Kit.toast } : { open, toast }); // eslint-disable-line no-undef -- these come from kit.js
  let L = null, picks = {}, tab = 'now', old = false; // L: the lists. picks: idea to 'up' or 'down'. old: no signal, so this is the last copy
  const box = () => document.getElementById('vl'), at = s => box().querySelector(s), dialog = () => box()?.closest('dialog');
  const sent = () => get('votes') || {}, only = v => Object.fromEntries(Object.entries(v || {}).filter(([k, x]) => L.now.some(i => i.id === k) && (x === 'up' || x === 'down')));
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const left = () => L.limit - Object.values(picks).filter(v => v === 'up').length;
  const card = i => `<li class="idea" data-id="${esc(i.id)}"><div><h4>${esc(i.idea)}</h4>${i.more ? `<p>${esc(i.more)}</p>` : ''}${i.note ? `<p class="soft">${esc(i.note)}</p>` : ''}${tab !== 'now' && i.version ? `<p class="soft">${tab === 'live' ? 'Added in version' : 'Planned for version'} ${esc(i.version)}</p>` : ''}</div>${tab === 'now' ? `<span class="thumbs" role="group" aria-label="${esc(i.idea)}"><button type="button" data-v="up" aria-label="Thumbs up">${thumb()}</button><button type="button" data-v="down" aria-label="Thumbs down">${thumb(true)}</button></span>` : ''}</li>`;

  function paint() {
    const l = L[tab], groups = [...new Set(l.map(i => i.group))], voting = tab === 'now' && l.length > 0;
    box().innerHTML = (l.length ? (voting ? `<p class="left"><b class="vleft" role="status"></b> Thumbs down isn’t limited, and you can skip any idea.</p>` : '') + groups.map(g => `${g ? `<h3>${esc(g)}</h3>` : ''}<ul>${l.filter(i => i.group === g).map(card).join('')}</ul>`).join('') : `<p>${EMPTY[tab]}</p>`)
      + (old ? '<p class="soft">There’s no signal, so this is the last list this phone saw.</p>' : '')
      + (voting ? '<p class="err error" role="alert"></p><button class="btn main" type="button" id="vsend">Send my votes</button><p class="soft small">Sends your thumbs and a random number for this phone, so each phone counts once. No name or email. You can change your votes any time.</p>' : '');
    if (voting) { marks(); at('#vsend').onclick = send; }
    for (let e = box(); e && e.tagName !== 'BODY'; e = e.parentElement) e.scrollTop = 0;
  }
  function marks() {
    at('.vleft').textContent = `${left()} of ${L.limit} thumbs up left.`;
    for (const li of box().querySelectorAll('.idea')) for (const b of li.querySelectorAll('[data-v]')) b.setAttribute('aria-pressed', picks[li.dataset.id] === b.dataset.v);
  }
  function press(b) {
    const id = b.closest('.idea').dataset.id, v = b.dataset.v, err = at('.err'); err.textContent = '';
    if (picks[id] === v) delete picks[id];
    else if (v === 'up' && left() < 1) { err.textContent = L.limit === 1 ? 'You have one thumbs up. Tap the one you gave to take it back, then give it here.' : `You’ve used all ${L.limit}. Tap one you gave to take it back, then give it here.`; err.scrollIntoView({ block: 'nearest' }); return; }
    else picks[id] = v;
    set('votes.draft', picks); marks();
  }
  // Sends the newest votes. 'sent', 'later' if there's no signal, or what the script said was wrong
  let sending = null;
  const deliver = () => sending ||= (async () => {
    const w = get('votes.wait'); if (!w || !APP.inbox) return 'sent';
    const r = await ask({ act: 'vote', id: random(), phone: voter(), votes: w });
    if (!r) return 'later';
    if (same(get('votes.wait') || {}, w)) set('votes.wait', null);
    return r.ok ? 'sent' : words(r.error) || 'That couldn’t be saved.';
  })().finally(() => { sending = null; });
  async function send() {
    const err = at('.err'), was = only(sent());
    if (same(picks, was)) { err.textContent = Object.keys(was).length ? 'These are the votes you already sent.' : 'Tap a thumb first.'; return; }
    const mine = { ...picks }, before = get('votes');
    if (!set('votes.wait', mine)) { err.textContent = 'This phone wouldn’t save it. Check that private browsing is off.'; return; }
    Working.show('Sending your votes…'); if (sending) await sending; const how = await deliver();
    if (how !== 'sent' && how !== 'later') { set('votes', before); Working.fail(how); return; }
    set('votes', mine); set('votes.draft', null); dialog()?.close();
    Working.done(how === 'later' ? 'Saved. Your votes will be sent later, by themselves.' : 'Your votes are in. Thank you!');
  }

  async function show() {
    if (Working.on) return;
    Working.show('Getting the ideas…'); const r = await ask({ act: 'ideas' }), kept = get('ideas');
    if (r?.ok && r.ideas) { L = tidy(r.ideas); old = false; set('ideas', L); } else if (kept) { L = tidy(kept); old = true; } else { Working.fail('Couldn’t get the ideas. Try again with a signal.'); return; }
    Working.off(); picks = only(get('votes.draft') || sent()); while (left() < 0) delete picks[Object.keys(picks).filter(k => picks[k] === 'up').pop()]; // the list, and so the limit, may have changed
    tab = 'now';
    host().open('Vote on ideas', `<div class="seg vtabs" role="radiogroup" aria-label="Which list">${Object.entries(LISTS).map(([k, t]) => `<label><input type="radio" name="vtab" value="${k}" ${k === tab ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div><div id="vl" class="vote"></div>`);
    const d = dialog(); d.querySelector('.vtabs').onchange = e => { tab = e.target.value; paint(); };
    box().onclick = e => { const b = e.target.closest('[data-v]'); if (b) press(b); };
    d.addEventListener('close', () => { if (get('votes.draft') && !same(picks, only(sent()))) { const t = 'Your new votes are kept here, but not sent yet.', tell = host().toast; if (tell) tell(t); else Working.done(t); } }, { once: true });
    paint();
  }

  const acts = typeof Kit === 'object' ? Kit.ACTIONS : typeof ACTIONS === 'object' ? ACTIONS : null; // eslint-disable-line no-undef -- these come from kit.js
  if (acts) acts.vote = show;
  addEventListener('online', () => deliver()); deliver();
  return {
    show, host(h) { given = h; },
    // Turns a menu row or button into the voting one, by giving it the thumb
    mark: html => html.replace(/ d="[^"]*"/, ` d="${UP}"`),
    // The same words in every app's Help. where: how to get there
    topic: where => ['Voting on ideas', [`${where} Tap a thumbs up for the ideas you want most and a thumbs down for ones you don’t. Then tap <b>Send my votes</b>.`, 'You have only a few thumbs up, and the screen shows how many are left. Tap a thumb again to take it back. You can change your votes any time.', '<b>Planned</b> shows ideas that have been chosen, and <b>Now live</b> shows ones already here. The list can change every Sunday. Votes help decide what comes next, but the most votes don’t always win.']],
    privacy: 'If you vote on ideas, it sends your thumbs and a random number for this phone, so each phone counts once. It doesn’t include your name or email.'
  };
})();
