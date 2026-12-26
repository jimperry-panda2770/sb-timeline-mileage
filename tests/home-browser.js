const {chromium}=require('playwright');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result;db.transaction('meta').objectStore('meta').getAll().onsuccess=e=>{db.close();ok(e.target.result[0])}}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{const b=await chromium.launch();
const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:400,height:900},permissions:['geolocation'],geolocation:{latitude:42.126059,longitude:-75.948441,accuracy:15}});
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
ok(/Set your home location/.test(await p.locator('#main').innerText()),'Home tab asks for home when none is set');
await p.screenshot({path:'home_set.png'});
await p.click('[data-act=hgeo]');await p.waitForTimeout(500);
ok(await p.inputValue('#hlat')==='42.126059'&&await p.inputValue('#hlng')==='-75.948441','current location fills the fields');console.log('  ',await p.locator('#hgeo').innerText());
await p.fill('[data-f=hpaste]','bad text');await p.dispatchEvent('[data-f=hpaste]','change');await p.waitForTimeout(200);ok(/Could not read/.test(await p.locator('#toast').innerText()),'bad pasted text is rejected');
await p.fill('[data-f=hpaste]','42.1300°, -75.9500°');await p.dispatchEvent('[data-f=hpaste]','change');await p.waitForTimeout(200);ok(await p.inputValue('#hlat')==='42.13'&&await p.inputValue('#hlng')==='-75.95','pasted coordinates (with degree signs) fill the fields');
await p.fill('#hlat','95');await p.click('[data-act=hok]');await p.waitForTimeout(300);ok(/between -90 and 90/.test(await p.locator('#toast').innerText()),'out-of-range latitude rejected');
await p.click('[data-act=hgeo]');await p.waitForTimeout(400);await p.click('[data-act=hok]');await p.waitForTimeout(600);
const m=await dump(p);ok(m.home&&m.home.lat===42.126059&&m.homeOk===true,'home saved and confirmed');
ok(!/Set your home/.test(await p.locator('#main').innerText()),'prompt disappears once home is set');
// denied permission message
const c2=await b.newContext({serviceWorkers:'block'});const q=await c2.newPage();await q.goto('http://localhost:8101/');await q.waitForTimeout(500);await q.click('[data-act=hgeo]');await q.waitForTimeout(800);console.log('  denied:',await q.locator('#hgeo').innerText());
// settings with no home
await q.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await q.waitForTimeout(300);ok(await q.locator('[data-act=hgeo]').count()===1,'Settings also offers the tools when no home is set');
console.log('errors',errs);await b.close()})();
