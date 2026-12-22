const {chromium}=require('playwright'),fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await(await b.newContext({serviceWorkers:'block'})).newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://localhost:8101/');await p.waitForTimeout(500);
const data=await p.evaluate(async()=>{
 const long='Customer visit '+'x'.repeat(5000)+'\u0001bad';
 const mk=(dest,date,dr,miles,amt,purpose)=>({tripId:dest+date,dest,date,dir:dr,dr,arrive:'9:00a',depart:'9:20a',purpose,rate:.76,amt,map:'https://www.google.com/maps/search/?api=1&query=1,2&x=<a>',actual:miles,src:'Timeline recorded',short:miles,detour:0,dwhy:'',comment:'tolls "5" & parking',pass:'Yes',conf:'high',miles});
 const rows=[mk('Acme & Sons <Ltd> "Q"','2026-11-03','out',12.34,9.38,'Install; tab\there\nnewline ☕ é 日本'),mk('=SUM(A1)','2026-11-04','ret',0.5,0.38,long),mk("O'Brien [West]: Co/Inc?",'2026-12-31','chain',3,2.28,'x')];
 const r={id:'r',name:'Mileage test',from:'2026-11-03',to:'2026-12-31',created:'2026-12-21T10:00:00Z',tpl:'Detailed Reimbursement',cols:['dest','date','dir','arrive','depart','purpose','miles','rate','amt','map','actual','src','short','detour','dwhy','comment'],rows,dec:1,out:12.3,ret:.5,chain:3,miles:15.8,total:12.04,rates:[{from:'2026-01-01',rate:.725,type:'IRS',note:'n'},{from:'2026-07-01',rate:.76,type:'IRS',note:'IRS & co'}],rateType:'IRS',basis:'actual',cert:null,submitted:false,paid:false};
 let blob;window.dl=(n,c)=>{blob=c};
 await exportReport(r,'xlsx');const u=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s)});
fs.writeFileSync('test.xlsx',Buffer.from(data,'base64'));console.log('errs',errs);await b.close()})();
