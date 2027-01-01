/* kit.js: the one shared kit for all of our apps. NEVER edit this file inside an app.
   What differs between apps goes in APP settings (version.js) or in the app's own files. See docs/kit.md.
   To improve it, change it in PWA-Template, raise VERSION, and copy it to each app as it is.
   The kit is kit.js, kit.css, working.js, working.css, saves.js, beta.js, back.js, back.css, vote.js, vote.css and snapshot.js. The check "npm run check:kit" compares them.

   Load version.js and working.js first. qrcode.js is optional. */
'use strict';
self.Kit = (() => {
  const VERSION = '2.3.1';
  const $ = (selector, within = document) => within.querySelector(selector);

  /* ---------- Words that are safe to put into a page ---------- */
  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ESCAPES[c]);
  // The same, for words that an app may have made safe already. It never does it twice.
  const safe = text => String(text ?? '').replace(/&(?!(?:amp|lt|gt|quot|#39);)|[<>"']/g, c => ESCAPES[c]);
  // A setting can be plain words, or a function that gives them.
  const value = setting => (typeof setting === 'function' ? setting() : setting);

  // Small settings, saved under this app's own name.
  const store = {
    get(key) { try { return JSON.parse(localStorage.getItem(`${APP.id}.${key}`)); } catch { return null; } },
    set(key, data) { try { localStorage.setItem(`${APP.id}.${key}`, JSON.stringify(data)); return true; } catch { return false; } }
  };
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
  // Apps with sign-in set self.ROLE to 'admin' or 'user'. Some older ones set self.IS_ADMIN.
  const isAdmin = () => self.ROLE === 'admin' || self.IS_ADMIN === true;

  // The "aloud" icon is from Fluent System Icons, copyright (c) Microsoft Corporation, used under the MIT License:
  // https://github.com/microsoft/fluentui-system-icons
  const ICONS = {
    help: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM9.5 9.5a2.6 2.6 0 1 1 3.7 2.5c-.8.4-1.2.9-1.2 1.7M12 16.8v.1',
    more: 'M5 12h.1M12 12h.1M19 12h.1',
    aloud: 'M14.6 2.08a1 1 0 0 1 1.32-.49c.26.14 0 0 0 0h.01l.02.02.3.16q.31.15.8.49c.65.43 1.5 1.1 2.32 2.01A10.8 10.8 0 0 1 22 13.13a1 1 0 0 1-1.98-.26 8.8 8.8 0 0 0-2.13-7.27 10 10 0 0 0-2.8-2.19 1 1 0 0 1-.49-1.33M9.92 4.63a1 1 0 0 0-1.86 0l-5.5 14a1 1 0 0 0 1.86.74L6.15 15h5.7l1.72 4.37a1 1 0 0 0 1.86-.74zM11.07 13H6.93L9 7.73zm4.38-7.4a1 1 0 0 0-.9 1.8c.3.14.8.57 1.23 1.26.42.67.72 1.48.72 2.34a1 1 0 0 0 2 0c0-1.31-.45-2.5-1.03-3.41a5.6 5.6 0 0 0-2.02-1.98',
    stop: 'M7 7h10v10H7z',
    star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2 6.4 20.3l1.2-6.3L3 9.6l6.3-.8z',
    look: 'M12 21a9 9 0 1 1 9-9c0 2-1.500 3-3 3h-2.500c-1.500 0-2 1.500-1.200 2.500c1 1.500 0 3.500-2.300 3.500zM7.500 12h.1M9.500 8h.1M14.500 8h.1M17 11.500h.1',
    save: 'M12 3.500v11m0 0l-4-4m4 4l4-4M4.500 16v4.500h15V16',
    talk: 'M4 5h16v11H11l-5 4v-4H4z',
    share: 'M12 15V3m0 0L8 7m4-4l4 4M6 11H5v10h14V11h-1',
    phone: 'M7 2.5h10v19H7zM11 18.5h2',
    news: 'M5 4h14v16H5zM8.500 8.500h7M8.500 12h7M8.500 15.500h4',
    apps: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    info: 'M12 2.8a9.2 9.2 0 1 0 0 18.4a9.2 9.2 0 1 0 0-18.4M12 11v6M12 7.2v.1',
    lock: 'M5.500 11h13v9.500h-13zM8.500 11V7.500a3.500 3.500 0 0 1 7 0V11',
    walk: 'M7 4l13 8l-13 8z',
    bin: 'M4.500 7h15M9 7V4.500h6V7M6.500 7l1 13.500h9l1-13.500M10 11v5.500M14 11v5.500',
    tick: 'M5 12.500l4.500 4.500L19 7.500',
    flag: 'M6 21V4h11l-2 4 2 4H6',
    check: 'M4.5 12.5l5 5l10-11',
    note: 'M9 18a3 3 0 1 1-6 0a3 3 0 0 1 6 0zm0 0V5l11-2v12m0 0a3 3 0 1 1-6 0a3 3 0 0 1 6 0z',
    list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1', page: 'M5 5h14v14H5z', close: 'M6 6l12 12M18 6L6 18',
    off: 'M3 3l18 18',
    gear: 'M12 15.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7zM12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7',
    speak: 'M4 9.5v5h3.5L12 18.5v-13L7.500 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11',
    refresh: 'M20 5v5h-5M20 10a8.200 8.200 0 1 0 .3 4',
    out: 'M14 4H5v16h9M10 12h11M17 8l4 4l-4 4'
  };
  // APP.icons adds an app's own icons, or replaces one of these. slash draws a line through it, for "off".
  const icon = (name, slash) => `<svg class="ico${name === 'more' ? ' fat' : ''}" viewBox="0 0 24 24" aria-hidden="true" data-safe><path${name === 'aloud' ? ' fill="currentColor" stroke="none"' : ''} d="${APP.icons?.[name] ?? ICONS[name] ?? ''}${slash ? ICONS.off : ''}"/></svg>`;

  /* ---------- The parts of the page the kit uses. It adds any that are missing ---------- */
  function part(id, tag, first) {
    let node = document.getElementById(id);
    if (!node) { node = document.createElement(tag); node.id = id; if (first) document.body.prepend(node); else document.body.append(node); }
    return node;
  }
  const update = part('update', 'div', true), sheet = part('ksheet', 'dialog'), feed = part('kfeed', 'dialog'), toastBox = part('ktoast', 'div'), sayBox = part('ksay', 'div');
  update.setAttribute('role', 'status'); sheet.setAttribute('aria-labelledby', 'sheet-title'); feed.setAttribute('aria-labelledby', 'kfeed-title');
  toastBox.removeAttribute('role'); toastBox.removeAttribute('aria-live'); toastBox.innerHTML = '<p role="status"></p>'; sayBox.className = 'sr'; sayBox.setAttribute('role', 'status'); sayBox.setAttribute('aria-live', 'assertive');

  /* ---------- Messages ---------- */
  // Tells a screen reader something without showing it.
  function say(text) { sayBox.textContent = ''; setTimeout(() => { sayBox.textContent = text; }, 60); }
  // Lifts a short message above whatever is fixed at the bottom of the screen, such as a row of tabs. Nothing to set for that.
  // A game whose buttons aren't fixed there names them: APP.above = '#controls'.
  function lift(box) {
    const put = () => {
      if (!box.isConnected) return;
      const { left, right } = box.getBoundingClientRect(), high = innerHeight; let edge = high;
      const own = APP.above ? [...document.querySelectorAll(APP.above)] : [];
      for (const node of own) { const at = node.getBoundingClientRect(); if (at.height && at.top > high / 2) edge = Math.min(edge, at.top); }
      for (let round = 0; round < 3; round++) { // a bar can sit on top of another bar
        const was = edge;
        for (const across of [.02, .25, .5, .75, .98]) for (const node of document.elementsFromPoint(left + (right - left) * across, was - 2)) {
          for (let up = node; up && up !== document.body && up !== document.documentElement; up = up.parentElement) {
            if (up === box || up.matches('dialog, #ktoast, #backnote')) break;
            if (!/^(fixed|sticky)$/.test(getComputedStyle(up).position)) continue;
            const at = up.getBoundingClientRect(); if (at.top > high / 2 && at.bottom > was - 3) edge = Math.min(edge, at.top); break;
          }
        }
        if (edge === was) break;
      }
      box.style.setProperty('--above', `${Math.round(high - edge)}px`);
    };
    put(); requestAnimationFrame(put); // once more when the screen has been drawn again
  }
  addEventListener('resize', () => { if (toastBox.className) lift(toastBox); });
  let toastTimer = 0;
  function toast(text) {
    if (Working.on) { Working.done(text); return; }
    if (!$('button', toastBox) && self.speechSynthesis) toastBox.insertAdjacentHTML('beforeend', `<button type="button" ${MARK}="read" aria-label="Read this message aloud">${icon('aloud')}</button>`);
    if ($('button.on', toastBox)) hush();
    $('p', toastBox).textContent = text; toastBox.className = 'on'; lift(toastBox); toastSoon(4500);
  }
  // It stays while it's being read, or while its button has the focus.
  function toastSoon(ms) { clearTimeout(toastTimer); toastTimer = setTimeout(() => { if ($('button.on, button:focus-visible', toastBox)) toastSoon(1000); else toastOff(); }, ms); }
  function toastOff() { clearTimeout(toastTimer); if ($('button.on', toastBox)) hush(); toastBox.className = ''; }
  // A tap closes it, and never reaches what is behind it. So does Escape.
  toastBox.addEventListener('click', event => { if (event.target.closest('button')) return; event.stopPropagation(); toastOff(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && toastBox.className && !$('dialog[open]')) toastOff(); });

  /* ---------- Buttons ---------- */
  // <button data-do="name"> runs ACTIONS.name(button, event). Apps add their own names to ACTIONS.
  // An app that already uses data-do for something else sets APP.buttons to 'k', and the kit uses data-k.
  const MARK = `data-${/^[a-z]+$/.test(APP.buttons || '') ? APP.buttons : 'do'}`;
  const ACTIONS = {};
  const button = (action, words, main) => `<button class="btn${main ? ' main' : ''}" type="button" ${MARK}="${esc(action)}">${words}</button>`;
  document.addEventListener('click', event => {
    const pressed = event.target.closest(`[${MARK}]`), name = pressed?.getAttribute(MARK);
    if (!name || !Object.hasOwn(ACTIONS, name)) return;
    if (forGrownUps(name)) askGrownUp(() => ACTIONS[name](pressed, event)); else ACTIONS[name](pressed, event);
  });

  // The speech bubble. It's on every sheet, and apps put it on their own screens. Nothing shows while feedback is off.
  const talkBtn = (look = 'rd') => (APP.inbox ? `<button class="${esc(look)}" type="button" ${MARK}="feedback" aria-label="Feedback">${icon('talk')}</button>` : '');

  /* ---------- Sheets: the panel that slides up ---------- */
  let onClose = null;
  // title is plain words. html must be the app's own code, with esc() around anything else.
  function open(title, html, closeWord = 'Close') {
    hush(); onClose = null; sheet.removeAttribute('data-safe'); sheet.removeAttribute('data-walk');
    sheet.innerHTML = `<div class="bar"><h2 id="sheet-title" tabindex="-1">${safe(title)}</h2>${speech ? `<button class="round" type="button" ${MARK}="read" aria-label="Read this aloud">${icon('aloud')}</button>` : ''}${talkBtn('round')}</div><div class="body">${html}</div><div class="foot">${button('close', safe(closeWord))}</div>`;
    if (!sheet.open) sheet.showModal();
    $('.body', sheet).scrollTop = 0; $('#sheet-title').focus({ preventScroll: true });
  }
  // Call it right after opening a sheet that shows only the app's own words. Then a picture for feedback doesn't cover them. The next sheet starts covered again.
  function allSafe() { sheet.setAttribute('data-safe', ''); }
  function close() { if (sheet.open) sheet.close(); }
  // The browser reports a close a moment later. By then another sheet may be open, and it isn't the one that closed.
  sheet.addEventListener('close', () => { if (sheet.open) return; hush(); const then = onClose; onClose = null; then?.(); });
  sheet.addEventListener('click', event => { if (event.target === sheet) close(); }); // a tap outside
  // Feedback has its own window, on top of the sheet. This closes whichever one the button is in.
  ACTIONS.close = pressed => { if (pressed && feed.contains(pressed)) feed.close(); else close(); };

  /* ---------- Walkthroughs and guides: one step on each screen ---------- */
  // Kit.walk('Show me around', [{ part, head, html }], { at, lead, words, then })
  // Back, the count and Next stay where they are, and only the step scrolls. An X closes it at any time.
  // With two or more parts, the part's name is above the step and opens a list of the parts. A longer one can also be read on one page.
  // head and part are plain words. html and lead are the app's own code, with esc() around anything else.
  // words: 'own' when every step has only the app's own words, so a picture for feedback can show them. then runs when it closes.
  let guide = null;
  // The title and the buttons beside it share one line. A title that is too long gets smaller, and never under 12 pixels: then it uses two lines, still beside the buttons.
  function fitTitle() {
    const name = $('#sheet-title'); if (!name || !sheet.hasAttribute('data-walk')) return;
    name.style.fontSize = ''; name.style.whiteSpace = 'nowrap'; let size = parseFloat(getComputedStyle(name).fontSize);
    while (name.scrollWidth > name.clientWidth && size > 12) { size = Math.max(12, size - 1); name.style.fontSize = `${size}px`; }
    if (name.scrollWidth > name.clientWidth) name.style.whiteSpace = 'normal';
  }
  const titleWatch = self.ResizeObserver ? new self.ResizeObserver(fitTitle) : null; // the screen turned, or a button came late
  function walk(title, steps, { at = 0, lead = '', words = '', then = null } = {}) {
    guide = { title, steps, at: Math.min(Math.max(Number(at) || 0, 0), steps.length - 1), lead, words, then, all: false }; drawWalk(true);
  }
  function drawWalk(first) {
    const { title, steps, at, lead, words, then, all } = guide, here = guide, last = at === steps.length - 1;
    const parts = steps.map((s, i) => [s.part, i]).filter(([p, i]) => p && (!i || steps[i - 1].part !== p)), long = parts.length > 1 || steps.length > 6;
    const one = s => `<section class="step"><h3 tabindex="-1">${safe(s.head)}</h3>${s.html}</section>`;
    const part = s => (parts.length > 1 && s.part ? `<details class="part"><summary>${safe(s.part)}</summary>${parts.map(([p, i]) => `<button class="btn${p === s.part ? ' main' : ''}" type="button" ${MARK}="walkstep" data-id="${i}">${safe(p)}</button>`).join('')}</details>` : '');
    const step = (n, text, main, off) => `<button class="btn${main ? ' main' : ''}" type="button" ${MARK}="walkstep" data-id="${n}"${off ? ' disabled' : ''}>${text}</button>`;
    open(title, all ? lead + steps.map((s, i) => (i && steps[i - 1].part === s.part ? '' : part(s)) + one(s)).join('') : (at ? '' : lead) + part(steps[at]) + one(steps[at]));
    sheet.setAttribute('data-walk', long ? 'long' : 'short'); if (words === 'own') allSafe();
    onClose = () => { if (guide === here) guide = null; then?.(); };
    const round = (action, label, picture) => `<button class="round" type="button" ${MARK}="${action}" aria-label="${label}">${icon(picture)}</button>`;
    $('.bar', sheet).insertAdjacentHTML('beforeend', (long ? round('walkall', all ? 'One step at a time' : 'See all on one page', all ? 'page' : 'list') : '') + round('close', 'Close', 'close'));
    $('.foot', sheet).innerHTML = all ? button('close', 'Finish', true) : `${step(at - 1, 'Back', false, !at)}<p>${at + 1} of ${steps.length}</p>${last ? button('close', 'Finish', true) : step(at + 1, 'Next', true)}`;
    fitTitle(); titleWatch?.disconnect(); titleWatch?.observe($('#sheet-title'));
    if (!first && !all) $('.step h3', sheet).focus({ preventScroll: true }); // a screen reader says the new step
  }
  ACTIONS.walkstep = pressed => {
    if (!guide) return;
    guide.at = Math.min(Math.max(Number(pressed.dataset.id) || 0, 0), guide.steps.length - 1);
    if (!guide.all) { drawWalk(); return; }
    for (const list of sheet.querySelectorAll('.part')) list.open = false; // on one page, a part is scrolled to
    const step = sheet.querySelectorAll('.step')[guide.at], name = step.previousElementSibling; (name?.matches('.part') ? name : step).scrollIntoView(); $('h3', step).focus({ preventScroll: true });
  };
  ACTIONS.walkall = () => { if (!guide) return; guide.all = !guide.all; drawWalk(true); };

  // Asks before something that matters. Nothing happens unless the person taps the yes button.
  let yes = null;
  function ask(title, text, yesWord, then, { danger = false } = {}) {
    open(title, `<p>${safe(text)}</p><button class="btn main${danger ? ' bad' : ''}" type="button" ${MARK}="askyes">${safe(yesWord)}</button>`, 'Cancel');
    yes = then; onClose = () => { yes = null; };
  }
  ACTIONS.askyes = () => { const then = yes; yes = null; close(); then?.(); };

  // One line in a menu. text and now are plain words. id is passed on as data-id.
  const row = (picture, text, action, now = '', id = '') => `<button class="line" type="button" ${MARK}="${esc(action)}"${id === '' ? '' : ` data-id="${esc(id)}"`}>${icon(picture)}<span>${safe(text)}</span>${now ? `<small>${safe(now)}</small>` : ''}</button>`;

  /* ---------- For grown-ups: a question in front of some parts of a children's game ---------- */
  // APP.grownUps = { actions: ['share', 'apps'], text: 'This part has …' } puts those buttons behind the question.
  // ACTIONS.grown opens ACTIONS.grownmenu, the app's own menu for grown-ups. The answer holds for ten minutes.
  let grownUntil = 0;
  const forGrownUps = name => Date.now() >= grownUntil && !!APP.grownUps?.actions?.includes(name);
  function askGrownUp(then) {
    const a = 3 + Math.floor(Math.random() * 6), b = 6 + Math.floor(Math.random() * 4);
    open('For grown-ups', `<form id="kgq" data-saved><p>${safe(APP.grownUps?.text || 'This part has backups, sharing and links to our other apps.')}</p><label class="field">What is ${a} times ${b}?<input name="n" inputmode="numeric" autocomplete="off"></label><p class="err" role="alert"></p><button class="btn main" type="submit">Continue</button></form>`);
    $('#kgq').addEventListener('submit', event => {
      event.preventDefault();
      if (Number(event.target.elements.n.value) === a * b) { grownUntil = Date.now() + 6e5; close(); then(); } else $('.err', event.target).textContent = 'That’s not it. Try again.';
    });
  }
  ACTIONS.grown = () => { const then = () => ACTIONS.grownmenu?.(); if (Date.now() < grownUntil) then(); else askGrownUp(then); };

  /* ---------- Read aloud, with the device's own voices ---------- */
  // Only voices stored on this device: some others send the words over the internet.
  const speech = self.speechSynthesis;
  let reading = 0;
  function ownVoice() {
    const own = (speech?.getVoices() || []).filter(v => v.localService && /^en/i.test(v.lang));
    return own.find(v => v.default) || own.find(v => /^en.US/i.test(v.lang)) || own[0];
  }
  // kit.css hides the read aloud buttons, and anything with the class "needs-voice", when there is no such voice.
  const checkVoices = () => { document.documentElement.dataset.voice = ownVoice() ? 'yes' : 'no'; };
  checkVoices(); speech?.addEventListener?.('voiceschanged', checkVoices); setTimeout(checkVoices, 1500);

  function utter(text, then) {
    const voice = ownVoice(); if (!voice) return false;
    const words = new SpeechSynthesisUtterance(text);
    words.voice = voice; words.lang = voice.lang; if (then) { words.onend = () => then(true); words.onerror = () => then(false); }
    speech.speak(words); return true;
  }
  // Says a few words now, such as a bingo call. Returns false when the device has no voice of its own.
  function speak(text, then) { if (!ownVoice()) return false; hush(); return utter(text, then); }

  // Stops reading. APP.hushed(button) lets the app put its own button back.
  function hush() {
    reading++; try { speech?.cancel(); } catch { /* nothing to stop */ }
    for (const node of document.querySelectorAll('.now-reading')) node.classList.remove('now-reading');
    const pressed = $(`[${MARK}=read].on`);
    if (pressed) { pressed.classList.remove('on'); pressed.innerHTML = icon('aloud'); pressed.setAttribute('aria-label', pressed.dataset.label || 'Read this aloud'); }
    APP.hushed?.(pressed);
  }

  // What a piece of the screen says, without hidden words or the names of buttons inside it.
  function wordsIn(node) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), out = [];
    for (let text; (text = walker.nextNode());) {
      const parent = text.parentElement, inside = parent.closest('button, a.btn, select, svg, [aria-hidden=true], .sr, .hide');
      const counts = !inside || inside === node || !node.contains(inside) || inside.matches('.item, .line, .ln, h2 *, h3 *');
      if (text.data.trim() && counts && parent.checkVisibility?.() !== false) out.push(text.data.trim());
    }
    return out.join(' ').replace(/ ([,.])/g, '$1');
  }
  // Reads the sheet or screen the button is in. data-read="…" on an element gives different words to say.
  // APP.readParts adds more pieces to read as one, such as '.card'. APP.readBox adds places a button can read by itself.
  ACTIONS.read = pressed => {
    if (pressed.classList.contains('on') || !ownVoice()) { hush(); return; }
    hush();
    const more = APP.readParts ? `,${APP.readParts}` : '', whole = `[data-read],li,p,label,.nums > div,button.ln${more}`;
    const run = reading, box = pressed.closest(`dialog,.sheet,#ktoast${APP.readBox ? `,${APP.readBox}` : ''}`) || $('#main') || $('main') || $('#app') || document.body;
    const parts = [...box.querySelectorAll(`h1,h2,h3,summary,dt,dd,small,tr,.line,.big,.alt,${whole}`)].filter(node => (node.offsetParent || node.closest('dialog')) && !node.closest('.foot, [aria-hidden=true]') && !node.parentElement.closest(whole));
    pressed.dataset.label = pressed.getAttribute('aria-label'); pressed.classList.add('on'); pressed.innerHTML = icon('stop'); pressed.setAttribute('aria-label', 'Stop reading');
    let i = 0;
    const next = () => {
      if (run !== reading) return;
      parts[i - 1]?.classList.remove('now-reading');
      const node = parts[i++]; if (!node) { hush(); return; }
      const text = (node.dataset.read || wordsIn(node)).trim(); if (!text) { next(); return; }
      node.classList.add('now-reading'); node.scrollIntoView({ block: 'nearest' });
      if (!utter(text, fine => { if (run !== reading) return; if (fine) next(); else hush(); })) hush();
    };
    next();
  };
  const readBtn = (label = 'Read this aloud') => (speech ? `<button class="rd" type="button" ${MARK}="read" aria-label="${esc(label)}">${icon('aloud')}</button>` : '');

  /* ---------- Feedback and ratings: kept on the device until they have been received ---------- */
  // Off while APP.inbox is blank: nothing is sent, and nothing is stored to send later.
  const KINDS = ['Idea', 'Problem', 'Question', 'Comment'], STARS = ['', 'Not good', 'Could be better', 'It’s okay', 'Good', 'Love it'];
  const CANT_SAVE = 'This device wouldn’t save it. Check that private browsing is off.';
  // A random number that stays with this device, so several messages can be seen as one person's.
  // APP.lastingNumber = false sends a new one each time instead, so nothing can be tied to a device or an earlier message.
  const lasting = () => APP.lastingNumber !== false;
  function phoneId() { if (!lasting()) return newId(); let id = store.get('phone'); if (!id) store.set('phone', id = newId()); return id; }

  // Puts a message in line to be sent. Returns false when it couldn't be kept, or feedback is off.
  function queue(message) {
    if (!APP.inbox) return false;
    const box = store.get('outbox') || [];
    box.push({ app: APP.id, id: newId(), phone: phoneId(), version: APP.version, stars: 0, admin: isAdmin(), ...message });
    return store.set('outbox', box.slice(-20));
  }

  let sending = null;
  // Sends what is waiting, oldest first. Resolves to how many are still waiting.
  function sendBox() {
    if (!APP.inbox) return Promise.resolve(0);
    sending ||= (async () => {
      let box = store.get('outbox') || [];
      while (box.length) {
        let received = false, reply = null;
        try {
          const answer = await fetch(APP.inbox, { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(box[0]), signal: AbortSignal.timeout(20000) });
          reply = await answer.json(); received = reply.ok === true;
        } catch { /* no signal: it stays in the box */ }
        // The words matter more than the picture, so they are tried again without it.
        if (!received && box[0].picture && /too long/i.test(reply?.error || '')) { delete box[0].picture; store.set('outbox', box); continue; }
        if (!received) break;
        const { id } = box[0]; box = (store.get('outbox') || []).filter(m => m.id !== id); store.set('outbox', box);
      }
      return box.length;
    })().finally(() => { sending = null; });
    return sending;
  }
  addEventListener('online', () => { sendBox(); });

  // For an app with its own feedback screen: sends the stars and comment, and nothing else.
  async function sendRating({ stars, kind, comment }) {
    const had = store.get('stars') || 0; if (!comment && (!stars || stars === had)) return sendBox();
    if (queue({ stars: stars === had ? 0 : stars || 0, kind: comment ? kind : 'Rating', comment: comment || '' }) && stars) store.set('stars', stars);
    return sendBox();
  }

  // The form opens on top of whatever is on the screen, so nothing half typed there is lost.
  function fillFeed(html, closeWord, extra = '') {
    feed.innerHTML = `<div class="bar"><h2 id="kfeed-title" tabindex="-1">Feedback</h2>${speech ? `<button class="round" type="button" ${MARK}="read" aria-label="Read this aloud">${icon('aloud')}</button>` : ''}</div><div class="body">${html}</div><div class="foot${extra ? ' duo' : ''}">${button('close', closeWord)}${extra}</div>`;
    if (!feed.open) feed.showModal();
    $('.body', feed).scrollTop = 0; $('#kfeed-title').focus({ preventScroll: true });
  }
  feed.addEventListener('close', () => { if (!feed.open) hush(); });
  // A tap outside closes it, unless something has been typed.
  feed.addEventListener('click', event => { if (event.target === feed && !$('textarea', feed)?.value.trim()) feed.close(); });

  // With snapshot.js, the kit takes the picture by itself. Everything in it is covered unless it's marked safe. See docs/kit.md.
  const LEFT_OUT = '#update, #ktoast, #kfeed, #leave, #backnote, .working, .sr';
  function screenPicture(pressed) {
    if (APP.picture) return APP.picture(pressed);
    if (typeof Snapshot !== 'object') return '';
    return Snapshot.take(APP.leaveOut ? `${LEFT_OUT}, ${APP.leaveOut}` : LEFT_OUT) ? Snapshot.data() : '';
  }
  const pictureCovered = () => typeof Snapshot === 'object' && Snapshot.covered();
  let about = '', shot = ''; // from the screen Feedback was opened on, and kept for Send another
  ACTIONS.feedback = pressed => {
    if (!APP.inbox) { open('Feedback', '<p>Feedback isn’t set up for this app yet. Nothing is sent.</p>'); return; }
    if (Working.on) return;
    hush();
    // APP.context() gives a few words about the app, such as the level. Never about the person. They can untick it.
    // The picture of the screen is never sent unless they tick the box.
    if (!feed.open) { about = String(APP.context?.(pressed) || '').slice(0, 500); const given = screenPicture(pressed); shot = typeof given === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(given) ? given : ''; }
    const had = store.get('stars') || 0, waiting = (store.get('outbox') || []).length, most = APP.max || 1000, once = newId(), careful = value(APP.careful);
    fillFeed(`<form id="fb"><fieldset class="stars"><legend>How do you like it?</legend>${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="stars" value="${n}" ${n === had ? 'checked' : ''}><span class="sr">${n} ${n === 1 ? 'star' : 'stars'}: ${STARS[n]}</span>${icon('star')}</label>`).join('')}<output>${had ? STARS[had] : 'Tap a star'}</output></fieldset>
      <fieldset class="seg two"><legend>What would you like to tell us?</legend>${KINDS.map((kind, i) => `<label><input type="radio" name="kind" value="${kind}" ${i ? '' : 'checked'}><span>${kind}</span></label>`).join('')}</fieldset>
      <label class="field"><span>Comment <span class="soft">(optional)</span></span><textarea name="comment" rows="3" maxlength="${most}"></textarea></label>
      ${about ? `<label class="check"><input type="checkbox" name="about" checked><span>${safe(APP.contextLabel || 'Include where I was in the app')}<small>${esc(about)}</small></span></label>` : ''}
      ${shot ? `<div class="shot"><label class="check"><input type="checkbox" name="picture"><span>Add this picture of the screen<small>Tap the picture to see all of it.${pictureCovered() ? ' Words and photos are covered.' : ''}</small></span></label><button class="thumb" type="button" aria-label="Show the whole picture" aria-expanded="false"><img src="${shot}" alt="The screen you were on"></button></div><p class="soft small">Add the picture only if it helps show what you’re telling us about.</p>` : ''}
      <p class="err" role="alert"></p><p class="soft small">Sends your stars, comment${lasting() ? ', the app’s version and a random number for this device' : ' and the app’s version'}. No name or email.${careful ? ` ${safe(careful)}` : ''}${waiting ? ` ${waiting} waiting to be sent.` : ''}</p></form>`, 'Cancel', '<button class="btn main" type="submit" form="fb">Send</button>');
    const form = $('#fb'), problem = $('.err', form), send = $('.foot .main', feed), thumb = $('.thumb', form);
    const tell = text => { problem.textContent = text; problem.scrollIntoView({ block: 'nearest' }); };
    thumb?.addEventListener('click', () => { const big = thumb.classList.toggle('big'); if (big) $('.body', feed).scrollTop = 0; thumb.setAttribute('aria-expanded', big); thumb.setAttribute('aria-label', big ? 'Make the picture small again' : 'Show the whole picture'); });
    form.addEventListener('input', event => { problem.textContent = ''; if (event.target.name === 'stars') $('output', form).textContent = STARS[event.target.value]; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const data = new FormData(form), stars = Number(data.get('stars')) || 0, comment = data.get('comment').trim().slice(0, most), kind = data.get('kind');
      if (!comment && (!stars || stars === had)) { tell(stars ? 'Change your stars or add a comment.' : 'Tap a star or write a comment.'); return; }
      send.disabled = true;
      // Some apps also keep it in the app, so it can be answered there. That comes first.
      if (comment && APP.also) { try { await APP.also({ id: once, kind, comment }); } catch (error) { tell(error.message); send.disabled = false; return; } }
      const message = { id: once, stars: stars === had ? 0 : stars, kind: comment ? kind : 'Rating', comment, ...(about && data.get('about') ? { details: about } : {}) }, picture = shot && data.get('picture') ? { picture: shot } : null;
      // When space runs low, the picture is left out and the words are still kept.
      const whole = picture && queue({ ...message, ...picture });
      if (!whole && !queue(message)) { tell(CANT_SAVE); send.disabled = false; return; }
      if (stars) store.set('stars', stars);
      Working.show('Sending…'); const left = await sendBox();
      fillFeed(`<p>Is there anything else you’d like to tell us?</p>${button('feedback', 'Send another', true)}`, 'Done');
      Working.done(left ? 'Saved. It will be sent later, by itself.' : picture && !whole ? 'Sent, but without the picture. This device is low on space.' : 'Sent. Thank you!');
    });
  };

  /* ---------- Share and install ---------- */
  // Draws a QR code for any address, or nothing when qrcode.js isn't included.
  function qr(address) {
    if (typeof self.qrcode !== 'function') return '';
    const code = self.qrcode(0, 'M'); code.addData(address); code.make();
    const size = code.getModuleCount(); let dots = '';
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) dots += `M${x + 4} ${y + 4}h1v1h-1z`;
    return `<svg class="qr" viewBox="0 0 ${size + 8} ${size + 8}" role="img" aria-label="QR code that opens ${safe(APP.name)}"><path fill="#fff" d="M0 0h${size + 8}v${size + 8}H0z"/><path fill="#000" d="${dots}"/></svg>`;
  }
  // APP.qr is a picture of the code, such as 'qr.svg', for an app without qrcode.js.
  const qrPicture = () => qr(APP.url) || (APP.qr ? `<img class="qr" src="${esc(APP.qr)}" alt="QR code that opens ${safe(APP.name)}" width="230" height="230">` : '');
  async function shareText(text, url = APP.url) {
    if (navigator.share) { try { await navigator.share({ title: APP.name, text, url }); return; } catch (error) { if (error.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${text} ${url}`); close(); toast('Copied. Paste it into a message.'); } catch { close(); toast(url); }
  }
  ACTIONS.share = () => { const code = qrPicture(); open('Share this app', `${code ? `${code}<p class="center">Someone nearby can point their camera at this.</p>` : ''}${button('sharelink', 'Send the link', true)}`); allSafe(); };
  ACTIONS.sharelink = () => shareText(APP.invite || `Try ${APP.name}.`);

  let offer = null; // the browser's own install question, when it has one
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); offer = event; });
  addEventListener('appinstalled', () => { offer = null; toast(`Installed. Look for ${APP.name} on your Home Screen.`); });
  ACTIONS.install = () => {
    if (installed()) { open('Put it on your phone', '<p>It’s already installed. You’re using it now.</p>'); return; }
    const agent = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1), android = /Android/.test(agent);
    const ways = [
      ['Android phone', ['Open this page in Chrome.', 'Tap the three dots at the top right.', 'Tap <b>Add to Home screen</b> or <b>Install app</b>.'], android],
      ['iPhone or iPad', ['Open this page in Safari.', 'Tap the Share button, the square with an arrow pointing up.', 'Tap <b>Add to Home Screen</b>.'], apple],
      ['Computer', ['Open this page in Chrome or Edge.', 'Click the install icon at the right end of the address bar.'], !apple && !android]
    ].sort((a, b) => b[2] - a[2]);
    // APP.offline = false is for an app that needs a signal, such as one with sign-in.
    open('Put it on your phone', `<p>It opens from its own icon and works ${APP.offline === false ? 'like any other app' : 'without a signal'}.</p>${offer ? button('installnow', 'Install now', true) : ''}${ways.map(([name, steps], i) => `<details ${i ? '' : 'open'}><summary>${name}</summary><ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol></details>`).join('')}`); allSafe();
  };
  ACTIONS.installnow = async () => { const question = offer; offer = null; close(); if (question) { question.prompt(); try { await question.userChoice; } catch { /* closed */ } } };

  /* ---------- Help, credits and what's new ---------- */
  // True when version a is higher than version b.
  function newer(a, b) {
    const x = String(a).split('.'), y = String(b).split('.');
    for (let i = 0; i < 3; i++) { const m = Number(x[i]) || 0, n = Number(y[i]) || 0; if (m !== n) return m > n; }
    return false;
  }
  // An item can be plain words for everyone, or { admin: '…' }, { user: '…' } or { child: '…' } for one kind of person.
  const itemsOf = note => [...note.items.flatMap(t => (typeof t === 'string' ? t : t[self.ROLE] || (self.ROLE === 'user' && t.child) || [])), ...(isAdmin() && note.admin || [])];
  const notesHtml = (list, from) => list.map((n, i) => { const fresh = from && newer(n.version, from); return `<details ${!i || fresh ? 'open' : ''}><summary>Version ${esc(n.version)}, ${esc(n.date)}${fresh ? ' <span class="fresh">New</span>' : ''}</summary><ul>${itemsOf(n).map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>`; }).join('');

  // topics: [['Title', ['Paragraph', …]], …], written by the app. lead: buttons to show first.
  // extra, and APP.helpExtra: longer topics that only show up in a search.
  function help(topics, lead = '', extra = []) {
    open('Help', `<p class="ver" data-read="${safe(APP.name)}, version ${esc(APP.version)}">Version ${esc(APP.version)}</p><label class="field"><span class="sr">Search Help</span><input id="hs" type="search" placeholder="Search Help" autocomplete="off"></label><div id="hl">${lead}${topics.map(([title, body]) => `<details class="topic" name="help"><summary>${title}</summary>${body.map(p => `<p>${p}</p>`).join('')}</details>`).join('')}${row('news', 'What’s new', 'news')}</div><p id="hn" class="soft" hidden>Nothing found. Try a different word.</p>`);
    const list = $('#hl', sheet), all = list.innerHTML, news = APP.notes.flatMap(n => itemsOf(n).map(t => [`Version ${n.version}`, t])), everything = [...topics, ...extra, ...(value(APP.helpExtra) || [])];
    // Only the words people see. A <template> reads the writing without showing it or running anything in it.
    const plain = html => { const box = document.createElement('template'); box.innerHTML = html; return box.content.textContent.toLowerCase(); };
    const words = everything.map(([title, body]) => plain(`<p>${title}</p> ${body.map(p => `<p>${p}</p>`).join(' ')}`));
    $('#hs', sheet).addEventListener('input', event => {
      const wanted = event.target.value.trim().toLowerCase();
      if (!wanted) { list.innerHTML = all; $('#hn').hidden = true; return; }
      const hits = everything.filter((_, i) => words[i].includes(wanted)), inNews = news.filter(([, t]) => t.toLowerCase().includes(wanted));
      list.innerHTML = hits.map(([title, body]) => `<h3>${title}</h3>${body.map(p => `<p>${p}</p>`).join('')}`).join('') + inNews.map(([title, t]) => `<h3>${esc(title)}</h3><p>${esc(t)}</p>`).join('');
      const count = hits.length + inNews.length; $('#hn').hidden = count > 0; say(count ? `${count} found` : 'Nothing found');
    });
  }
  ACTIONS.apps = () => { if (!APP.more) return; const link = document.createElement('a'); link.href = APP.more; link.target = '_blank'; link.rel = 'noopener'; link.click(); };
  // Behind the grown-ups question it is a button, because a plain link would skip the question.
  const moreLink = () => (!APP.more ? '' : APP.grownUps?.actions?.includes('apps') ? button('apps', 'See more of our apps') : `<p><a class="btn" href="${esc(APP.more)}" target="_blank" rel="noopener">See more of our apps</a></p>`);
  ACTIONS.credits = () => { open('About this app', `<p class="by">Made by Jim Perry and Claude.</p><dl><dt>Jim Perry</dt><dd>The idea, the decisions and the testing</dd><dt>Claude</dt><dd>The design, code and writing. Claude is an AI made by Anthropic.</dd></dl>${APP.thanks ? `<p>${safe(APP.thanks)}</p>` : ''}${moreLink()}<p class="soft small">${safe(APP.name)}, version ${esc(APP.version)}</p>`); allSafe(); };

  /* ---------- Updates: a new version downloads quietly, then waits for a yes ---------- */
  const AWAY = 10 * 60 * 1000; // looks for an update after ten minutes away
  let registration = null, ready = null, wanted = false, cameFrom = null;
  const updateBar = html => { update.innerHTML = html ? `<div class="up">${html}</div>` : ''; };

  ACTIONS.news = () => { open('What’s new', `<p>You have version ${esc(APP.version)}.</p>${ready ? `<h3>Ready to install</h3>${notesHtml(ready.notes.filter(n => newer(n.version, APP.version)), APP.version)}${button('update', 'Update now', true)}<h3>Already installed</h3>` : ''}${notesHtml(APP.notes, cameFrom)}${ready ? '' : button('check', 'Check for an update')}`); allSafe(); };

  // Shows "Update ready". A game with APP.busy() holds it back, and calls this at a good moment.
  function banner() {
    if (!ready) { updateBar(''); return; }
    const main = ready.notes.find(n => newer(n.version, APP.version))?.main || 'Small fixes.';
    updateBar(`<p><b>Update ready: ${esc(APP.version)} to ${esc(ready.version)}</b><br>${esc(main)}</p><div>${button('update', 'Update now', true)}${button('news', 'What’s new')}${button('later', 'Later')}</div>`);
  }
  ACTIONS.later = () => { updateBar(''); };
  ACTIONS.reload = () => { location.reload(); };

  ACTIONS.update = () => {
    const waiting = registration?.waiting;
    if (!waiting) { location.reload(); return; }
    if (APP.beforeUpdate?.() === false) return; // the app can finish saving first, or say not now
    wanted = true; Working.show('Updating…'); waiting.postMessage('update');
    // The page reloads by itself when the new version takes over. If it never does, nothing is lost.
    setTimeout(() => { if (!wanted) return; if (!registration.waiting) { location.reload(); return; } wanted = false; Working.fail('The update didn’t finish. Your information is safe. Close the app completely, then open it again.'); }, 12000);
  };

  ACTIONS.check = async () => {
    if (!registration) { toast('Updates aren’t available in this browser.'); return; }
    Working.show('Checking for updates…'); let missed = false;
    try { await registration.update(); await new Promise(done => setTimeout(done, 2500)); } catch { missed = true; }
    if (missed) Working.fail('Couldn’t check. Try again with a signal.');
    else Working.done(ready ? 'An update is ready.' : registration.installing ? 'An update is on its way. A message will say when it’s ready.' : 'You have the latest version.');
  };

  async function found(worker) {
    const app = await new Promise(done => { const line = new MessageChannel(); line.port1.onmessage = e => done(e.data); worker.postMessage('about', [line.port2]); setTimeout(() => done(null), 3000); });
    if (!app || typeof app.version !== 'string' || !Array.isArray(app.notes)) return;
    // The page can already be the new version, such as after a reload that skipped the saved copy.
    if (app.version === APP.version) { worker.postMessage('update'); return; }
    ready = app; if (APP.busy?.()) APP.waiting?.(); else banner();
  }

  // Call once, after the first screen is drawn. before: the version last seen, for an app that kept it somewhere else.
  function startUpdates(before) {
    const last = store.get('version') || before;
    if (last && newer(APP.version, last)) { cameFrom = last; updateBar(`<p><b>Updated to version ${esc(APP.version)}</b><br>${esc(APP.notes[0].main)}</p><div>${self.Beta?.button() ?? ''}${button('news', 'What’s new')}${button('later', 'OK')}</div>`); }
    store.set('version', APP.version); sendBox();
    if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (wanted) { wanted = false; location.reload(); return; }
      // Another window installed the update. This one keeps its place until the person is ready.
      if (had) updateBar(`<p><b>The app was updated in another window.</b><br>Reload this one when you’re ready.</p><div>${button('reload', 'Reload', true)}</div>`);
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => {
      registration = r;
      if (r.waiting && had) found(r.waiting);
      r.addEventListener('updatefound', () => {
        const worker = r.installing;
        // A failed download becomes "redundant" and is dropped. The current version keeps working.
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) found(worker); });
      });
      let left = document.hidden ? Date.now() : 0;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { left = Date.now(); return; }
        if (left && Date.now() - left >= AWAY) { r.update().catch(() => {}); sendBox(); }
        left = 0;
      });
    }).catch(() => { /* the app still works, but not without a signal */ });
  }

  /* ---------- Colors and text size ---------- */
  const TEXTS = { normal: 'Standard', large: 'Large', xl: 'Larger', xxl: 'Largest' }, MODES = { auto: 'System', light: 'Light', dark: 'Dark' };
  const group = (kind, label, inside) => (label ? `<fieldset class="${kind}"><legend>${safe(label)}</legend>${inside}</fieldset>` : `<div class="${kind}">${inside}</div>`);
  // A row of choices: { value: 'Words' }.
  const seg = (name, choices, now, label) => group(`seg${Object.keys(choices).length === 4 ? ' two' : ''}`, label, Object.entries(choices).map(([key, text]) => `<label><input type="radio" name="${esc(name)}" value="${esc(key)}" ${key === now ? 'checked' : ''}><span>${safe(text)}</span></label>`).join(''));
  // Theme tiles. The app draws each swatch in its own styles, as .sw-value
  const looks = (choices, now, label) => group('looks', label, Object.entries(choices).map(([key, text]) => `<label class="sw-${esc(key)}"><input type="radio" name="look" value="${esc(key)}" ${key === now ? 'checked' : ''}><i aria-hidden="true"></i><span>${safe(text)}</span></label>`).join(''));
  const tick = (name, on, text) => `<label class="check"><input type="checkbox" name="${esc(name)}" ${on ? 'checked' : ''}><span>${safe(text)}</span></label>`;

  // With APP.looks = { key: 'Name', … }, the kit has the whole screen, and keeps the choice. The first look is the standard one.
  // Without it, the app has its own screen, and can still use the pieces above.
  let chosen = null;
  if (APP.looks) {
    const kept = store.get('look') || {}, pick = (set, key) => (Object.hasOwn(set, key ?? '') ? key : Object.keys(set)[0]);
    chosen = { look: pick(APP.looks, kept.look), mode: pick(MODES, kept.mode), text: pick(TEXTS, kept.text), contrast: kept.contrast === true };
    const paint = () => Object.assign(document.documentElement.dataset, { look: chosen.look, mode: chosen.mode, text: chosen.text, contrast: chosen.contrast ? 'high' : 'normal' });
    paint();
    ACTIONS.look = () => {
      open('Colors and text size', `<form id="lookf" data-saved>${looks(APP.looks, chosen.look, 'Color theme')}${seg('mode', MODES, chosen.mode, 'Light or dark')}${seg('text', TEXTS, chosen.text, 'Text size')}${tick('contrast', chosen.contrast, 'High contrast')}${APP.fixed ? `<p class="soft small">${safe(value(APP.fixed))}</p>` : ''}</form>`, 'Done'); allSafe();
      const form = $('#lookf'); form.addEventListener('submit', event => event.preventDefault());
      form.addEventListener('change', () => {
        const d = new FormData(form); chosen = { look: d.get('look'), mode: d.get('mode'), text: d.get('text'), contrast: d.has('contrast') };
        paint(); if (!store.set('look', chosen)) toast(CANT_SAVE); APP.resized?.();
      });
    };
  }
  const lookName = () => (chosen ? APP.looks[chosen.look] : '');

  /* ---------- Files ---------- */
  // Hands the person a file. Works without a signal. Words are saved as they are.
  // Anything else is a game's progress, saved with the app's name so that readFile can check it.
  function saveFile(data, name, type = 'application/json') {
    const text = typeof data === 'string' ? data : JSON.stringify({ app: APP.id, version: APP.version, save: data });
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 9000);
  }
  // Reads a game's file back from an <input type="file">. Gives null if it isn't from this app. The game still has to check what is in it.
  async function readFile(input) { try { const file = JSON.parse(await input.files[0].text()); return file?.app === APP.id && file.save && typeof file.save === 'object' ? file.save : null; } catch { return null; } }
  // The backup part of a game's settings. The game adds ACTIONS.bksave, and listens to #bkload.
  const backupHtml = what => `<p>Saves ${safe(what)} to a small file, so you can bring them back or move to a new phone.</p>${button('bksave', 'Save a backup')}<label class="btn filel">Bring back a backup<input type="file" id="bkload" accept=".json,application/json"></label><p class="soft small">Bringing one back replaces what’s on this phone.</p>`;

  /* ---------- Things for the admin to do, in an app with sign-in ---------- */
  // A task is { id, title, steps: [...], url, open } or has go: 'action' in place of url. Ones in APP.tasks are ticked off by hand.
  // Ones from APP.checks() go away by themselves once they're done.
  const allTasks = () => (!isAdmin() ? [] : [...(APP.checks?.() || []).map(t => ({ ...t, auto: true })), ...(APP.tasks || [])]);
  const tasksDone = () => store.get('tasks') || {}, openTasks = () => allTasks().filter(t => t.auto || !tasksDone()[t.id]);
  const hidden = new Set(); // until the app is opened again
  const taskHtml = t => `<div class="task"><h3>${esc(t.title)}</h3><ol>${t.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><div class="duo">${/^https:\/\//.test(t.url || '') ? `<a class="btn main" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.open || 'Open Google')}</a>` : ''}${t.go ? button(t.go, esc(t.open), true) : ''}${t.auto ? '' : `<button class="btn" type="button" ${MARK}="taskdone" data-id="${esc(t.id)}">Done</button>`}</div></div>`;
  // The card to show at launch. Empty when there is nothing to do.
  function taskCard() {
    const list = openTasks().filter(t => !hidden.has(t.id));
    return list.length ? `<section class="kcard" aria-label="For you to do"><h2>${list.length === 1 ? 'One thing' : `${list.length} things`} for you to do</h2><p>${list.map(t => esc(t.title)).join('. ')}.</p><div class="duo">${button('tasks', 'Show me how', true)}${button('tasklater', 'Later')}</div></section>` : '';
  }
  ACTIONS.tasks = () => {
    const list = openTasks(), done = tasksDone(), was = (APP.tasks || []).filter(t => done[t.id]);
    open('For you to do', `${list.length ? list.map(taskHtml).join('') : '<p>Nothing right now. If an update ever needs you to do something in Google, it shows here and when you open the app.</p>'}${was.length ? `<h3>Finished</h3><ul>${was.map(t => `<li>${esc(t.title)} <span class="soft">${esc(done[t.id])}</span></li>`).join('')}</ul>` : ''}`);
  };
  ACTIONS.taskdone = pressed => {
    store.set('tasks', { ...tasksDone(), [pressed.dataset.id]: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) });
    ACTIONS.tasks(); for (const card of document.querySelectorAll('.kcard')) card.outerHTML = taskCard(); APP.redraw?.();
  };
  ACTIONS.tasklater = () => { for (const t of openTasks()) hidden.add(t.id); for (const card of document.querySelectorAll('.kcard')) card.remove(); APP.redraw?.(); };

  // For sign-in that ends when the app hasn't been opened for a while. True when it has been longer than that many days.
  function unused(days) { const last = store.get('used'); store.set('used', Date.now()); return !!last && Date.now() - last > days * 864e5; }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && store.get('used')) store.set('used', Date.now()); });

  return {
    VERSION, MARK, $, esc, safe, store, newId, phoneId, isAdmin, ICONS, icon, say, toast, lift, ACTIONS, open, walk, allSafe, close, ask, row, button, sheet, whenClosed(then) { onClose = then; }, feed,
    speech, speak, hush, readBtn, wordsIn, KINDS, STARS, WORDS5: STARS, CANT_SAVE, queue, sendBox, sendRating, qr, shareText, installed, talkBtn,
    newer, notesFor: itemsOf, help, banner, startUpdates, TEXTS, MODES, seg, looks, tick, lookName, saveFile, readFile, backupHtml, taskCard, openTasks, unused
  };
})();
