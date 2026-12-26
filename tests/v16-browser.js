const {chromium}=require('playwright'),fs=require('fs');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const setMeta=(p,patch)=>p.evaluate(patch=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,t=db.transaction('meta','readwrite'),s=t.objectStore('meta');s.get('settings').onsuccess=e=>{s.put(Object.assign(e.target.result,patch))};t.oncomplete=()=>{db.close();ok()}}}),patch);
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
const txt=p=>p.locator('#main').innerText();
(async()=>{
const b=await chromium.launch();const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:400,height:900},acceptDownloads:true});
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
ok(await p.locator('#main').innerText().then(t=>!/Reminders/.test(t)),'no reminders on an empty install');
await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/Timeline.json');await p.waitForFunction(()=>document.querySelector('#busy').hidden,null,{timeout:60000});await p.waitForTimeout(500);
await p.click('nav button[data-id=dest]');
for(let i=0;i<2;i++){const c=p.locator('[data-act=dapp]').first();await c.locator('xpath=ancestor::article').locator('[data-r=name]').fill('Dest '+i);await c.click();await p.waitForTimeout(400)}
await p.click('nav button[data-id=home]');await p.click('[data-act=hok]');await p.waitForTimeout(500);
// reminders
let t=await txt(p);
ok(/Reminders/.test(t)&&/not backed up yet/.test(t),'backup reminder shows when never backed up');
ok(/not in a report yet/.test(t),'report reminder shows for legs from finished months');
ok(/Tighter place matching/.test(t)===false,'no tighten prompt on a new install (100/100)');
await p.locator('[data-act=snz][data-id=backup]').click();await p.waitForTimeout(300);
t=await txt(p);ok(!/not backed up yet/.test(t),'snooze hides the backup reminder');
let d=await dump(p);ok(d.meta[0].remind.snooze.backup>new Date().toISOString().slice(0,10),'snooze date saved in settings ('+d.meta[0].remind.snooze.backup+')');
// bulk passenger
await p.click('nav button[data-id=trips]');await p.waitForTimeout(300);
await p.click('.tabs button:has-text("Need passenger")');await p.waitForTimeout(200);
const need=await p.locator('article.card').count();
await p.click('[data-act=bpass]');await p.waitForTimeout(800);
d=await dump(p);const passN=d.trips.filter(x=>x.pass).length;
ok(passN>0&&d.audit.some(a=>a.action==='bulk-passenger'),'bulk passenger confirmed '+passN+' legs, audited (shown before: '+need+')');
ok(d.trips.every(x=>x.status!=='confirmed'),'bulk passenger does not approve anything');
await p.click('.tabs button:has-text("To review")');await p.waitForTimeout(200);
await p.click('[data-act=bapp]');await p.waitForTimeout(800);
d=await dump(p);const appr=d.trips.filter(x=>x.status==='confirmed').length;console.log('  approved after bulk approve:',appr);
// back up now (headless has no share sheet, so it downloads)
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=bknow]')]);
ok(/timeline-mileage-backup-.*\.json$/.test(dl.suggestedFilename()),'Back up now downloads a backup ('+dl.suggestedFilename()+')');
await p.waitForTimeout(500);d=await dump(p);ok(!!d.meta[0].lastBackup,'last backup date saved');
// ics
const [ics]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=ics]')]);
const body=fs.readFileSync(await ics.path(),'utf8');
ok(/BEGIN:VCALENDAR/.test(body)&&/RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1/.test(body)&&/BEGIN:VALARM/.test(body)&&/\r\n/.test(body)&&body.endsWith('END:VCALENDAR\r\n'),'calendar reminder file is well-formed');
console.log('  ',body.split('\r\n').filter(l=>/DTSTART|SUMMARY|RRULE/.test(l)).join(' | '));
await p.selectOption('#icsFreq','quarterly');await p.selectOption('#icsDay','15');const [i2]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=ics]')]);
const b2=fs.readFileSync(await i2.path(),'utf8');ok(/INTERVAL=3;BYMONTHDAY=15/.test(b2),'quarterly day-15 reminder');
// reminder settings persist
await p.selectOption('[data-f=remrep]','quarterly');await p.selectOption('[data-f=rembak]','30');await p.waitForTimeout(300);
d=await dump(p);ok(d.meta[0].remind.report==='quarterly'&&d.meta[0].remind.backup===30,'reminder settings saved');
await p.selectOption('[data-f=remrep]','off');await p.waitForTimeout(300);
await p.click('nav button[data-id=home]');await p.waitForTimeout(300);ok(!/not in a report yet/.test(await txt(p)),'report reminder off hides it');
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.selectOption('[data-f=remrep]','monthly');
// charts
await p.click('nav button[data-id=home]');await p.waitForTimeout(200);await p.click('[data-act=go][data-id=charts]');await p.waitForTimeout(500);
const svg=await p.locator('svg.chart').count(),rects=await p.locator('svg.chart rect').count();
ok(svg===2,'two column charts drawn');ok(appr===0||rects>0,'columns drawn from approved legs ('+rects+' rects)');
ok(await p.locator('.hb').count()>0||appr===0,'destination bars drawn');
ok(/Where the money stands/.test(await txt(p)),'money pipeline shown');
await p.selectOption('[data-f=crange]','all');await p.waitForTimeout(300);ok(await p.locator('[data-f=crange]').inputValue()==='all','range selector works');
await p.screenshot({path:'charts.png',fullPage:true});
// accessibility audit across views
for(const v of ['home','dest','trips','reports','settings','help','charts']){
  await p.evaluate(v=>go(v),v);await p.waitForTimeout(400);
  const bad=await p.evaluate(()=>{const o=[];document.querySelectorAll('#main input,#main select,#main textarea').forEach(e=>{if(e.type==='hidden')return;const n=e.getAttribute('aria-label')||(e.closest('label')&&e.closest('label').textContent.trim())||(e.id&&document.querySelector('label[for="'+e.id+'"]'));if(!n)o.push(e.outerHTML.slice(0,60))});document.querySelectorAll('#main button,nav button').forEach(e=>{if(!(e.textContent.trim()||e.getAttribute('aria-label')))o.push('BTN '+e.outerHTML.slice(0,60))});return o});
  ok(bad.length===0,'every control has a name on '+v+(bad.length?' '+JSON.stringify(bad.slice(0,3)):''));}
