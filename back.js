'use strict';
/* The phone's Back button. The same file is in every app that has it. Never change it in one app only. Its looks are in back.css.
   It needs Working from working.js, and nothing else, so it also works in an app without kit.js.
   It closes pop-ups made with <dialog> by itself, and asks first when something was typed in one.
   Back.start({ back, depth })  back() goes back one step inside the app, or pauses a game, and answers true. On the first screen it answers false
                                depth() is how many screens deep the app is, starting at 1. say(text) is optional, for an app with its own short messages
   Back.need(n)                 call it after opening a screen, so Back has a place to return to
   Back.ask(leave)              asks before losing something typed
   A form that saves by itself as it changes gets the attribute data-saved, so it's never asked about. */
const Back = (() => {
  let app = null, at = 0, top = 0, moving = 0, want = 0, timer = 0, box = null, note = null;
  const here = () => history.state?.back ?? 0;
  const hop = n => { if (n) { moving++; at += n; history.go(n); } };
  // Entries are added, or reused when they're already there. The browser only counts one if the person has tapped something.
  function need(n) {
    if (!app) return; if (moving) { want = n; return; } if (at >= n) return;
    if (top >= n) return hop(n - at);
    while (at < n) history.pushState({ back: ++at }, ''); top = at;
  }
  /* Something typed or chosen in a box that is still on the screen. Searches don't count. */
  const first = new WeakMap(), touched = new Set(), val = i => i.type === 'checkbox' || i.type === 'radio' ? String(i.checked) : i.value;
  const counts = i => i.matches?.('input:not([type=search]):not([type=file]), textarea, select') && !i.readOnly && !i.closest('[data-saved]') && !(i.closest('#ksheet, #kfeed, #sheet') && i.matches('select, input:is([type=radio], [type=checkbox], [type=range], [type=color])'));
  addEventListener('focusin', e => { const i = e.target; if (counts(i) && !first.has(i)) first.set(i, val(i)); }, true);
  addEventListener('input', e => { if (counts(e.target)) touched.add(e.target); }, true);
  const dirty = d => { for (const i of touched) if (!i.isConnected) touched.delete(i); return [...touched].some(i => d.contains(i) && (i.type === 'radio' || val(i) !== first.get(i))); };
  // Once a pop-up closes, what was in it is settled
  addEventListener('close', e => { if (e.target instanceof HTMLDialogElement) for (const i of [...touched]) if (e.target.contains(i)) { touched.delete(i); first.delete(i); } }, true);
  function say(text) {
    if (app.say) { app.say(text); return; }
    if (!note) { note = document.createElement('div'); note.id = 'backnote'; note.setAttribute('role', 'status'); document.body.append(note); }
    note.textContent = text; note.className = text ? 'on' : ''; if (text && typeof Kit === 'object') Kit.lift?.(note);
  }
  // The pop-up on top is the one that has the focus
  const topmost = () => document.activeElement?.closest('dialog[open]') || [...document.querySelectorAll('dialog[open]')].pop();
  function ask(leave) {
    if (!box) {
      box = document.createElement('dialog'); box.id = 'leave'; box.setAttribute('aria-labelledby', 'leaveT');
      box.innerHTML = '<h2 id="leaveT" tabindex="-1">Leave without saving?</h2><p>What you entered here hasn’t been saved.</p><button type="button" class="main">Keep going</button><button type="button" class="stop">Leave without saving</button>'; document.body.append(box);
    }
    const [stay, go] = box.querySelectorAll('button'); stay.onclick = () => box.close(); go.onclick = () => { box.close(); leave(); };
    if (!box.open) box.showModal(); box.querySelector('h2').focus();
  }
  // On Android, Back closes the top pop-up by itself and sends this first. On a computer, Esc does.
  addEventListener('cancel', e => { const d = e.target; if (d instanceof HTMLDialogElement && d !== box && !d.matches('.working') && dirty(d)) { e.preventDefault(); ask(() => { if (d.open) d.close(); }); } }, true);
  function pressed(was) {
    clearTimeout(timer); const d = topmost();
    if (Working.on) return need(was);
    if (d) { if (d === box || d.matches('.working') || !dirty(d)) d.matches('.working') ? Working.off() : d.close(); else ask(() => { if (d.open) d.close(); }); return need(was); }
    if (app.back()) return need(app.depth());
    // The first screen: the next press leaves, unless the person carries on
    say('Press back again to leave.'); hop(-at); timer = setTimeout(stay, 3000);
  }
  function stay() { clearTimeout(timer); say(''); need(1); }
  function start(a) {
    if (app) return; app = a; if (history.state?.back === undefined) history.replaceState({ back: 0 }, ''); at = top = here();
    // A link to a place in the app, such as #room=…, adds an entry of its own. It isn't a press of Back.
    const link = () => { if (history.state?.back !== undefined) return false; history.replaceState({ ...history.state, back: ++at }, ''); top = at; return true; };
    addEventListener('hashchange', link);
    addEventListener('popstate', () => {
      if (link()) return;
      const was = at; at = here(); if (moving) { moving--; at = here(); if (!moving && want) { const n = want; want = 0; need(n); } return; }
      if (at > was) return hop(was - at); pressed(was);
    });
    addEventListener('pointerdown', () => { if (at < 1) stay(); }, true); need(1);
  }
  return { start, need, ask, dirty };
})();
