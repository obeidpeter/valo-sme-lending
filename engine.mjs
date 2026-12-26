// All money in integer kobo. This module is also bundled into the offline sandbox.
export const users = {
  sme: {label:'SME owner', name:'Ada Okoro'},
  cedar: {label:'Lender A', name:'Cedar Finance'},
  grove: {label:'Lender B', name:'Grove Credit'},
  fund: {label:'Capital provider', name:'Naira Treasury'},
  ops: {label:'Operations', name:'Operations desk'}
}
export const banks=['cedar','grove']
export const months=['Jul','Aug','Sep','Oct','Nov','Dec']
export const fields=['credits','transfers','duplicates','reversals','loans','expenses','debt']
// Sandbox price ceiling. 12% flat for 90 days is about 100% effective annual cost on three instalments.
// A placeholder policy. Live pricing limits need lender and counsel approval.
export const maxBps=1200
export const sample=[4800000,5100000,5000000,5300000,5200000,5600000].map(n=>[n+500000,200000,100000,50000,150000,3000000,200000])
export function check(ok,msg='Action unavailable',status=400) {
  if(!ok) throw Object.assign(new Error(msg),{status})
}
function requireRole(ok){check(ok,'Permission denied',403)}
function line(s,n=120){
  check(typeof s==='string'&&s.trim().length>1&&s.length<=n&&!/[<>\x00-\x1f]/.test(s),'Enter a short, plain-text description.')
  return s.trim()
}
function positive(i,limit,label='amount'){
  check(Number.isSafeInteger(i)&&i>0&&i<=limit,'Invalid '+label+'.')
  return i
}
const floor=Math.floor
const median=v=>{let a=[...v].sort((x,y)=>x-y);return (a[2]+a[3])/2}
export function assess(rows) {
  check(Array.isArray(rows)&&rows.length===6,'Six months of data are required.')
  for (let row of rows) check(Array.isArray(row)&&row.length===7&&row.every(v=>Number.isInteger(v)&&v>=0&&v<=1e9),'Use whole naira amounts up to 1 billion.')
  let sales=rows.map(([c,t,p,r,l])=>c-t-p-r-l)
  check(sales.every(v=>v>=0),'Excluded credits cannot exceed gross credits.')
  let inflow=median(sales),outflow=median(rows.map(r=>r[5])),debt=Math.max(...rows.map(r=>r[6]))
  let stress=inflow*90-outflow*100-debt*100
  let cap=Math.max(0,floor(stress*2/3))
  return {sales,inflow,outflow,debt,stress,cap,max:Math.min(1000000000,floor(cap*3/109)*100)}
}
export function terms(amount,bps) {
  positive(amount,1000000000)
  check(amount%100===0,'Loan principal must use whole naira.')
  check(Number.isInteger(bps)&&bps>=100&&bps<=maxBps,'Choose a 90-day rate between 1% and '+maxBps/100+'%.')
  let fee=floor((amount*150+5000)/10000),charge=floor((amount*bps+5000)/10000),total=amount+charge
  let first=Math.round(total/3),interest=Math.round(charge/3)
  let instalments=[0,1,2].map(i=>({day:(i+1)*30,amount:i===2?total-2*first:first,interest:i===2?charge-2*interest:interest}))
  let low=0,high=1
  for(let i=0;i<48;i++) {
    let r=(low+high)/2, pv=instalments.reduce((s,a)=>s+a.amount/(1+r)**(a.day/30),0)
    if(pv>amount)low=r;else high=r
  }
  return {amount,bps,charge,fee,total,instalments,annual:(1+low)**(365/30)-1}
}
export function base() {
  return {version:0,paused:[],day:0,org:null,rows:sample,selected:banks,case:null,tickets:[],audit:[],journal:[],commitment:1000000000}
}
export function summary(s) {
  let a=s.case,t=a?.funded?a.offers[a.chosen]:null
  let paid=a?.paid||0, used=0,earned=0,due=0,lateDays=0
  const plan=(t?.instalments||[]).map(i=>{
    let received=Math.max(0,Math.min(i.amount,paid-used))
    used+=i.amount;earned+=Math.min(i.interest,received)
    let open=i.amount-received
    if(i.day<=s.day)due+=open
    if(i.day<s.day&&open)lateDays=Math.max(lateDays,s.day-i.day)
    return {...i,received,open}
  })
  let outstanding=t?t.total-paid:0, deployed=t?t.amount-(paid-earned):0
  let status=a?.status||'Draft'
  if(t)status=!outstanding?'Repaid':a.defaulted?'Default':lateDays?'Overdue':'Current'
  let booked=a?.chosen?a.offers[a.chosen]:null
  return {status,paid,earned,deployed,due,lateDays,plan,outstanding,commitment:s.commitment,available:s.commitment-deployed-(booked&&!t?booked.amount:0),reserved:booked&&!t?booked.amount:0,projected:t?.charge||0,fee:t?.fee||0,atRisk:a?.defaulted&&!a.written?deployed:0,loss:a?.written||0,recovered:a?.recovered||0,principal:t?.amount||0}
}
// Journal perspective is the simulated funding lender. The fee is a separate expense.
// Recognise interest on receipt in this cash-basis illustration. No accrual or ECL reporting.
function post(s,kind,dr,cr,amount) {
  if(!amount)return
  positive(amount,2e9)
  s.journal.push({no:s.journal.length+1,day:s.day,kind,dr,cr,amount})
}
export function change(previous,actor,d) {
  let s=structuredClone(previous),a=s.case,role=Object.hasOwn(users,actor)
  requireRole(role&&!s.paused.includes(actor))
  let sme=actor==='sme',op=actor==='ops',bank=banks.includes(actor)
  let review=bank&&s.selected.includes(actor)&&a?.status==='Review'
  let event='',calc=assess(s.rows),m=summary(s)
  switch(d.action) {
    case 'access':
      requireRole(op&&Object.hasOwn(users,d.user)&&d.user!=='ops')
      check(typeof d.pause==='boolean' && d.pause!==s.paused.includes(d.user),'Access is already set.')
      if(d.pause)s.paused.push(d.user)
      else s.paused=s.paused.filter(u=>u!==d.user)
      event=users[d.user].label+(d.pause?' access paused':' access restored')
      break
    case 'profile':
      requireRole(sme&&!a)
      s.org={name:line(d.name,55),market:line(d.market,45),reg:line(d.reg,32)}
      check(/^DEMO-[0-9]{4}$/.test(s.org.reg),'Use a fictional code such as DEMO-2048.')
      event='Business profile saved';break
    case 'statement':
      requireRole(sme&&!a)
      assess(d.rows);s.rows=d.rows;event='Cash-flow records updated';break
    case 'apply':
      requireRole(sme&&!a)
      check(s.org,'Register the business first.')
      check(d.consent===true,'Confirm consent to share this application.')
      check(Array.isArray(d.selected)&&d.selected.length&&d.selected.every(x=>banks.includes(x)),'Choose a lender.')
      s.selected=[...new Set(d.selected)]
      positive(d.amount,1000000000)
      check(d.amount>=10000000&&d.amount%100===0,'Choose a whole-naira amount of at least ₦100,000.')
      check(d.amount<=calc.max,'Above the indicative limit. Correct the statement, lower the request or ask for review.')
      s.case={amount:d.amount,purpose:line(d.purpose),status:'Verification',offers:{},declines:{},requests:{},notes:[],paid:0}
      event='Application submitted';break
    case 'withdraw':
      requireRole(sme&&a&&!a.chosen)
      s.selected=[];s.case=null;event='Application withdrawn and sharing stopped';break
    case 'verify':
      requireRole(op&&a?.status==='Verification')
      check(d.verified===true,'Review the simulated business file first.')
      a.status='Review';event='Business verified for demo';break
    case 'return':
      requireRole(op&&a?.status==='Verification')
      s.tickets.push({q:'Verification review',answer:line(d.reason),day:s.day})
      s.case=null;event='Application returned for correction';break
    case 'request':
      requireRole(review&&!a.declines[actor]&&!a.offers[actor])
      a.requests[actor]=line(d.reason);event='Information requested';break
    case 'reply':
      requireRole(sme&&a?.status==='Review'&&banks.includes(d.bank)&&a.requests[d.bank])
      a.notes.push({bank:d.bank,text:line(d.text)})
      delete a.requests[d.bank];event='Information supplied';break
    case 'offer':{
      requireRole(review&&!a.declines[actor]&&!a.requests[actor])
      const t=terms(a.amount,d.bps)
      check(t.instalments.every(i=>i.amount<=calc.cap),'This price exceeds the instalment limit.')
      a.offers[actor]={...t,revision:s.version+1,reason:line(d.reason)}
      event='Terms offered';break}
    case 'decline':
      requireRole(review&&!a.declines[actor])
      a.declines[actor]=line(d.reason);delete a.offers[actor]; delete a.requests[actor]
      event='Application declined';break
    case 'accept':
      requireRole(sme&&a?.status==='Review'&&!a.chosen)
      check(banks.includes(d.bank)&&a.offers[d.bank]?.revision===d.revision&&d.revision,'Terms changed. Reopen the offer.',409)
      check(d.confirm===true,'Confirm the terms before accepting.')
      check(!s.paused.includes(d.bank),'This lender has been paused. Contact operations.')
      check(a.amount<=s.commitment,'Insufficient available capital.')
      a.chosen=d.bank;a.status='Accepted';event='Offer accepted';break
    case 'cancel':
      // Nothing is paid before release. Either party may back out and the case reopens for review.
      requireRole(a?.status==='Accepted'&&(sme||actor===a.chosen))
      if(bank){a.declines[actor]=line(d.reason);delete a.offers[actor]}
      delete a.chosen;a.status='Review'
      event=bank?'Funding declined before disbursement':'Acceptance cancelled before disbursement';break
    case 'release':
      requireRole(bank&&a?.chosen===actor&&a.status==='Accepted')
      a.funded=true;a.status='Funded'
      post(s,'Disbursement','Principal','Cash',a.amount)
      post(s,'Platform fee','Origination expense','Cash',a.offers[actor].fee)
      event='Inventory loan disbursed';break
    case 'payment':{
      requireRole((sme||op)&&a?.funded)
      const p=positive(d.amount,m.outstanding,'payment. Check the outstanding balance')
      const ref=line(d.ref,45)
      check(!a.receipts?.some(r=>r.ref===ref),'This receipt has already been applied.',409)
      a.paid+=p
      let interest=summary(s).earned-m.earned,principal=p-interest
      ;(a.receipts??=[]).push({ref,day:s.day,amount:p,principal,interest})
      post(s,a.defaulted?'Recovery':'Repayment','Cash',a.written?'Recovery income':'Principal',principal)
      if(a.written)a.recovered=(a.recovered||0)+principal
      post(s,'Interest','Cash','Interest income',interest)
      event=a.defaulted?'Recovery recorded':'Payment recorded';break}
    case 'advance':
      requireRole(op&&a?.funded&&m.outstanding>0)
      s.day+=positive(d.days,180,'number of days')
      check(s.day<=730,'The scenario is limited to two years.')
      event='Scenario advanced by '+d.days+' days';break
    case 'default':
      requireRole(bank&&a?.chosen===actor&&a.funded&&!a.defaulted)
      check(m.lateDays>=90,'A payment must be at least 90 days late in this demo.')
      a.defaulted=true;a.cause=line(d.reason);event='Default recorded';break
    case 'writeoff':
      requireRole(op&&a?.defaulted&&!a.written&&m.deployed>0)
      a.written=m.deployed
      post(s,'Write-off','Credit loss','Principal',m.deployed)
      event='Principal written off';break
    case 'ticket':
      requireRole(sme)
      s.tickets.push({q:line(d.text,240),day:s.day})
      event='Support case opened';break
    case 'resolve':
      requireRole(op&&Number.isInteger(d.id)&&s.tickets[d.id]&&!s.tickets[d.id].answer)
      s.tickets[d.id].answer=line(d.answer,240);event='Support case answered';break
    default: check(false,'Unknown action.')
  }
  s.version++
  s.audit.push({id:s.version,actor,event,day:s.day})
  return s
}
export function seed(stage='offers') {
  let s=base()
  function add(user,action,details={}){s=change(s,user,{action,...details})}
  if(stage==='new')return s
  add('sme','profile',{name:'Karu Home Supplies',reg:'DEMO-2048',market:'Gudu Market, Abuja'})
  add('sme','apply',{purpose:'Restock bathroom fittings for retail orders',amount:200000000,selected:banks,consent:true})
  add('ops','verify',{verified:true})
  add('cedar','offer',{bps:900,reason:'Stock cycle and stressed cash flow reviewed.'})
  add('grove','offer',{bps:1050,reason:'Inventory plan reviewed with additional risk margin.'})
  if(stage==='offers')return s
  add('sme','accept',{bank:'cedar',revision:4,confirm:true})
  add('cedar','release')
  add('ops','advance',{days:30})
  add('sme','payment',{ref:'REC-001',amount:72666667})
  if(stage==='late')add('ops','advance',{days:121})
  return s
}
// Pure role projections. Nothing private is sent to the capital view.
export function project(s,actor) {
  requireRole(Object.hasOwn(users,actor))
  if(s.paused.includes(actor))return {actor,version:s.version,day:s.day,denied:true}
  let v={actor,version:s.version,day:s.day,stats:summary(s)}
  if(actor==='fund') {
    if(!s.case?.chosen)v.stats.status='Undeployed'
    return v
  }
  if(actor==='ops')return {...structuredClone(s),...v}
  // The treasury envelope stays with treasury and operations.
  for(const k of ['commitment','available','reserved'])delete v.stats[k]
  if(actor==='sme') {
    let copy=structuredClone(s)
    delete copy.journal;delete copy.commitment;delete copy.paused
    copy.audit=copy.audit.filter(x=>!x.event.includes(" access "))
    return {...copy,...v}
  }
  let a=s.case
  if(!a||!s.selected.includes(actor)||a.status==='Verification'||(a.chosen&&a.chosen!==actor))return {actor,version:s.version,day:0}
  return structuredClone({...v,org:s.org,rows:s.rows,case:{...a,offers:a.offers[actor]?{[actor]:a.offers[actor]}:{},requests:a.requests[actor]?{[actor]:a.requests[actor]}:{},declines:a.declines[actor]?{[actor]:a.declines[actor]}:{},notes:a.notes.filter(n=>n.bank===actor)}})
}
