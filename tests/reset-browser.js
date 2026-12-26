const {chromium}=require('playwright'),fs=require('fs');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({serviceWorkers:'block',acceptDownloads:true});const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
let word='RESET';p.on('dialog',d=>d.accept(word));
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/Timeline.json');await p.waitForFunction(()=>document.querySelector('#busy').hidden,null,{timeout:60000});await p.waitForTimeout(500);
await p.click('nav button[data-id=dest]');for(let i=0;i<2;i++){const c=p.locator('[data-act=dapp]').first();await c.locator('xpath=ancestor::article').locator('[data-r=name]').fill('Dest '+i);await c.click();await p.waitForTimeout(400)}
await p.click('nav button[data-id=home]');await p.click('[data-act=hok]');await p.waitForTimeout(300);
// approve one leg and report it
await p.click('nav button[data-id=trips]');const c=p.locator('article.card').first();await c.locator('[data-f=pass]').check();await p.waitForTimeout(300);await p.locator('article.card').first().locator('[data-act=st][data-s=confirmed]').click();await p.waitForTimeout(500);
await p.click('nav button[data-id=reports]');await p.waitForTimeout(300);await Promise.all([p.waitForEvent('download'),p.click('[data-act=rmake]')]);await p.waitForTimeout(700);
let d=await dump(p);console.log('before:',d.imports.length,'imports',d.exc.length,'outings',d.trips.length,'legs',d.reports.length,'report',d.dests.length,'dests');
// wrong word cancels
word='nope';await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.click('[data-act=rst1]');await p.waitForTimeout(500);let e=await dump(p);ok(e.trips.length===d.trips.length,'wrong confirmation word changes nothing');
word='RESET';const [bk]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=rst1]')]);await p.waitForTimeout(800);
e=await dump(p);const rep=e.trips.filter(t=>t.status==='reported');ok(bk.suggestedFilename().includes('before-clear-imports'),'backup downloaded first ('+bk.suggestedFilename()+')');
ok(e.imports.length===0&&e.trips.length===rep.length&&rep.length>0&&e.reports.length===1&&e.dests.length===d.dests.length&&e.exc.every(x=>rep.some(t=>t.x===x.id)),'option 1 keeps reported legs, their outings, reports and destinations; clears the rest ('+e.trips.length+' legs, '+e.exc.length+' outings kept)');
// backup still valid
const good=fs.readFileSync(await bk.path(),'utf8');ok(!!JSON.parse(good).trips.length,'pre-reset backup contains the data');
// post-reset state is itself a valid backup
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);const [b2]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=backup]')]);fs.writeFileSync('after1.json',fs.readFileSync(await b2.path()));
await p.setInputFiles('input[data-f=restore]','after1.json');await p.waitForTimeout(1200);ok(!/rejected/.test(await p.locator('#toast').innerText()),'database left after option 1 passes backup validation');
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);
const [b3]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=rst2]')]);await p.waitForTimeout(900);
e=await dump(p);ok(['imports','dests','exc','trips','reports','audit','legacy'].every(k=>e[k].length===0)&&e.meta.length===1&&!e.meta[0].home,'option 2 empties every store and leaves default settings');
console.log('  home:',(await p.locator('#main').innerText()).slice(0,100).replace(/\n/g,' | '));
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);ok((await p.locator('#main').innerText()).includes('Vehicles'),'settings open after erase');
await p.setInputFiles('input[data-f=restore]',await b3.path());await p.waitForTimeout(1500);e=await dump(p);ok(e.trips.length>0&&e.reports.length===1,'restoring the pre-erase backup brings everything back');
console.log('errors',errs);await b.close()})().catch(e=>{console.error(e);process.exit(1)});
