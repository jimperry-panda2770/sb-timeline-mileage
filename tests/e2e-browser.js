const {chromium}=require('playwright'),fs=require('fs');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{
const b=await chromium.launch();const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:420,height:900},acceptDownloads:true});
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept('pw'));
await p.addInitScript(()=>{window.TM_CONFIG={idleMs:1500,totalMs:60000}});
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
const imp=async f=>{await p.click('nav button[data-id=home]');await p.setInputFiles('input[data-f=import]',f);await p.waitForFunction(()=>document.querySelector('#busy').hidden,null,{timeout:60000});await p.waitForTimeout(500)};
await imp('/mnt/user-data/uploads/Timeline.json');
await p.click('nav button[data-id=dest]');
for(let i=0;i<4;i++){const c=p.locator('[data-act=dapp]').first();await c.locator('xpath=ancestor::article').locator('[data-r=name]').fill('Dest '+i);await c.click();await p.waitForTimeout(400)}
await p.click('nav button[data-id=home]');await p.click('[data-act=hok]');await p.waitForTimeout(300);
let d=await dump(p);fs.writeFileSync('state.json',JSON.stringify(d));
const roles=d.trips.reduce((a,t)=>(a[t.role]=(a[t.role]||0)+1,a),{});console.log('legs by role',roles,'tentative',d.trips.filter(t=>t.tentative).length);
// multi-destination outings: check no drive counted twice
const byAct={};let dbl=0;for(const t of d.trips){if(!t.evidence||t.status==='excluded')continue;for(const a of t.evidence.acts){const k=a.t0+'';if(byAct[k]&&byAct[k]!==t.id)dbl++;byAct[k]=t.id}}
if(dbl){for(const t of d.trips){if(!t.evidence||t.status==='excluded')continue;for(const a of t.evidence.acts){const o=d.trips.filter(u=>u.id!==t.id&&u.evidence&&u.evidence.acts.some(z=>z.t0===a.t0));if(o.length)console.log('  DUP',t.date,t.x,t.role,t.dest.slice(-4),'<>',o.map(u=>u.x+'/'+u.role+'/'+u.dest.slice(-4)).join(';'),a.t0,a.m)}}}
ok(dbl===0,'no vehicle drive appears in two legs (double-count check) ['+dbl+']');
const multi=d.trips.filter(t=>t.multi);console.log('multi-destination legs',multi.length, multi.slice(0,3).map(t=>t.role+':'+t.status).join(','));
ok(d.trips.filter(t=>t.role==='chain').every(t=>!t.chainOk&&t.status!=='confirmed'),'chain legs never auto-approved');
// approve some legs
await p.click('nav button[data-id=trips]');
let n=0;for(let i=0;i<25&&n<6;i++){const cards=p.locator('article.card');const cnt=await cards.count();if(i>=cnt)break;const c=cards.nth(i);const ch=c.locator('[data-f=pass]');if(await ch.count()&&!(await ch.isChecked())){await ch.check();await p.waitForTimeout(250)}const bt=p.locator('article.card').nth(i).locator('[data-act=st][data-s=confirmed]');if(await bt.count()){await bt.click();await p.waitForTimeout(350);}}
d=await dump(p);const conf=d.trips.filter(t=>t.status==='confirmed');console.log('approved legs',conf.length);
ok(conf.length>0,'some legs approved via UI');
// report
await p.click('nav button[data-id=reports]');await p.waitForTimeout(300);
const before=await dump(p);
// failure injection: make reports.add throw
await p.evaluate(()=>{window.__o=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(){throw new Error('injected add failure')}});
await p.click('[data-act=rmake]');await p.waitForTimeout(800);
let a=await dump(p);
ok(a.reports.length===0&&a.trips.every(t=>t.status!=='reported'),'failed finalize leaves reports and trip statuses unchanged');
console.log('  msg:',(await p.locator('#toast').innerText()).slice(0,120));
await p.evaluate(()=>{IDBObjectStore.prototype.add=window.__o});
const [dl]=await Promise.all([p.waitForEvent('download',{timeout:8000}).catch(()=>null),p.click('[data-act=rmake]')]);await p.waitForTimeout(800);
a=await dump(p);ok(a.reports.length===1,'report created');
const r=a.reports[0];ok(r.rows.every(w=>a.trips.find(t=>t.id===w.tripId).status==='reported'&&a.trips.find(t=>t.id===w.tripId).reportId===r.id),'every report trip is marked reported with reportId');
ok(r.out+r.ret+(r.chain||0)===r.miles||Math.abs(r.out+r.ret+(r.chain||0)-r.miles)<.01,'report mile totals reconcile');
console.log('  download:',dl&&dl.suggestedFilename());if(dl)await dl.saveAs('report.xlsx');ok(Math.abs(r.rows.reduce((x,w)=>x+w.miles,0)-r.miles)<.001&&Math.abs(r.rows.reduce((x,w)=>x+w.amt,0)-r.total)<.011,'report totals equal the sum of its rows');
// second report in same period: nothing eligible / no dup
await p.click('nav button[data-id=reports]');await p.waitForTimeout(300);
ok(await p.locator('[data-act=rmake]').isDisabled(),'no eligible legs left, so a duplicate report cannot be made');
// direct duplicate via DB.finalize
const dupRes=await p.evaluate(async(rp)=>{const x=JSON.parse(JSON.stringify(rp));x.id='rdup';try{await DB.finalize(x,[]);return 'created'}catch(e){return e.message}},r);
ok(/already in report/.test(dupRes),'finalize re-checks inside tx and rejects reported trip: '+dupRes.slice(0,80));
// backup + restore
const [bk]=await Promise.all([p.waitForEvent('download'),(async()=>{await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.click('[data-act=backup]')})()]);
const bpath=await bk.path();const good=fs.readFileSync(bpath,'utf8');fs.writeFileSync('good.json',good);
const bad=(name,fn)=>{const o=JSON.parse(good);fn(o);fs.writeFileSync(name,JSON.stringify(o))};
bad('bad_orphan.json',o=>{o.trips[0].dest='nope'});bad('bad_rep.json',o=>{o.reports[0].rows[0].tripId='zzz'});bad('bad_ver.json',o=>{o.v=99});bad('bad_range.json',o=>{o.meta[0].dec=9});bad('bad_coord.json',o=>{o.dests[0].lat=500});
fs.writeFileSync('bad_trunc.json',good.slice(0,good.length/2));fs.writeFileSync('bad_other.json','{"hello":1}');
const snap=JSON.stringify((await dump(p)).trips.map(t=>[t.id,t.status]));
for(const f of ['bad_orphan','bad_rep','bad_ver','bad_range','bad_coord','bad_trunc','bad_other']){await p.setInputFiles('input[data-f=restore]',f+'.json');await p.waitForTimeout(500);const t=await p.locator('#toast').innerText();const same=JSON.stringify((await dump(p)).trips.map(t=>[t.id,t.status]))===snap;ok(same&&/rejected|Could not read/.test(t),f+' rejected, data unchanged — '+t.slice(0,90))}
// good restore after wiping a trip
await p.evaluate(async()=>{await DB.batch([{s:'trips',del:ST.trips[0].id}])});
await p.setInputFiles('input[data-f=restore]','good.json');await p.waitForTimeout(1500);
a=await dump(p);ok(a.trips.length===before.trips.length&&a.reports.length===1,'valid backup restored ('+a.trips.length+' legs)');
// cancel
const before2=JSON.stringify((await dump(p)).exc.length);
await p.click('nav button[data-id=home]');await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/MilesTimeline.json');await p.waitForTimeout(60);
await p.click('#busyX');await p.waitForTimeout(500);
ok(JSON.stringify((await dump(p)).exc.length)===before2&&await p.locator('#busy').isHidden(),'cancelled import saved nothing');
// timeout: hang the worker
await p.route('**/parser.js',r=>r.fulfill({contentType:'text/javascript',body:'self.onmessage=()=>{}'}));
// the main-page script already loaded; worker URL fetch is intercepted
await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/MilesTimeline.json');await p.waitForTimeout(3500);
ok(/timed out/.test(await p.locator('#toast').innerText())&&await p.locator('#busy').isHidden(),'hung worker times out, overlay closes');
await p.unroute('**/parser.js');
// overlapping import
await imp('/mnt/user-data/uploads/MilesTimeline.json');
a=await dump(p);const sp=a.exc.map(x=>[x.id,Math.min(...x.stops.map(s=>s.t0)),Math.max(...x.stops.map(s=>s.t1))]);
let ov=0;for(let i=0;i<sp.length;i++)for(let j=i+1;j<sp.length;j++)if(sp[i][1]<sp[j][2]&&sp[j][1]<sp[i][2])ov++;
ok(ov===0,'overlapping import leaves no overlapping outings ['+ov+'], outings '+a.exc.length);
const k=a.trips.map(t=>t.key);ok(k.length===new Set(k).size,'no duplicate leg keys');
console.log('home after:',(await p.locator('#main').innerText()).slice(0,400).replace(/\n/g,' | '));
await p.setViewportSize({width:390,height:844});await p.click('nav button[data-id=trips]');await p.waitForTimeout(300);await p.screenshot({path:'trips.png'});
console.log('page errors',errs);await b.close()})().catch(e=>{console.error(e);process.exit(1)});
