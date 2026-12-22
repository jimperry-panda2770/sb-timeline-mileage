const {chromium}=require('playwright');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{const b=await chromium.launch();const p=await(await b.newContext({serviceWorkers:'block',viewport:{width:400,height:900}})).newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://localhost:8101/');await p.waitForTimeout(500);
await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/Timeline.json');await p.waitForFunction(()=>document.querySelector('#busy').hidden,null,{timeout:60000});await p.waitForTimeout(500);
await p.click('nav button[data-id=home]');await p.click('[data-act=hok]');await p.waitForTimeout(400);
await p.click('nav button[data-id=dest]');const od=async()=>{if((await p.locator('details:has-text("Set-aside places")').getAttribute('open'))===null)await p.locator('details:has-text("Set-aside places") summary').click()};const cc=async()=>+(/Timeline \((\d+)\)/.exec(await p.locator('#main').textContent())[1]);const n0=await cc();
await p.locator('article.card [data-r=name]').first().fill('Parked Cafe');await p.locator('[data-act=dnot]').first().click();await p.waitForTimeout(400);
const n1=await cc();ok(n1===n0-1,'dismissing removes it from the review list ('+n0+' -> '+n1+')');
ok(/Set-aside places \(1\)/.test(await p.locator('#main').textContent()),'it appears under Set-aside places');
await od();await p.locator('[data-act=dundo]').click();await p.waitForTimeout(500);
ok(await cc()===n0&&!/Set-aside places/.test(await p.locator('#main').textContent()),'put back: review list restored and dismissed list empty');
// approve, remove approval, approve again
const c=p.locator('[data-act=dapp]').first();await c.locator('xpath=ancestor::article').locator('[data-r=name]').fill('Back Again');await c.click();await p.waitForTimeout(600);
let d=await dump(p);const dest=d.dests.find(x=>x.name==='Back Again');const legs0=d.trips.filter(t=>t.dest===dest.id&&t.status!=='excluded').length;
await p.locator('[data-act=dexcl]').first().click();await p.waitForTimeout(500);d=await dump(p);ok(d.dests.find(x=>x.id===dest.id).status==='excluded'&&d.trips.filter(t=>t.dest===dest.id&&t.status!=='excluded').length===0,'removing approval excludes its legs');
await od();ok((await p.locator('[data-f=dsname]').evaluateAll(es=>es.map(e=>e.value))).includes('Back Again'),'removed destination listed with its name');
await p.locator('details:has-text("Set-aside places") [data-act=dreapp]').click();await p.waitForTimeout(700);d=await dump(p);
ok(d.dests.find(x=>x.id===dest.id).status==='approved'&&d.trips.filter(t=>t.dest===dest.id&&t.status!=='excluded').length===legs0&&legs0>0,'approve again restores its legs for review ('+legs0+')');
// named set-aside survives with its name; rename; approve it
await p.click('nav button[data-id=dest]');await p.locator('article.card [data-r=name]').first().fill('Parked Cafe');await p.locator('[data-act=dnot]').first().click();await p.waitForTimeout(500);
let dd=await dump(p);const sa=dd.dests.find(x=>x.name==='Parked Cafe'&&x.status==='excluded');ok(!!sa,'a named place can be set aside and keeps its name');
await od();
await p.locator('[data-f=dsname]').first().fill('Parked Cafe Renamed');await p.locator('[data-f=dsname]').first().dispatchEvent('change');await p.waitForTimeout(400);
dd=await dump(p);ok(dd.dests.some(x=>x.name==='Parked Cafe Renamed'),'set-aside place can be renamed');
await p.locator('details:has-text("Set-aside places") [data-act=dreapp]').first().click();await p.waitForTimeout(700);dd=await dump(p);
ok(dd.dests.find(x=>x.id===sa.id).status==='approved','set-aside place can be approved');
console.log('errors',errs);await b.close()})().catch(e=>{console.error(e);process.exit(1)});
