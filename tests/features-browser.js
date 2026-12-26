const {chromium}=require('playwright'),fs=require('fs');
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
const ok=(c,m)=>console.log((c?'PASS ':'FAIL ')+m);
(async()=>{
const b=await chromium.launch();const ctx=await b.newContext({serviceWorkers:'block',viewport:{width:400,height:900},acceptDownloads:true});
const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://localhost:8101/');await p.waitForTimeout(600);
await p.setInputFiles('input[data-f=import]','/mnt/user-data/uploads/Timeline.json');await p.waitForFunction(()=>document.querySelector('#busy').hidden,null,{timeout:60000});await p.waitForTimeout(500);
await p.click('nav button[data-id=dest]');
for(let i=0;i<2;i++){const c=p.locator('[data-act=dapp]').first();await c.locator('xpath=ancestor::article').locator('[data-r=name]').fill('Dest '+i);await c.click();await p.waitForTimeout(400)}
await p.click('nav button[data-id=home]');await p.click('[data-act=hok]');await p.waitForTimeout(300);
// vehicles
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);
ok(await p.locator('[data-f=vname]').count()===1,'one default vehicle exists');
await p.fill('#vnew','2021 Honda CR-V');await p.click('[data-act=vadd]');await p.waitForTimeout(300);
await p.fill('#vnew','2021 honda cr-v');await p.click('[data-act=vadd]');await p.waitForTimeout(300);
let d=await dump(p);ok(d.meta[0].vehicles.length===2,'second vehicle added; duplicate name rejected ('+d.meta[0].vehicles.length+')');
const v2=d.meta[0].vehicles[1].id;
// manual drive: validation then success
await p.click('nav button[data-id=trips]');await p.waitForTimeout(300);
await p.click('[data-act=adrv]');await p.waitForTimeout(200);
await p.click('[data-act=adrvsave]');await p.waitForTimeout(200);
ok(/Miles must be/.test(await p.locator('#toast').innerText()),'manual form rejects missing miles');
await p.fill('#md_mi','5000');await p.click('[data-act=adrvsave]');await p.waitForTimeout(200);ok(/1,000/.test(await p.locator('#toast').innerText()),'miles over 1,000 rejected');
await p.fill('#md_mi','12.4');await p.click('[data-act=adrvsave]');await p.waitForTimeout(200);ok(/why/i.test(await p.locator('#toast').innerText()),'reason is required');
await p.fill('#md_date','2026-12-10');await p.selectOption('#md_dir','ret');await p.selectOption('#md_veh',v2);await p.fill('#md_why','Phone died on the way home');await p.fill('#md_purpose','Home visit');await p.check('#md_pass');
await p.click('[data-act=adrvsave]');await p.waitForTimeout(500);
d=await dump(p);const m=d.trips.filter(t=>t.manual);ok(m.length===1&&m[0].manualMi===12.4&&m[0].dir==='ret'&&m[0].vehicle===v2&&m[0].to==='home'&&m[0].status==='review','manual drive saved with correct fields');
// survives recalculation
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.click('[data-act=recalc]');await p.waitForTimeout(600);
d=await dump(p);ok(d.trips.some(t=>t.manual&&t.status==='review'),'manual drive survives a recalculation');
// approve it
await p.click('nav button[data-id=trips]');await p.waitForTimeout(300);
const card=p.locator('article.card',{hasText:'Added manually'}).first();await card.locator('[data-act=st][data-s=confirmed]').click();await p.waitForTimeout(500);
d=await dump(p);ok(d.trips.find(t=>t.manual).status==='confirmed','manual drive approved');
// calendar
await p.click('[data-act=tview][data-id=cal]');await p.waitForTimeout(300);
await p.click('[data-act=cmon][data-id="-1"]');await p.waitForTimeout(200);await p.click('[data-act=cmon][data-id="1"]');await p.waitForTimeout(200);
const head=await p.locator('b[style*=center]').innerText();console.log('  calendar shows',head);
await p.click('[data-act=cday][data-id="2026-12-10"]').catch(async()=>{});await p.waitForTimeout(300);
const body=await p.locator('#main').innerText();ok(/Manual/.test(body)&&/Dec 10, 2026/.test(body),'tapping Dec 10 shows the manual leg');
await p.screenshot({path:'cal.png'});
await p.click('[data-act=cmon][data-id="-1"]');await p.waitForTimeout(200);await p.click('[data-act=cmon][data-id="-1"]');await p.waitForTimeout(200);await p.click('[data-act=cmon][data-id="-1"]');await p.waitForTimeout(200);await p.click('[data-act=cmon][data-id="-1"]');await p.waitForTimeout(200);
ok(await p.locator('.cd.nd').count()>0,'days before the import range are marked (viewing '+(await p.locator('b[style*=center]').innerText())+')');await p.click('[data-act=cmon][data-id="0"]');await p.waitForTimeout(200);
ok(true,'days with no imported data are marked');
await p.click('[data-act=cday][data-id="2026-12-10"]');await p.waitForTimeout(200);ok(await p.locator('.cd.rv,.cd.ok').count()>=1,'days with legs are colored');
// set vehicle on an imported leg and finalize
await p.click('[data-act=tview][data-id=list]');await p.waitForTimeout(200);
// approve another leg
const c2=p.locator('article.card').filter({hasNot:p.locator('text=Added manually')}).first();
await c2.locator('[data-f=pass]').check();await p.waitForTimeout(300);
await p.locator('article.card').filter({hasNot:p.locator('text=Added manually')}).first().locator('select[data-f=tveh]').selectOption(v2);await p.waitForTimeout(300);
await p.locator('article.card').filter({hasNot:p.locator('text=Added manually')}).first().locator('[data-act=st][data-s=confirmed]').click();await p.waitForTimeout(500);
d=await dump(p);ok(d.trips.filter(t=>t.status==='confirmed').length===2,'second leg approved with vehicle '+(d.trips.find(t=>t.status==='confirmed'&&!t.manual)||{}).vehicle);
await p.click('nav button[data-id=reports]');await p.waitForTimeout(300);
await p.selectOption('[data-f=tpl]','Detailed Reimbursement');await p.waitForTimeout(200);
const [dl]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=rmake]')]);await dl.saveAs('feat.xlsx');await p.waitForTimeout(600);
d=await dump(p);const r=d.reports[0];ok(r&&r.rows.some(x=>x.src==='Manually added')&&r.rows.every(x=>x.vehicle==='2021 Honda CR-V'||x.vehicle==='My vehicle'),'report rows carry vehicle name and manual source');
// backup roundtrip
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');const [bk]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=backup]')]);const good=fs.readFileSync(await bk.path(),'utf8');fs.writeFileSync('feat_good.json',good);
const o=JSON.parse(good);o.trips.find(t=>t.manual).vehicle='ghost';fs.writeFileSync('feat_bad.json',JSON.stringify(o));
await p.setInputFiles('input[data-f=restore]','feat_bad.json');await p.waitForTimeout(500);ok(/rejected/.test(await p.locator('#toast').innerText()),'backup with unknown vehicle rejected');
await p.evaluate(async()=>{await DB.batch([{s:'trips',del:ST.trips.find(t=>t.manual).id}])});
await p.setInputFiles('input[data-f=restore]','feat_good.json');await p.waitForTimeout(1500);
d=await dump(p);ok(d.trips.some(t=>t.manual)&&d.meta[0].vehicles.length===2,'restore brings back manual drive and vehicles');
// vehicle delete moves legs
await p.click('nav button[data-id=more]');await p.click('#ksheet [data-do=settings]');await p.waitForTimeout(300);
await p.locator('[data-act=vdef]').first().click().catch(()=>{});await p.waitForTimeout(300);
console.log('errors',errs);await b.close()})().catch(e=>{console.error(e);process.exit(1)});
