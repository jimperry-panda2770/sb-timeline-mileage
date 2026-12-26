'use strict';
/* The message shown while the app is working. The same file is in every app.
   It covers the screen so nothing else can be tapped, then turns into the final message.
   Working.run('Saving…', job)       shows it until the job is finished
   Working.run('Saving…', job, 100)  the same, but only if the job takes longer than 100 thousandths of a second
   Working.done('Saved.')            the final message, with a tick. Working.fail('…') stays until it's closed */
const Working = (() => {
  const SLOW = 8000, STUCK = 70000, svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  let box = null, state = '', timers = [], next = null, shownAt = 0, held = false;
  const later = (f, ms) => timers.push(setTimeout(f, ms)), still = () => { timers.forEach(clearTimeout); timers = []; };
  function put(look, text, button) {
    if (!box) {
      box = document.createElement('dialog'); box.className = 'working'; box.innerHTML = '<span class="pic"></span><p tabindex="-1" role="status"></p><button type="button" hidden></button>'; document.body.append(box);
      box.addEventListener('cancel', e => { e.preventDefault(); if (state === 'done' || state === 'fail') off(); });
      box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); if (state === 'done' || state === 'fail') off(); } });
      box.addEventListener('close', () => { if (state && !box.open) box.showModal(); }); // the Back button can close it anyway
      box.addEventListener('click', e => { e.stopPropagation(); if (e.target.closest('button') || (state === 'done' && Date.now() - shownAt > 600)) off(); });
    }
    box.dataset.look = look; box.querySelector('.pic').innerHTML = look === 'done' ? svg('M4 12.5l5.500 5.500L20 7') : look === 'fail' ? svg('M12 4v10M12 19.500v.1') : '';
    box.querySelector('p').textContent = text; const b = box.querySelector('button'); b.hidden = !button; b.textContent = button || '';
    // Always on top, even if the app opened something else meanwhile
    const s = state; state = ''; if (box.open) box.close(); state = s; box.showModal(); (button ? b : box.querySelector('p')).focus({ preventScroll: true });
  }
  function off() {
    still(); state = ''; held = false; const then = next; next = null; if (box?.open) box.close();
    if (then) then(); else if (document.activeElement === document.body) { const open = [...document.querySelectorAll('dialog[open]')].pop(), h = (open || document).querySelector('h1[tabindex], h2[tabindex]'); h?.focus({ preventScroll: true }); }
  }
  function show(text, hold) {
    still(); next = null; held = !!hold; state = 'on'; put('on', text);
    later(() => { box.querySelector('p').textContent = `Still ${text[0].toLowerCase() + text.slice(1).replace(/…$/, '')}. Keep the app open.`; }, SLOW);
    later(() => put('on', 'This is taking longer than usual. It may still finish.', 'Close this message'), STUCK);
  }
  function end(look, text, then) {
    still(); next = then || null; held = false; shownAt = Date.now(); state = look; put(look, text, look === 'fail' ? 'OK' : '');
    if (look === 'done') later(off, Math.max(1700, Math.min(7000, 900 + 55 * text.length)));
  }
  // If the app hits a fault while working, nobody is left waiting behind the message
  addEventListener('unhandledrejection', () => { if (state === 'on' && !held) end('fail', 'Something went wrong. Check before you try again.'); });
  addEventListener('beforeunload', e => { if (held && state === 'on') e.preventDefault(); });
  return {
    get on() { return state === 'on'; }, show, off, done: (t, then) => end('done', t, then), fail: (t, then) => end('fail', t, then),
    async run(text, job, wait = 0) {
      if (state === 'on') return job();
      let late = 0; if (wait) late = setTimeout(() => { if (state !== 'on') show(text); }, wait); else show(text);
      try { return await job(); } finally { clearTimeout(late); if (state === 'on') off(); }
    }
  };
})();
