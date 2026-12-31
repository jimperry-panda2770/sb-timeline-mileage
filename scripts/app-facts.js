'use strict';
/* What is different about Timeline Mileage, so the shared checks fit it. Each line is a decision, with its reason.
   Changing one changes what the checks allow, so say why in the pull request. */
module.exports = {
  // Every outside address the app may contact. It must match the policy in index.html exactly.
  // Feedback and voting use Apps Script, which answers from a second address. Trips and places never go anywhere.
  hosts: ['https://script.google.com', 'https://script.googleusercontent.com'],
  // Where code may come from. Only the app itself.
  scripts: ["'self'"],
  // The looks are in index.html, and screens set the width of bars.
  inlineStyles: true,
  pageStyles: true,
  // Everything the app uses is kept offline.
  notOffline: [],
  // Nothing here is other people's code.
  others: [],
  // The printed report is written into a new, empty window, with document.write. The same security policy holds there, and every word goes through x_().
  writesPrint: ['app.js'],
  // Every note has a main line, from the first version on.
  noMainUpTo: '0.0.0',
  // kit.js and kit.css are the older kit. Take this line out when the app moves to the shared kit. The check fails until then if kit.js is the new one.
  olderKit: true
};
