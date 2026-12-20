const fs=require('fs'),vm=require('vm');
const ctx={console,Intl,Math,Date,JSON,crypto:require('crypto').webcrypto,structuredClone};ctx.globalThis=ctx;vm.createContext(ctx);
for(const f of ['00-util.js','10-engine.js','20-seed.js'])vm.runInContext(fs.readFileSync('src/js/'+f,'utf8'),ctx,{filename:f});
const {util:U,engine:E,seed:S}=ctx.SP;let fails=0;
const ok=(c,m)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('ok  ',m)};
const t0=Date.now();const s=S.sampleState();console.log('seed ms',Date.now()-t0,'entries',s.entries.length);
const b=E.makeBook(s);
// every entry balanced
ok(s.entries.every(e=>e.kind==='close'||e.lines.reduce((x,l)=>x+(l.dr||0)-(l.cr||0),0)===0),'all entries balance');
const tb=b.trialBalance(U.today());ok(tb.dr===tb.cr,'trial balance equal '+U.money(tb.dr));
const bs=b.balanceSheet(U.today());ok(bs.diff===0,'balance sheet balances, diff '+bs.diff);
console.log('assets',U.money(bs.ta),'liab',U.money(bs.tl),'equity',U.money(bs.te),'profitAcc',U.money(bs.profitAcc),'current',U.money(bs.current));
const cash=b.balance(1000);ok(cash>0,'cash positive '+U.money(cash));
b.bankAccounts().forEach(a=>console.log('  ',a.name,U.money(b.balance(a.code))));
console.log('lock',s.business.lockDate);
const T=U.today(),r={from:U.monthStart(T),to:T};const p=b.pnl(r);console.log('this month',U.money(p.ti),U.money(p.te),U.money(p.net));
const t=b.totals();console.log('to receive',U.money(t.receive),'to pay',U.money(t.pay));
console.log('ageing AR',b.ageing(1100).map(x=>[x.p.name,x.b.map(v=>v/100),x.days]));
console.log('ageing AP',b.ageing(2100).map(x=>[x.p.name,x.b.map(v=>v/100)]));
// sales/close: P&L of closed period still reported
const q=b.pnl({from:U.fyStart(T),to:s.business.lockDate});ok(q.ti>0,'closed period still shows income '+U.money(q.ti));
// new customer, sale on credit, receive more than due -> advance
const c=b.addPerson({name:'Test Customer',kind:'customer'});
const e1=b.add({kind:'sale',date:T,input:{category:4010,method:'credit',person:c.id,amount:100000}});
const e2=b.add({kind:'receive',date:T,input:{person:c.id,account:1000,amount:150000}});
let pb=b.personBalance(c.id);ok(pb.ar===0&&pb.custAdv===50000,'overpayment becomes advance');
// edit sale up -> receipt re-split
b.update(e1.id,{kind:'sale',date:T,input:{category:4010,method:'credit',person:c.id,amount:200000}});
pb=b.personBalance(c.id);ok(pb.ar===50000&&pb.custAdv===0,'edit re-derives later split: ar '+pb.ar+' adv '+pb.custAdv);
// delete sale -> all advance
b.remove(e1.id);pb=b.personBalance(c.id);ok(pb.custAdv===150000&&pb.ar===0,'delete re-derives');
// new credit sale uses advance first
b.add({kind:'sale',date:T,input:{category:4010,method:'credit',person:c.id,amount:100000}});pb=b.personBalance(c.id);ok(pb.custAdv===50000&&pb.ar===0,'credit sale consumes advance');
// locked date rejected
let threw=false;try{b.add({kind:'sale',date:s.business.lockDate,input:{category:4010,method:'cash',account:1000,amount:100}})}catch(e){threw=e.message}ok(threw,'locked date rejected: '+threw);
// future date
threw=false;try{b.add({kind:'sale',date:U.addDays(T,1),input:{category:4010,method:'cash',account:1000,amount:100}})}catch(e){threw=e.message}ok(threw,'future rejected');
// unbalanced journal
threw=false;try{b.add({kind:'journal',date:T,lines:[{acc:1000,dr:100},{acc:4010,cr:90}]})}catch(e){threw=e.message}ok(threw,'unbalanced rejected: '+threw);
// journal making receivable negative
threw=false;try{b.add({kind:'journal',date:T,lines:[{acc:1000,dr:99999900},{acc:1100,cr:99999900,pid:c.id}]})}catch(e){threw=e.message}ok(threw,'negative control rejected: '+threw);
// reopen and close
const lock=s.business.lockDate;b.reopen();ok(s.business.lockDate==='','reopen clears lock');
ok(b.balanceSheet(T).diff===0,'still balanced after reopen');b.closeThrough(lock);ok(b.balance(3200)!==0,'profit account has balance '+U.money(b.balance(3200)));
// ledger running
const lg=b.ledger({code:1000,from:U.monthStart(T),to:T});ok(lg.close===b.balance(1000),'ledger closing = balance');
const pl=b.ledger({code:'P',pid:c.id});console.log('person ledger close',pl.close,'net',b.personBalance(c.id).net);ok(pl.close===b.personBalance(c.id).net,'person ledger matches net');
ok(U.toPaisa('1,250.5')===125050&&U.toPaisa('120+45*2')===21000&&isNaN(U.toPaisa('12.345')),'amount parsing');
console.log(fails?fails+' FAILED':'ALL PASS');
// index invalidation & speed
{const t=Date.now();for(let i=0;i<300;i++)b.balance(1000,{from:'2026-11-01'});console.log('300 balances ms',Date.now()-t);
const before=b.balance(1000);b.add({kind:'sale',date:U.today(),input:{category:4010,method:'cash',account:1000,amount:12300}});ok(b.balance(1000)===before+12300,'index refreshes after add');
const pp=U.prevPeriod({from:'2026-12-01',to:'2026-12-20'});ok(pp.from==='2026-11-01'&&pp.to==='2026-11-20','prev month-to-date');
ok(U.prevPeriod({from:'2026-03-01',to:'2026-03-31'}).to==='2026-02-28','prev clamps month end');
ok(U.compact(125000000)==='1.3M','compact M');

// inventory: same case as the database tests
{const s2=S.emptyState();const b2=E.makeBook(s2);const T=U.today(),D=U.addDays(T,-3);
const x=b2.saveItem(null,{name:'Pen',unit:'pcs',price:5000,income:4010});
b2.add({kind:'purchase',date:D,input:{items:[{item:x.id,qty:10,price:10000}],amount:100000,method:'cash',account:1000}});
b2.add({kind:'purchase',date:D,input:{items:[{item:x.id,qty:10,price:13000}],amount:130000,method:'cash',account:1000}});
const e1=b2.add({kind:'sale',date:U.addDays(D,1),input:{items:[{item:x.id,qty:15,price:20000}],amount:300000,method:'cash',account:1000}});
ok(e1.lines.find(l=>l.acc===5000).dr===172500,'COGS 15 of 20 at average = 1,725.00');
const e2=b2.add({kind:'sale',date:U.addDays(D,2),input:{items:[{item:x.id,qty:5,price:20000}],amount:100000,method:'cash',account:1000}});
ok(e2.lines.find(l=>l.acc===5000).dr===57500,'last 5 clear remaining value exactly');
const st=b2.itemStock(x.id);ok(st.qty===0&&st.value===0,'stock and value back to zero');
const e3=b2.add({kind:'sale',date:T,input:{items:[{item:x.id,qty:2,price:20000}],amount:40000,method:'cash',account:1000}});
ok(e3.lines.find(l=>l.acc===5000).dr===26000&&b2.itemStock(x.id).qty===-2,'no stock: allowed, cost from last purchase');
b2.update(e1.id,{kind:'sale',date:U.addDays(D,1),input:{items:[{item:x.id,qty:10,price:20000}],amount:200000,method:'cash',account:1000}});
ok(b2.itemStock(x.id).qty===3,'edit re-derives later stock');
const a=b2.add({kind:'adjust',date:T,input:{item:x.id,qty:-1},memo:'Damaged'});ok(a.lines.length===2&&a.lines[0].acc===5000,'stock loss posts to COGS');
let threw=false;try{b2.add({kind:'journal',date:T,lines:[{acc:1200,dr:100},{acc:1000,cr:100}]})}catch(e){threw=/stock adjustment/.test(e.message)}ok(threw,'journal cannot touch inventory');
const tb2=b2.trialBalance(T);ok(tb2.dr===tb2.cr,'trial balance with stock');}
{const inv=b.balance(1200),sum=s.items.reduce((t,x)=>t+b.itemStock(x.id).value,0);ok(inv===sum,'inventory account = sum of item values '+U.money(inv));}
console.log(fails?fails+' FAILED':'ALL PASS 2');}
