const {chromium}=require('playwright');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:400,height:900}});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/Timeline.json');await p.waitForFunction(()=>document.querySelector('#busy').hidden,null,{timeout:60000});await p.waitForTimeout(500);
await p.click('nav button[data-id=dest]');const c=p.locator('[data-act=dapp]').first();await c.locator('xpath=ancestor::article').locator('[data-r=name]').fill('Main');await c.click();await p.waitForTimeout(500);
await p.click('nav button[data-id=home]');await p.click('[data-act=hok]');await p.waitForTimeout(500);
// simulate the real-world case: 3 visits were actually a place ~60 m away (different place id too)
const moved=await p.evaluate(async()=>{const main=ST.dests.find(d=>d.name==='Main');const ops=[];let n=0;const dates=[];
 for(const x of ST.exc){const stops=x.stops.map(s=>{const m=matchDest(s);if(m&&m.id===main.id&&n<3){n++;dates.push(s.date);return {...s,pos:[s.pos[0]+0.00054,s.pos[1]],pid:'ChIJneighbor'+n}}return s});if(JSON.stringify(stops)!==JSON.stringify(x.stops))ops.push({s:'exc',put:{...x,stops}})}
 await save(ops);await recalcOps(viewAfter([]),{});return dates});
console.log('simulated neighbor visits on',moved);
// before the fix logic these were absorbed by Main (within 150 m)
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.click('[data-act=recalc]');await p.waitForTimeout(700);
let d=await dump(p);const main=d.dests.find(x=>x.name==='Main');
await p.click('nav button[data-id=dest]');await p.click('[data-act=dsplit]');await p.waitForTimeout(300);
const labels=await p.locator('[data-f=splitsel]').evaluateAll(es=>es.map(e=>e.parentElement.textContent.trim()));
const far=labels.map((l,i)=>[+l.match(/(\d+) m away/)[1],i]).filter(x=>x[0]>=50);console.log('visits ~60 m away:',far.length,'of',labels.length);ok(far.length===3,'the three displaced visits are visibly farther away in the list');
for(const [,i] of far)await p.locator('[data-f=splitsel]').nth(i).check();
await p.fill('#sp_name','Neighbor place');await p.click('[data-act=dsplitgo]');await p.waitForTimeout(900);
d=await dump(p);const nb=d.dests.find(x=>x.name==='Neighbor place');ok(nb&&nb.pins.length>=1&&nb.placeIds.length===3,'new destination has the three place ids and pins');
const mainLegs=d.trips.filter(t=>t.dest===main.id&&t.status!=='excluded'),nbLegs=d.trips.filter(t=>t.dest===nb.id);
const mv=new Set(moved);ok(nbLegs.length>0&&nbLegs.every(t=>mv.has(t.date)),'new destination only has legs from the three visits ('+nbLegs.length+' legs)');
ok(mainLegs.every(t=>!mv.has(t.date)||t.status==='excluded')&&mainLegs.length>0,'Main keeps the other visits and has none from those days ('+mainLegs.length+' legs)');
// re-import the same file: moved visits stay with the new destination, no duplicates
await p.click('nav button[data-id=home]');await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/Timeline.json');await p.waitForFunction(()=>document.querySelector('#busy').hidden);await p.waitForTimeout(800);
d=await dump(p);const keys=d.trips.map(t=>t.key);ok(keys.length===new Set(keys).size,'no duplicate legs after re-import');
console.log('errors',errs);await b.close()})().catch(e=>{console.error(e);process.exit(1)});