ok(await p.evaluate(()=>document.activeElement&&document.activeElement.tagName==='H2'),'focus moves to the page heading after navigation');
await p.evaluate(()=>go('trips'));await p.waitForTimeout(300);ok(await p.locator('nav button[aria-current=page]').count()===1,'current tab marked for screen readers');
// tighten prompt
await setMeta(p,{clusterM:500,matchM:150,tightenAsked:false});await p.reload();await p.waitForTimeout(700);
ok(/Tighter place matching/.test(await txt(p)),'existing install with loose settings is offered tighter matching');
const before=(await dump(p)).trips.filter(x=>x.status==='confirmed').length;
await p.click('[data-act=tighten]');await p.waitForTimeout(1500);d=await dump(p);
ok(d.meta[0].clusterM===100&&d.meta[0].matchM===100&&d.meta[0].tightenAsked,'settings tightened to 100/100');
console.log('  approved legs before/after tighten:',before,d.trips.filter(x=>x.status==='confirmed').length);
ok(!/Tighter place matching/.test(await txt(p)),'prompt gone after choosing');
await setMeta(p,{clusterM:500,matchM:150,tightenAsked:false});await p.reload();await p.waitForTimeout(700);await p.click('[data-act=keeploose]');await p.waitForTimeout(500);d=await dump(p);
ok(d.meta[0].clusterM===500&&d.meta[0].tightenAsked,'"Keep my settings" leaves values and stops asking');
// update banner
ok(await p.locator('#upd').isHidden(),'no update banner when current');
await p.route('**/app.js',r=>r.fulfill({status:200,contentType:'text/javascript',body:"const APP_VERSION = '99';"}));
await p.evaluate(()=>checkUpdate());await p.waitForTimeout(300);ok(await p.locator('#upd').isVisible(),'update banner appears when a newer version is served');
await p.unroute('**/app.js');
await p.evaluate(()=>{document.querySelector('#upd').hidden=true});await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);await p.click('[data-act=chkupd]');await p.waitForTimeout(800);
ok(/latest version \(16\)/.test(await p.locator('#toast').innerText()),'manual check reports up to date');
console.log('errors',errs);
// service worker: network first + offline
const c2=await b.newContext({viewport:{width:400,height:900}});const q=await c2.newPage();const e2=[];q.on('pageerror',e=>e2.push(e.message));
await q.goto('http://localhost:8101/');await q.waitForFunction(()=>navigator.serviceWorker.controller||navigator.serviceWorker.ready.then(()=>true),null,{timeout:15000});await q.waitForTimeout(1500);await q.reload();await q.waitForTimeout(800);
ok((await q.evaluate(()=>caches.keys())).includes('timeline-mileage-v16'),'cache timeline-mileage-v16 exists');
const legs=fs.readFileSync('/mnt/user-data/outputs/sb-timeline-mileage/legs.js','utf8');
await c2.route('**/legs.js',r=>r.fulfill({status:200,contentType:'text/javascript',body:legs+'\nwindow.__nf=1;'}));
await q.reload();await q.waitForTimeout(800);ok(await q.evaluate(()=>window.__nf===1),'network-first: newest file served while online');
await c2.unroute('**/legs.js');await c2.setOffline(true);await q.reload().catch(()=>{});await q.waitForTimeout(1000);
ok(/Timeline Mileage/.test(await q.locator('#main').innerText()),'offline: app still opens from the saved copy');
console.log('errors',e2);await b.close()})();
