'use strict';
/* Makes a small picture of the app's own screen by painting its parts again. The same file can be used in any app.
   It can only see this page. Every word, photo, drawing and QR code is covered, except inside a part marked data-safe.
   Mark only what never changes from person to person, such as button names and headings the app wrote itself.
   Anything marked data-private is covered even inside a safe part, and boxes people type in are always drawn empty.
   Checkboxes and round choices show, but whether they are ticked only shows inside a safe part.
   An app that shows nothing private can set APP.pictures = 'open', and then only data-private is covered.
   Snapshot.take(skip)  paints what's showing now, with any open pop-ups. skip: a selector for menus and messages to leave out
   Snapshot.data(max)   gives back the last picture as text no longer than max, or '' if there isn't one */
const Snapshot = (() => {
  let last = null;
  const num = v => parseFloat(v) || 0, clear = c => !c || c === 'none' || c === 'transparent' || /^rgba.*, 0\)$/.test(c);
  const covered = () => self.APP?.pictures !== 'open'; // an app that forgets the setting is covered
  function words(g, node, s, safe) {
    const t = node.data, range = document.createRange(), lines = [];
    for (const m of t.matchAll(/\S+/g)) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length); const r = range.getBoundingClientRect(); if (!r.width) continue;
      const l = lines.at(-1); if (l && Math.abs(l.top - r.top) < 3) { l.text += ' ' + m[0]; l.right = r.right; } else lines.push({ text: m[0], right: r.right, left: r.left, top: r.top, height: r.height });
    }
    if (!safe) { g.save(); g.globalAlpha *= .35; g.fillStyle = s.color; for (const l of lines) { g.fillRect(l.left, l.top + l.height * .2, Math.max(l.right - l.left, 4), l.height * .6); } g.restore(); return; }
    g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; g.fillStyle = s.color; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    for (const l of lines) { const f = g.measureText(l.text); g.fillText(l.text, l.left, l.top + (l.height + f.fontBoundingBoxAscent - f.fontBoundingBoxDescent) / 2); }
  }
  const outline = el => { // the simple shapes used in icons and game pieces
    const a = n => num(el.getAttribute(n)); let p = new Path2D();
    if (el.tagName === 'path') p = new Path2D(el.getAttribute('d')); else if (el.tagName === 'rect') p.roundRect(a('x'), a('y'), a('width'), a('height'), a('rx')); else if (el.tagName === 'circle') p.arc(a('cx'), a('cy'), a('r'), 0, 7); else if (el.tagName === 'ellipse') p.ellipse(a('cx'), a('cy'), a('rx'), a('ry'), 0, 0, 7); else return null;
    return p;
  };
  function shape(g, el, k) {
    const m = el.getScreenCTM?.(), s = getComputedStyle(el), p = outline(el); if (!m || !p || s.display === 'none' || el.closest('defs, clipPath, mask')) return;
    const place = at => g.setTransform(at.a * k, at.b * k, at.c * k, at.d * k, at.e * k, at.f * k);
    g.save();
    for (let up = el; up && up.tagName !== 'svg'; up = up.parentElement) { // cut to the same outline, and as see-through, as on the page
      g.globalAlpha *= num(getComputedStyle(up).opacity); const cut = /^url\(#(.+)\)$/.exec(up.getAttribute('clip-path') || '');
      if (cut) { const all = new Path2D(); for (const c of document.getElementById(cut[1])?.children || []) { const o = outline(c); if (o) all.addPath(o); } place(up.getScreenCTM()); g.clip(all); }
    }
    place(m);
    if (!clear(s.fill)) { g.fillStyle = s.fill; g.fill(p, s.fillRule); } if (!clear(s.stroke)) { g.strokeStyle = s.stroke; g.lineWidth = num(s.strokeWidth); g.lineCap = s.strokeLinecap; g.lineJoin = s.strokeLinejoin; g.stroke(p); } g.restore();
  }
  // "a, b(c, d)" becomes ["a", "b(c, d)"]
  const parts = text => { const out = ['']; let deep = 0; for (const x of text) { if (x === '(') deep++; else if (x === ')') deep--; if (x === ',' && !deep) out.push(''); else out[out.length - 1] += x; } return out.map(p => p.trim()); };
  // Paints a linear gradient, such as a theme's colors. Photos and other kinds are left out, and the plain color under them shows.
  function blend(g, layer, r, box) {
    const inside = /^linear-gradient\((.*)\)$/s.exec(layer)?.[1]; if (!inside) return; const list = parts(inside), SIDES = { top: 0, right: 90, bottom: 180, left: 270 }; let turn = 180;
    if (/^(-?[\d.]+deg|to (top|right|bottom|left))$/.test(list[0])) { const first = list.shift(); turn = first.startsWith('to ') ? SIDES[first.slice(3)] : num(first); }
    const a = turn * Math.PI / 180, x = Math.sin(a), y = -Math.cos(a), long = Math.abs(r.width * x) + Math.abs(r.height * y), cx = r.left + r.width / 2, cy = r.top + r.height / 2, stops = [];
    for (const one of list) { // a color, then nowhere, one place, or a place to start and one to end
      const m = /^(.*?)((?:\s+-?[\d.]+(?:px|%)){0,2})$/.exec(one); if (!m?.[1] || !self.CSS.supports('color', m[1])) return; // a kind this can't paint
      const places = m[2].trim().split(/\s+/).filter(Boolean).map(p => (p.endsWith('%') ? num(p) / 100 : num(p) / long)); for (const p of places.length ? places : [null]) stops.push([m[1], p]);
    }
    if (stops.length < 2 || !long) return; stops[0][1] ??= 0; stops.at(-1)[1] ??= 1; let most = -Infinity; for (const s of stops) if (s[1] !== null) most = s[1] = Math.max(s[1], most);
    for (let i = 1; i < stops.length; i++) if (stops[i][1] === null) { let to = i; while (stops[to][1] === null) to++; const from = stops[i - 1][1]; stops[i][1] = from + (stops[to][1] - from) / (to - i + 1); }
    if (stops[0][1] < 0 || stops.at(-1)[1] > 1) return;
    const fill = g.createLinearGradient(cx - x * long / 2, cy - y * long / 2, cx + x * long / 2, cy + y * long / 2); for (const [color, place] of stops) fill.addColorStop(place, color); g.fillStyle = fill; g.fill(box);
  }
  // The browser draws its own checkboxes and round choices, so they are drawn again here. A tick can be private, so it needs a safe part.
  function tick(g, el, s, r, safe) {
    const size = Math.min(r.width, r.height), x = r.left + (r.width - size) / 2, y = r.top + (r.height - size) / 2, on = safe && el.checked, p = new Path2D(), round = el.type === 'radio', edge = Math.max(1, size / 13);
    if (round) p.arc(x + size / 2, y + size / 2, (size - edge) / 2, 0, 7); else p.roundRect(x + edge / 2, y + edge / 2, size - edge, size - edge, size / 6);
    const accent = clear(s.accentColor) || s.accentColor === 'auto' ? 'rgb(0, 117, 255)' : s.accentColor, [red, green, blue] = (/^rgb/.test(accent) ? accent : '').match(/[\d.]+/g)?.map(Number) || [0, 0, 0], mark = red * .3 + green * .59 + blue * .11 > 140 ? '#000' : '#fff';
    g.lineWidth = edge; g.setLineDash([]); g.strokeStyle = on ? accent : s.color; if (on && !round) { g.fillStyle = accent; g.fill(p); } g.stroke(p); if (!on) return;
    if (round) { g.beginPath(); g.arc(x + size / 2, y + size / 2, size * .3, 0, 7); g.fillStyle = accent; g.fill(); return; }
    g.beginPath(); g.moveTo(x + size * .24, y + size * .52); g.lineTo(x + size * .43, y + size * .7); g.lineTo(x + size * .77, y + size * .31); g.lineWidth = size * .13; g.strokeStyle = mark; g.stroke();
  }
  function paint(g, el, skip, k, safe) {
    if (skip && el.matches(skip) || /^(SCRIPT|STYLE)$/.test(el.tagName) || el.checkVisibility?.() === false && getComputedStyle(el).display !== 'contents') return;
    safe ||= el.matches('[data-safe]');
    const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return;
    const r = el.getBoundingClientRect(), box = new Path2D(), b = num(s.borderTopWidth), round = Math.min(num(s.borderTopLeftRadius) * (/%$/.test(s.borderTopLeftRadius) ? r.width / 100 : 1), r.width / 2, r.height / 2);
    g.save(); g.globalAlpha *= num(s.opacity); if (s.filter && s.filter !== 'none') g.filter = s.filter; box.roundRect(r.left, r.top, r.width, r.height, round);
    if (!clear(s.backgroundColor)) { g.fillStyle = s.backgroundColor; g.fill(box); }
    if (!clear(s.backgroundImage) && s.backgroundClip !== 'text' && /^(auto|100% 100%)(, (auto|100% 100%))*$/.test(s.backgroundSize)) for (const layer of parts(s.backgroundImage).reverse()) blend(g, layer, r, box);
    if (el.isContentEditable || el.matches('[data-private]') || !safe && /^(CANVAS|IMG|VIDEO|OBJECT|svg)$/.test(el.tagName)) { g.fillStyle = '#888'; g.fill(box); g.restore(); return; }
    if (s.overflow !== 'visible' || /^(CANVAS|IMG)$/.test(el.tagName)) g.clip(box);
    if (el.tagName === 'CANVAS' && el.width && el.height || el.tagName === 'IMG' && el.naturalWidth) g.drawImage(el, r.left, r.top, r.width, r.height);
    if (el.matches('input:is([type=checkbox], [type=radio])') && s.appearance !== 'none') { tick(g, el, s, r, safe); g.restore(); return; }
    if (el.tagName === 'svg') el.querySelectorAll('*').forEach(x => shape(g, x, k));
    else if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) for (const n of [...el.childNodes].filter(n => n.nodeType !== 1 || !n.matches('dialog')).sort((a, c) => layer(a) - layer(c))) if (n.nodeType === 1) paint(g, n, skip, k, safe); else if (n.nodeType === 3 && n.data.trim()) words(g, n, s, safe);
    const side = n => num(s[`border${n}Width`]) && s[`border${n}Style`] !== 'none' && !clear(s[`border${n}Color`]) ? num(s[`border${n}Width`]) : 0, [t, e, d, f] = ['Top', 'Right', 'Bottom', 'Left'].map(side);
    if (t && t === e && t === d && t === f) { g.setLineDash(s.borderTopStyle === 'dashed' ? [b * 2, b * 2] : []); g.strokeStyle = s.borderTopColor; g.lineWidth = b; const p = new Path2D(); p.roundRect(r.left + b / 2, r.top + b / 2, r.width - b, r.height - b, Math.max(0, round - b / 2)); g.stroke(p); }
    else for (const [w, n, x, y, wide, high] of [[t, 'Top', r.left, r.top, r.width, t], [e, 'Right', r.right - e, r.top, e, r.height], [d, 'Bottom', r.left, r.bottom - d, r.width, d], [f, 'Left', r.left, r.top, f, r.height]]) if (w) { g.fillStyle = s[`border${n}Color`]; g.fillRect(x, y, wide, high); } // a line on one side only
    g.restore();
  }
  const layer = n => n.nodeType === 1 ? num(getComputedStyle(n).zIndex) : 0;
  const sized = (from, k) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(from.width * k)); c.height = Math.max(1, Math.round(from.height * k)); return c; };
  return {
    take(skip = '') {
      try { const w = innerWidth, h = innerHeight, k = Math.min(1, Math.sqrt(3e5 / (w * h))), c = sized({ width: w, height: h }, k), g = c.getContext('2d'); g.scale(k, k); const safe = !covered(), back = getComputedStyle(document.documentElement);
        g.fillStyle = clear(back.backgroundColor) ? '#fff' : back.backgroundColor; g.fillRect(0, 0, w, h);
        paint(g, document.body, skip, k, safe);
        for (const d of document.querySelectorAll('dialog[open]')) if (!skip || !d.matches(skip)) { g.fillStyle = '#0008'; g.fillRect(0, 0, w, h); paint(g, d, skip, k, safe || !!d.parentElement.closest('[data-safe]')); } // pop-ups lie on top
        last = c; return true; }
      catch { last = null; return false; } // no picture is better than an error in the middle of a game
    },
    has: () => !!last,
    covered,
    data(max = 45000) {
      if (!last) return '';
      try { for (const k of [1, .8, .6, .4]) { const c = sized(last, k), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(last, 0, 0, c.width, c.height); for (const q of [.75, .6, .45]) { const t = c.toDataURL('image/jpeg', q); if (t.startsWith('data:image/jpeg') && t.length <= max) return t; } } } catch { /* no picture */ }
      return '';
    }
  };
})();
