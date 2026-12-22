const {chromium}=require('playwright');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:400,height:900},permissions:['geolocation'],geolocation:{latitude:42.2,longitude:-76.0,accuracy:10}});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
// set home by coordinates
await p.fill('[data-f=hpaste]','42.0, -76.0');await p.dispatchEvent('[data-f=hpaste]','change');await p.click('[data-act=hok]');await p.waitForTimeout(500);
// Places: add destination with no destinations yet
await p.click('nav button[data-id=dest]');await p.click('[data-act=dnew]');await p.waitForTimeout(200);
await p.click('[data-act=dnewsave]');await p.waitForTimeout(200);ok(/Enter a name/.test(await p.locator('#toast').innerText()),'name required');
await p.fill('#nm_name','Acme Plant');await p.click('[data-act=dnewsave]');await p.waitForTimeout(200);ok(/Latitude/.test(await p.locator('#toast').innerText()),'location required');
await p.fill('[data-f=hpaste][data-p=n]','42.0500, -76.0100');await p.dispatchEvent('[data-f=hpaste][data-p=n]','change');await p.waitForTimeout(100);
ok(await p.inputValue('#nlat')==='42.05','pasted coords fill the new-destination fields without touching home');
await p.fill('#nm_purpose','Site visit');await p.click('[data-act=dnewsave]');await p.waitForTimeout(600);
let d=await dump(p);const a=d.dests.find(x=>x.name==='Acme Plant');ok(a&&a.status==='approved'&&a.lat===42.05&&a.pins.length===1&&a.purpose==='Site visit','destination created and approved');
ok(d.meta[0].home.lat===42,'home unchanged');
// Trips: add drive with a brand-new destination via current location
await p.click('nav button[data-id=trips]');await p.click('[data-act=adrv]');await p.waitForTimeout(200);
await p.fill('#md_mi','7.5');await p.fill('#md_why','Phone off');
await p.click('[data-act=adrvnew]');await p.waitForTimeout(300);
await p.fill('#nm_name','Second Site');await p.click('#newdest [data-act=hgeo]');await p.waitForTimeout(500);
ok(await p.inputValue('#nlat')==='42.2','current location fills the new destination');
await p.click('[data-act=dnewsave]');await p.waitForTimeout(700);
ok(await p.inputValue('#md_mi')==='7.5'&&await p.inputValue('#md_why')==='Phone off','drive form kept what you typed');
const sel=await p.locator('#md_dest option:checked').innerText();ok(sel==='Second Site','new destination is preselected in the drive form ('+sel+')');
await p.click('[data-act=adrvsave]');await p.waitForTimeout(600);
d=await dump(p);const m=d.trips.find(t=>t.manual);ok(m&&d.dests.find(x=>x.id===m.dest).name==='Second Site'&&m.manualMi===7.5,'manual drive saved against the new destination');
// duplicate name
await p.click('nav button[data-id=dest]');await p.click('[data-act=dnew]');await p.fill('#nm_name','acme plant');await p.fill('#nlat','42.3');await p.fill('#nlng','-76.3');await p.click('[data-act=dnewsave]');await p.waitForTimeout(200);ok(/already exists/.test(await p.locator('#toast').innerText()),'duplicate name rejected');
// backup validation
const bad=await p.evaluate(()=>{const o={app:'timeline-mileage',v:3,at:new Date().toISOString()};return null});
console.log('errors',errs);await b.close()})().catch(e=>{console.error(e);process.exit(1)});
