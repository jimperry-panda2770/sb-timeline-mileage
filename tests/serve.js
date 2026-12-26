const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2],port=+process.argv[3];
const mt={'.js':'text/javascript','.html':'text/html','.json':'application/json','.webmanifest':'application/json','.png':'image/png'};
http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':mt[path.extname(f)]||'text/plain','cache-control':'no-store'});r.end(d)})}).listen(port);
