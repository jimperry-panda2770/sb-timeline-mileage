'use strict';
/* Shows what a picture for feedback really painted, so a test can look for private details in it.
   From PWA-Template, changed only to open Feedback from any screen of this app. Call watch(page) before opening the app. */
async function watch(page) {
  await page.addInitScript(() => {
    self.painted = { words: [], photos: 0 };
    const pen = CanvasRenderingContext2D.prototype, { fillText, strokeText, drawImage } = pen;
    pen.fillText = function (text, ...at) { self.painted.words.push(String(text)); return fillText.call(this, text, ...at); };
    pen.strokeText = function (text, ...at) { self.painted.words.push(String(text)); return strokeText.call(this, text, ...at); };
    pen.drawImage = function (from, ...at) { if (from.isConnected && !/\/qr\.svg$/.test(from.src || '')) self.painted.photos++; return drawImage.call(this, from, ...at); }; // its own copies aren't on the page, and the app's QR code isn't a photo
  });
}
// Takes the picture exactly as Feedback would, and gives back the words and photos in it.
const picture = page => page.evaluate(() => {
  const top = document.querySelector('dialog[open]') || document; self.painted = { words: [], photos: 0 }; top.querySelector('[data-do=feedback]').click(); const shot = document.querySelector('#kfeed .thumb img')?.src || ''; document.querySelector('#kfeed').close();
  return { ...self.painted, words: self.painted.words.join(' '), shot };
});
module.exports = { watch, picture };
