'use strict';
/* Shows the app on this computer, in a folder, the way GitHub Pages does: http://localhost:8080/PWA-Template/
   Run with: npm start
   Nothing is served at the top address, so an app that only works there fails here too. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { repoName } = require('./project.js');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };

/* getRoot() is asked every time, so a test can swap in a new version of the app while it is open.
   answer(name) can return a status number to make one file fail. */
function serve({ getRoot, folder, port = 0, cache = 'max-age=600', answer = () => 0 }) {
  const base = `/${folder}/`;
  const server = http.createServer((request, response) => {
    const send = (status, body = '', headers = {}) => { response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers }); response.end(request.method === 'HEAD' ? undefined : body); };
    let name; try { name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch { send(400); return; }
    if (name === base.slice(0, -1)) { send(301, '', { Location: base }); return; }
    if (!name.startsWith(base)) { send(404, `Nothing here. The app is at ${base}`); return; }
    name = name.slice(base.length) || 'index.html';
    const root = path.resolve(getRoot()), file = path.resolve(root, name);
    if (file !== root && !file.startsWith(root + path.sep)) { send(404); return; }
    const forced = answer(name); if (forced) { send(forced); return; }
    fs.readFile(file, (error, body) => { if (error) send(404, 'Not found'); else send(200, body, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache }); });
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, 'localhost', () => done({ url: `http://localhost:${server.address().port}${base}`, close: () => new Promise(ok => { server.closeAllConnections(); server.close(ok); }) }));
  });
}
module.exports = { serve };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  serve({ getRoot: () => root, folder: repoName(root), port: Number(process.env.PORT) || 8080, cache: 'no-store' })
    .then(({ url }) => console.log(`Open ${url}\nPress Ctrl and C to stop.`))
    .catch(error => { console.error(error.code === 'EADDRINUSE' ? 'Something else is using that port. Try: PORT=8081 npm start' : error.message); process.exitCode = 1; });
}
