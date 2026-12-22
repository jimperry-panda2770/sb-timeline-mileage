const {chromium}=require('playwright'),fs=require('fs');
const before=JSON.parse(fs.readFileSync('v2dump.json'));
const dump=p=>p.evaluate(()=>new Promise(ok=>{const q=indexedDB.open('timeline-mileage-db');q.onsuccess=()=>{const db=q.result,o={v:db.version},ns=[...db.objectStoreNames];let k=0;ns.forEach(n=>{db.transaction(n).objectStore(n).getAll().onsuccess=e=>{o[n]=e.target.result;if(++k===ns.length){db.close();ok(o)}}})}}));
(async()=>{
 fs.cpSync('profile','profile_a',{recursive:true});fs.cpSync('profile','profile_b',{recursive:true});
 // A: normal upgrade
 let ctx=await chromium.launchPersistentContext('./profile_a',{serviceWorkers:'block'});let p=ctx.pages()[0];const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8103/');await p.waitForTimeout(1500);
 const a=await dump(p);console.log('A version',a.v,'stores',Object.keys(a).join(','));
 console.log('home text:',(await p.locator('#main').innerText()).slice(0,300).replace(/\n/g,' | '));
 const ids=(x,n)=>new Set(x[n].map(r=>r.id));
 for(const n of ['imports','dests','exc','trips','reports']){const bs=ids(before,n),as=ids(a,n);console.log(n,'before',bs.size,'after',as.size,'missing',[...bs].filter(i=>!as.has(i)).length)}
 const appr=before.trips.filter(t=>t.status==='confirmed');const afterT=new Map(a.trips.map(t=>[t.id,t]));
 console.log('approved before',appr.length,'still confirmed/review:',appr.map(t=>afterT.get(t.id)&&afterT.get(t.id).status+(afterT.get(t.id).conflict?':'+afterT.get(t.id).conflict.kind:'')).join(','));
 console.log('meta schema',a.meta[0].schema,'needsRebuild',a.meta[0].needsRebuild,'rates',a.meta[0].rates.length,'home kept',JSON.stringify(a.meta[0].home)===JSON.stringify(before.meta[0].home));
 console.log('orphans/new trips:',a.trips.filter(t=>!ids(before,'trips').has(t.id)).length,'excluded now',a.trips.filter(t=>t.status==='excluded').length);
 console.log('all trips have key:',a.trips.every(t=>t.key),'dup keys:',a.trips.length-new Set(a.trips.map(t=>t.key)).size);
 console.log('errors A',errs);await ctx.close();
 // B: forced failure during upgrade
 ctx=await chromium.launchPersistentContext('./profile_b',{serviceWorkers:'block'});p=ctx.pages()[0];
 await p.addInitScript(()=>{const o=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v){if(v&&v.key===undefined&&v.dest&&v.x&&!window.__x){}if(v&&v.role!==undefined&&v.key&&v.dest)throw new Error('injected failure');return o.apply(this,arguments)}});
 await p.goto('http://localhost:8103/');await p.waitForTimeout(1500);
 console.log('B page text:',(await p.locator('#main').innerText()).slice(0,200));
 const b=await dump(p);console.log('B version',b.v,'trips',b.trips.length,'same as before',JSON.stringify(b.trips.map(t=>t.id).sort())===JSON.stringify(before.trips.map(t=>t.id).sort()),'no keys added',b.trips.every(t=>!t.key));
 await ctx.close();
})().catch(e=>{console.error(e);process.exit(1)});
