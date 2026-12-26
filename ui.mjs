import {users,banks,months,fields,sample,maxBps,assess,terms,seed,project,change} from './engine.mjs'
const offline=!!globalThis.VALO_BUNDLE
const root=document.querySelector('#root'),dialog=document.querySelector('#modal'),msg=document.querySelector('#message')
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const ng=(k,full=false)=>(k<0?'−₦':'₦')+(Math.abs(k)/100).toLocaleString('en-GB',{minimumFractionDigits:full||k%100?2:0,maximumFractionDigits:2})
const kobo=x=>Math.round(Number(x)*100)
const date=(d)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(Date.UTC(2027,0,1+d))
const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
let state={},full,role='sme',page='home',busy=false,timer,lab,storage=true
const profileKey='valo-sandbox-2027-4'
function cache(){
  try{localStorage.setItem(profileKey,JSON.stringify({role,full,page}))}catch{storage=false}
}
async function call(path,body){
  if(offline) {
    if(path==='lab')return globalThis.VALO_BUNDLE
    if(path==='login')role=body.account
    if(path==='action'){
      if(body.data.action==='reset'){
        full=seed(body.data.stage)
        role=body.data.stage==='late'?'cedar':'sme'
      }else full=change(full,role,body.data)
    }
    cache()
    return project(full,role)
  }
  let r
  try{r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Valo':'local'},body:JSON.stringify(body)}:{cache:'no-store'})}
  catch{throw Error('No connection to the local server. Reconnect and refresh before retrying.')}
  let result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
}
const icons={
  arrow:'M4 12h15m-6-6 6 6-6 6',down:'m6 9 6 6 6-6',refresh:'M21 4v6h-6M3 20v-6h6M20 10a8.5 8.5 0 0 0-16-2m0 6a8.5 8.5 0 0 0 16 2',
  menu:'M4 7h9m4 0h3M4 17h3m4 0h9 M13 5h4v4h-4zM7 15h4v4H7z',
  x:'M6 6l12 12M6 18 18 6',tip:'M12 8h.01M12 12v4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  done:'m5 12 4 4L19 6',shield:'M12 3 4 6v6q1 6 8 9 7-3 8-9V6ZM8 12l3 3 5-6',
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v5M17 3v5M3 11h18',
  loan:'M3 6h18v13H3ZM3 10h18M7 15h3',store:'M4 11v9h16v-9M3 10l2-6h14l2 6q-3 4-6 0-3 4-6 0-3 4-6 0ZM10 20v-5h4v5',
  chart:'M5 18v-5M12 18V4M19 18V8',note:'M6 3h9l4 4v14H5V3h1ZM9 11h6M9 15h4',
  cedar:'M4 15 12 3l8 12H4ZM12 3v18M5 19h14',grove:'M4 13q11 0 15-10 3 19-11 15M4 21l10-10',
  chain:'M9 15l6-6M11 6l1-1a5 5 0 0 1 7 7l-2 2m-4 4-1 1a5 5 0 0 1-7-7l2-2',
  eth:'M12 2 5 12l7 4 7-4ZM5 15l7 7 7-7M12 2v13'
}
function ico(name,size=18){return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`}
const logo=`<span class="brand"><svg width="35" height="34" viewBox="0 0 36 34" aria-hidden="true"><path d="M0 3h9l13 27h-9Z" fill="currentColor"/><path d="M25 3h10L22 30h-9Z" fill="#45aa7a"/><path d="m13 30 4.55-9.48L22 30Z" fill="#9ee18c"/></svg>Valo</span>`
function contour(){return `<svg class="ribbon" viewBox="0 0 410 315" fill="none" aria-hidden="true" preserveAspectRatio="xMidYMid slice">${Array.from({length:55},(_,i)=>`<path d="M${12+i*3} -66 Q${125+i*2} ${77+i*6} ${130+i*3} ${118+i*3} T${216+i*2.6} ${204+i*2} C${300+i*2} ${168+i*2} ${265+i} ${24+i*3} 480 ${14+i*4}" stroke="${i%9===0?'#e2f8b1':'#b9ee90'}" opacity="${.17+i*.009}" stroke-width="${i%9===0?1.2:.85}"/>`).join('')}</svg>`}
const btn=(action,label,cls='',icon='')=>`<button type="button" data-act="${action}" class="btn ${cls}">${label}${icon?ico(icon,17):''}</button>`
const link=(action,label)=>`<button type="button" data-act="${action}" class="link">${label}${ico('arrow',16)}</button>`
const tag=(s,c='')=>`<span class="tag ${c}">${s}</span>`
const panel=(s,c='')=>`<section class="panel ${c}">${s}</section>`
const pair=(k,v)=>`<div class="entry"><span>${k}</span><b>${v}</b></div>`
const top=(l,r='')=>`<div class="between wrap"><h2>${l}</h2>${r}</div>`
const hint=(s,c='')=>`<div class="info ${c}">${ico('tip')}<span>${s}</span></div>`
const field=(label,name,v='',props='required')=>`<label>${label}<input name="${name}" value="${esc(v)}" ${props}></label>`
const cash=(label,name,v,max,min=0.01,step=0.01)=>field(label,name,v,`type="number" min="${min}" max="${max}" step="${step}" required`)
const tick=(s,k='confirm',checked=false,required=true)=>`<label class="check"><input type="checkbox" name="${k}" ${checked?'checked':''} ${required?'required':''}>${s}</label>`
const form=(type,inside,label,cls='')=>`<form data-type="${type}" class="stack">${inside}<button class="btn wide ${cls}" type="submit">${label}</button></form>`
const table=(headers,rows)=>`<div class="scroll" tabindex="0"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
const intro=(title,subtitle)=>`<div class="headline between"><div><h1>${title}<span>.</span></h1><div class="sub">${subtitle}</div></div><div class="flex date">${ico('calendar',16)}${date(state.day)} · Simulation</div></div>`
const bankname=k=>`<div class="flex bankrow"><span class="co ${k}">${ico(k,22)}</span><div><div class="offer-name">${users[k].name}</div><small>${state.case.offers[k]?.bps/100}% flat · 90 days</small></div></div>`
const offers=()=>Object.entries(state.case?.offers||{}).sort((x,y)=>x[1].total-y[1].total)
function toast(s){clearTimeout(timer);msg.hidden=false;msg.textContent=s;timer=setTimeout(()=>msg.hidden=true,4000)}
function popup(name,html){
  dialog.innerHTML=`<div class="between head"><h2 id="dialog-title">${name}</h2><button type="button" class="icon" aria-label="Close" data-act="close">${ico('x')}</button></div><div class="error" role="alert" hidden></div>${html}`
  if(!dialog.open)dialog.showModal()
}
function fail(e){
  const box=(dialog.open?dialog:root).querySelector('.error')
  if(!box)return toast(e.message)
  box.hidden=false;box.textContent=e.message;box.scrollIntoView({block:'center'})
}
function savePage(p='home'){
  page=p;if(offline)cache()
  dialog.close();render();window.scrollTo(0,0)
}
async function act(data,p=page,note='Saved'){
  state=await call('action',{data,id:id(),version:state.version})
  savePage(p);toast(note)
}
function barChart(){
  let c=assess(state.rows)
  let expenses=state.rows.map(r=>r[5]+r[6]),max=Math.max(...c.sales,...expenses)
  let top=Math.max(3,Math.ceil(max/3000000)*3)
  const y=n=>158-144*n/1e6/top
  return `<svg class="flowchart" viewBox="0 0 560 194" role="img" aria-label="Monthly sales and outgoings July to December 2026. Numbers available in cash flow.">
  ${[0,1,2,3].map(i=>`<path d="M51 ${158-48*i}h506" stroke="#dce8de" stroke-dasharray="${i?'4,4':'none'}"/><text x="0" y="${162-48*i}" font-size="12" fill="#647871">${i?+(top*i/3).toFixed(1)+'m':'₦0'}</text>`).join('')}
  ${c.sales.map((v,i)=>`<g transform="translate(${92+i*84} 0)"><rect x="-22" y="${y(v)}" width="20" height="${158-y(v)}" rx="4" fill="#14755e"><title>${ng(v*100)}</title></rect><rect x="2" y="${y(expenses[i])}" width="20" height="${158-y(expenses[i])}" rx="4" fill="#c8dfb9"><title>${ng(expenses[i]*100)}</title></rect><text x="0" y="181" text-anchor="middle" font-size="12" fill="#49615a">${months[i]}</text></g>`).join('')}</svg>`
}
function cashPanel(detail=false){
  return panel(top('Business cash flow',detail?tag('Jul – Dec 2026','grey'):link('tab:cash','View details'))+`<div class="graphnum">${ng(assess(state.rows).inflow*100)} <span class="chart-caption">median monthly sales</span></div><div class="legend marg"><span class="key"><i></i>Trading receipts</span><span class="key inv"><i></i>Expenses &amp; debt</span></div>`+barChart())
}
function timeline(n=5){
  return panel(top('Recent activity',n===5?tag('Case 001','grey'):'')+`<div class="short">${state.audit.slice(-n).reverse().map(r=>`<div class="event"><span class="circle">${ico(r.actor==='ops'?'shield':banks.includes(r.actor)?r.actor:'note')}</span><div><b>${esc(r.event)}</b><div><small>${users[r.actor].name} · ${date(r.day)}</small></div></div></div>`).join('')||'<p>Register a business to start the timeline.</p>'}</div>`)
}
function hero(title,value,explain,action='',label='Inventory finance'){
  return `<section class="hero">${contour()}${tag('<span class="dot"></span>'+label)}<div><div class="eye">${title}</div><div class="amount">${value}</div><p class="sub">${explain}</p></div>${action}</section>`
}
function brief(k,t,compact=false){
  return `<div class="between wrap">${bankname(k)}${compact?'':tag('Fictional lender','grey')}</div>
  <div class="short">${pair('You receive',ng(t.amount))}${pair('Interest',ng(t.charge))}${pair('Fees / late charges','₦0 / ₦0')}${pair('Total repayment',ng(t.total))}${pair('Effective annual cost',(t.annual*100).toFixed(2)+'%')}</div>
  <div class="short smallcaps">Payment schedule</div>${t.instalments.map(i=>pair(date(i.day),ng(i.amount,true))).join('')}
  <p class="note">Disbursement on 1 Jan 2027. No collateral or guarantee. No extra fee for early payment. The full fixed charge remains payable in this simulation.</p>`
}
function finance(){
  const a=state.case,m=state.stats,calc=assess(state.rows),list=offers()
  if(a?.funded)return repayment()
  if(a?.chosen)return `<div class="duo">${panel(brief(a.chosen,a.offers[a.chosen]))}${panel(`<div class="stack"><h2>Waiting for disbursement</h2><p>You accepted ${users[a.chosen].name}’s terms. Only that lender can release the funds. The other offer is closed.</p><p class="small">Nothing has been paid yet. You can cancel before the funds are released and compare your offers again.</p>${btn('controls','Open demo controls','soft','menu')}${btn('cancel','Cancel acceptance','light small')}</div>`)}</div>`
  if(!a)return `<div class="grid">${panel(`<div class="stack"><h2>Inventory finance request</h2>${state.org?`<p>${esc(state.org.name)} · ${esc(state.org.market)}</p>${form('apply',cash('Amount to borrow (₦)','amount',Math.min(2000000,calc.max/100),10000000,100000,1)+field('What stock are you buying?','purpose','Restock bathroom fittings for retail orders','required maxlength="120"')+`<div class="stack sm"><div class="field">Choose who receives your application</div>${banks.map(k=>tick(users[k].name,k,true,false)).join('')}</div>`+tick('I agree to share this business profile, statement and request with the selected lenders for credit review. I can withdraw before accepting an offer.','consent'),'Submit application')}${link('profile','Edit registration')}`:`<p>Register a fictional business first. The sample statement is ready to check and edit.</p>${btn('profile','Register business','','arrow')}`}</div>`)}${panel(`<h2>Affordability check</h2><div class="num">${ng(calc.max)}</div><p>Indicative limit at a 9% charge for 90 days. Each of three instalments must fit inside your stressed cash-flow limit of ${ng(calc.cap)}.</p><div class="marg">${link('tab:cash','Check my statement')}</div>${hint('This is an estimate. A lender will make the decision and may offer different terms.') }`)}</div>`
  const pending=state.selected.filter(k=>!a.offers[k]&&!a.declines[k])
  return `<div class="stack">
  <div class="between wrap"><p>${ng(a.amount)} for 90 days · ${esc(a.purpose)}</p>${btn('withdraw','Withdraw application','light small')}</div>
  ${list.length?`<div class="duo">${list.map(([k,t],i)=>panel(brief(k,t)+`<div class="marg">${btn('accept:'+k,'Choose '+users[k].name,'wide '+(i?'soft':''),'arrow')}</div>`)).join('')}</div><p class="small">Sorted by total repayment. The effective annual cost compounds the 30-day rate implied by your actual payments over 365 days. Offers apply on the simulated issue date only.</p>`:hint(a.status==='Verification'?'Awaiting business verification. Switch to Operations to review the file.':pending.length?'A lender must review your request before an offer appears.':'No offers. Review the reasons below and request a correction or withdraw to reapply.')}
  ${Object.entries(a.requests).map(([k,text])=>panel(`<div class="stack"><h2>${users[k].name} requested information</h2><p>${esc(text)}</p>${form('reply:'+k,field('Reply','text'),'Send reply')}</div>`)).join('')}
  ${Object.entries(a.declines).map(([k,text])=>hint(users[k].name+' declined. '+esc(text),'warn')).join('')}
  ${pending.length&&a.status==='Review'?`<p>Pending review · ${pending.map(k=>users[k].name).join(', ')}</p>`:''}</div>`
}
function overview(){
  const a=state.case,m=state.stats,list=offers(),calc=assess(state.rows)
  const funded=a?.funded,chosen=a?.chosen
  const title=funded?'Remaining balance':a?'Requested amount':'Estimated credit limit'
  const value=ng(funded?m.outstanding:a?a.amount:calc.max)
  const note=funded?(m.outstanding?ng(m.paid)+' paid · '+m.status:'All three instalments paid'):a?'90 days · Three monthly instalments':'Based on six months of sample sales'
  const cta=funded?'View repayments':chosen?'View my loan':list.length?'Compare offers':a?'Track application':state.org?'Apply for finance':'Register business'
  const card=hero(title,value,note,btn('tab:loan',cta,'bright','arrow'))
  let aside
  if(!chosen&&list.length){
    aside=panel(top('Loan offers',tag(list.length+' available'))+`<div class="offer-summary">${list.map(([k,t])=>`<div class="line between">${bankname(k)}<div class="right"><b class="tight">${ng(t.total)}</b><div class="small">Total repayment</div></div></div>`).join('')}</div><div class="short">${list.length>1?hint('Save <b>'+ng(list.at(-1)[1].total-list[0][1].total)+'</b> by choosing '+users[list[0][0]].name+'.'):link('tab:loan','Review terms')}</div>`)
  }else if(funded)aside=panel(top('Next instalment',tag(m.status,m.lateDays?'warn':''))+`<div class="num">${ng(m.due||m.plan.find(r=>r.open)?.open||0)}</div><p>${m.outstanding?m.lateDays?m.lateDays+' days overdue':date(m.plan.find(r=>r.open).day):'Your loan has been settled.'}</p><div class="progress marg"><i style="width:${100*m.paid/(m.paid+m.outstanding)}%"></i></div>${m.outstanding?btn('payment','Simulate payment','soft wide'):link('tab:loan','See payment history')}`)
  else aside=panel(`<div class="stack">${top('Your next step',tag(m.status))}<p>${chosen?'The lender can now disburse your loan.':a?.status==='Verification'?'Operations will review your business.':a?'Your selected lenders can now review this request.':state.org?'Check the sample records, choose your lenders and submit your request.':'Register a sample business, review the statement and select which lenders can see your data.'}</p>${btn(a?'controls':'tab:cash',a?'Switch workspace':'Review cash flow','soft','arrow')}</div>`)
  return `<div class="grid">${card}${aside}${cashPanel()}${timeline(4)}</div>`
}
function credit(){
  const c=assess(state.rows)
  const isSME=state.actor==='sme'
  return `<div class="grid">${cashPanel(true)}
  ${panel(top('Affordable instalment')+`<div class="num">${ng(c.cap)}</div>${pair('Median verified sales',ng(c.inflow*100))}${pair('10% sales shock','−'+ng(c.inflow*10))}${pair('Median operating costs','−'+ng(c.outflow*100))}${pair('Peak debt service','−'+ng(c.debt*100))}${pair('Stressed free cash',ng(c.stress))}<p class="note">Limit the payment to two-thirds of stressed free cash, rounded down to kobo. Up to <b>${ng(c.max)}</b> at 9% flat over 90 days.</p>`)}
  </div>
  ${panel(top('Statement reconciliation',isSME&&!state.case?btn('statement','Edit statement','soft small'):tag('Sample data','grey'))+
  `<p class="note">Amounts in naira. Exclude non-trading credits before assessing repayment capacity.</p>`+
  table(['Month','Gross credits','Transfers','Duplicates','Reversals','Loan proceeds','Expenses','Debt','Trading sales'],state.rows.map((r,i)=>[months[i],...r.map(n=>n.toLocaleString('en-GB')),'<b>'+c.sales[i].toLocaleString('en-GB')+'</b>']))+`<div class="marg">${hint('Rule-based review · '+(Math.min(...c.sales)<c.inflow*.7?'One or more months are below 70% of median receipts. Review sales volatility.':'No month falls below 70% of median sales.')+' Excluded credits total '+ng(state.rows.reduce((n,r,i)=>n+r[0]-c.sales[i],0)*100)+'. Confirm that categories do not overlap. This screen does not estimate default probability.')}</div><p class="small">${isSME&&state.case?'For corrections withdraw an unaccepted application or contact support. ':''}Review all source records before any credit decision. Data here are synthetic and unverified.</p>`,'padtop')}`
}
function repayment(){
  const m=state.stats,a=state.case
  let t=a.offers[a.chosen]
  return `<div class="stack">
  ${panel(top('Repayment schedule',tag(m.status,m.lateDays?'warn':''))+table(['Due','Instalment','Interest','Received','Still owed'],m.plan.map(r=>[date(r.day),ng(r.amount,true),ng(r.interest),ng(r.received),ng(r.open)]))+`<div class="between wrap padtop"><div>Received <b>${ng(m.paid)}</b> of ${ng(t.total)}</div>${m.outstanding&&(state.actor==='sme'||state.actor==='ops')?btn('payment','Simulate payment','','loan'):tag(ng(m.outstanding)+' outstanding',m.lateDays?'warn':'')}</div>`)}
  <div class="duo">
  ${panel(top('Payment history')+((a.receipts||[]).length?table(['Reference','Date','Paid'],a.receipts.map(r=>[esc(r.ref),date(r.day),ng(r.amount)])):'<p class="short">No payments recorded yet.</p>'))}
  ${panel(top('Facility summary')+pair('Lender',users[a.chosen].name)+pair('Net proceeds',ng(t.amount))+pair('Flat interest',ng(t.charge))+pair('Effective annual cost',(100*t.annual).toFixed(2)+'%')+pair('Borrower fees','₦0')+pair('Amount due now',ng(m.due))+pair('Days overdue',m.lateDays))}</div></div>`
}
function help(){
  return `<div class="duo">${panel(`<h2>Request a review</h2><p class="marg">Use this form to appeal a decision, report an error or dispute a payment. Only the operations desk can reply. Use fictional details only.</p>${form('ticket','<label>Describe your concern<textarea name="text" maxlength="240" required></textarea></label>','Send to operations')}`)}${tickets()}</div>`
}
function tickets(){
  return panel(`<h2>Support cases</h2>${state.tickets.map((t,i)=>`<div class="line stack sm">${tag('Case '+(i+1)+' · '+(t.answer?'Answered':'Waiting'),t.answer?'':'warn')}<b class="block">${esc(t.q)}</b>${t.answer?`<p>${esc(t.answer)}</p>`:state.actor==='ops'?form('resolve:'+i,field('Response','answer','','maxlength="240" required'),'Resolve case'):'<p>Awaiting review.</p>'}</div>`).join('')||'<p class="marg">No open or previous cases.</p>'}`)
}
function lender(){
  const a=state.case,k=state.actor,m=state.stats
  if(!a)return panel(`<div class="stack"><h2>No application awaiting review</h2><p>Only verified applications shared with this lender appear here. A file closes if the SME withdraws or selects another lender.</p>${btn('controls','Switch role','soft')}</div>`)
  if(a.funded)return `<div class="stack">${repayment()}${m.status==='Overdue'?panel(`<div class="stack"><h2>Arrears review</h2><p>Check disputed payments before recording a default. This demo requires at least 90 days past due.</p>${m.lateDays>=90?form('default',field('Decision reason','reason','90+ days past due, payments reconciled'),'Record default','red'):''}</div>`):a.defaulted?hint('Default recorded. '+esc(a.cause),'warn'):''}</div>`
  const calc=assess(state.rows)
  let decision=a.chosen?`<div class="stack"><h2>Accepted by the SME</h2>${brief(k,a.offers[k])}${hint('The lender pays Valo '+ng(a.offers[k].fee)+' on top of the principal. The borrower receives the full amount.')}${btn('release','Disburse simulated funds','wide','arrow')}<details><summary>Decline to fund</summary>${form('cancel',field('Reason shared with the applicant','reason'),'Decline to fund','red')}</details></div>`:
  a.declines[k]?hint('Declined · '+esc(a.declines[k]),'warn'):a.requests[k]?hint('Waiting for an answer · '+esc(a.requests[k])):`<div class="stack"><h2>${a.offers[k]?'Revise existing offer':'Make a decision'}</h2>${form('offer',cash('90-day flat charge (%)','rate',a.offers[k]?.bps/100||(k==='cedar'?9:10.5),maxBps/100,1)+field('Decision rationale','reason',a.offers[k]?.reason||'Inventory cycle and affordability reviewed.')+`<div id="quote">${quote(a.offers[k]?.bps||(k==='cedar'?900:1050))}</div>`+tick('I have reviewed the synthetic records and repayment capacity.'),a.offers[k]?'Replace offer':'Issue offer')}
  ${a.offers[k]?'':`<details><summary>Request more information</summary>${form('request',field('What is missing?','reason','Confirm the stock turnover period.'),'Request clarification','soft')}</details>`}
  <details><summary>Decline application</summary>${form('decline',field('Reason shared with the applicant','reason'),'Send decision','red')}</details></div>`
  return `<div class="duo">${panel(`<div class="stack">${top(esc(state.org.name),tag('Verified · demo'))}<p>${esc(state.org.market)} · ${esc(state.org.reg)}</p><div class="num">${ng(a.amount)}</div><p>${esc(a.purpose)}</p>${pair('Product','90-day inventory')}${pair('Monthly sales',ng(calc.inflow*100))}${pair('Stressed monthly surplus',ng(calc.stress))}${pair('Payment limit',ng(calc.cap))}${link('tab:cash','Inspect statement') }${a.notes.map(n=>hint('Merchant reply · '+esc(n.text))).join('')}${hint('Rule-based affordability screen. Confirm cash sales, outstanding debts and inventory ownership manually.')}</div>`)}${panel(decision)}</div>`
}
function quote(rate){
  try{
    const t=terms(state.case.amount,rate),cap=assess(state.rows).cap
    return pair('Total repayment',ng(t.total))+pair('Largest instalment',ng(Math.max(...t.instalments.map(i=>i.amount))))+pair('Lender-paid fee',ng(t.fee))+pair('Screen',t.instalments.every(i=>i.amount<=cap)?'Within limit':'Over limit')
  }catch{return 'Choose a flat charge between 1% and '+maxBps/100+'%.'}
}
function admin(){
  const a=state.case,m=state.stats
  const verify=a?.status==='Verification'
  return `<div class="trio">${[['Applications',a?'1':'0'],['Principal funded',ng(m.principal)],['Platform fee',ng(m.fee)]].map(([k,v])=>panel(`<div class="sub">${k}</div><div class="num">${v}</div>`)).join('')}</div>
  <div class="grid padtop">
  ${panel(`<div class="stack">${top('Business verification',tag(verify?'Review required':m.status,verify?'warn':''))}
  ${state.org?`<div>${pair('Business',esc(state.org.name))}${pair('Market',esc(state.org.market))}${pair('Fictional reference',esc(state.org.reg))}${a?pair('Request',ng(a.amount))+pair('Shared with',state.selected.map(k=>users[k].name).join(', ')):''}</div>`:'<p>Waiting for business registration.</p>'}
  ${verify?form('verify',hint('This is a simulated identity check. The sample registry contains DEMO-2048 for Karu Home Supplies. Review any custom fictional record manually.')+tick('I checked the synthetic identity, authority to borrow and consent.'),'Verify business')+`<details><summary>Return for correction</summary>${form('return',field('Reason','reason'),'Return request','soft')}</details>`:''}
  ${a?.funded&&m.outstanding?`<div class="splitline"></div><h2>Test missed payments</h2><p>Move the simulated date forward. The lender may mark a default once a payment is 90 days overdue.</p><div class="flex wrap">${[1,30,91].map(n=>btn('advance:'+n,'+ '+n+' days','soft small')).join('')}</div>${a.defaulted&&!a.written?btn('writeoff','Write off principal','red'):''}`:''}
  </div>`)}
  ${tickets()}</div>
  ${a?.funded?`<div class="padtop">${repayment()}</div>`:''}
  ${panel(top('Access directory',tag('Demo roles','grey'))+table(['Account','Demo name','Scope','Access'],Object.entries(users).map(([id,u])=>[u.label,u.name,{sme:'Own application',cedar:'Shared file only',grove:'Shared file only',fund:'Aggregate only',ops:'Verification and ledger'}[id],id==='ops'?'Active':btn('access:'+id,state.paused.includes(id)?'Restore':'Pause','light small')]))+`<p class="note">Approvals belong to the lending partner. Pause an account to restrict access until restored. Resetting the scenario also restores all accounts.</p>`,'padtop')}`
}
function ledger(){
  let total=state.journal.reduce((s,r)=>s+r.amount,0),m=state.stats
  let open=state.journal.reduce((s,r)=>s+(r.dr==='Principal'?r.amount:r.cr==='Principal'?-r.amount:0),0)
  return `<div class="stack">${panel(top('Lender journal',tag(ng(total)+' on each side'))+table(['No.','Date','Event','Debit','Credit','Amount'],state.journal.map(r=>[r.no,date(r.day),r.kind,r.dr,r.cr,ng(r.amount,true)]))+`<p class="note">Each line posts equal debits and credits. Principal received is excluded from income. Interest is recognised on collection in this illustration.</p>`)}
  ${panel(top('Reconciliation',tag(open===m.deployed-m.loss+m.recovered?'Balanced':'Investigate'))+pair('Cash receipts',ng(m.paid))+pair('Interest received',ng(m.earned))+pair('Principal due before write-off',ng(m.deployed))+pair('Principal on books',ng(open))+pair('Net write-off',ng(m.loss-m.recovered)))}${timeline(100)}</div>`
}
function capital(){
  const m=state.stats,pct=(100*m.deployed/m.commitment).toFixed(1)
  return `<div class="grid">
  ${hero('Available to deploy',ng(m.available),ng(m.commitment)+' total commitment',`<div class="mini">${pct}% deployed · NGN only</div>`,'Treasury simulation')}
  ${panel(top('Portfolio position',tag(m.status,m.lateDays?'warn':''))+`<div class="short">${pair('Reserved',ng(m.reserved))}${pair(m.loss?'Outstanding claim, written off':'Outstanding principal',ng(m.deployed))}${pair('Principal returned',ng(m.paid-m.earned))}${pair('Receipts',ng(m.paid))}${pair('Days past due',m.lateDays)}<div class="progress short"><i style="width:${pct}%"></i></div></div>`)}
  ${panel(top('Gross return analysis')+`<div class="short">${pair('Contracted interest',ng(m.projected))}${pair('Interest collected',ng(m.earned))}${pair('Origination fee',ng(m.fee))}${pair('Principal at default risk',ng(m.atRisk))}${pair('Written off less recoveries',ng(m.loss-m.recovered))}${pair('Realised margin before funding costs',ng(m.earned-m.fee-m.loss+m.recovered))}</div><p class="note">Available capital tracks a fixed principal envelope. Interest and expenses sit outside it. Unrecovered write-offs reduce redeployable capital.</p>`)}
  ${panel(`<div class="stack"><h2>Mandate &amp; exposure</h2><div>${pair('Product','Inventory finance') }${pair('Territory','Abuja, Nigeria') }${pair('Currency exposure','100% NGN') }${pair('USD borrowing','$0') }${pair('Liquidity','Repayment dependent')}</div>${hint('Aggregate view of a fictional lender’s treasury. No investment solicitation or investor withdrawals. No external capital is connected.')}</div>`)}
  </div>`
}
function evidence(){
  if(!lab)return panel(`<div class="stack"><h2>Local Ethereum experiment</h2><p>Open the repeatable evidence from the separate local test run.</p>${btn('evidence','Load evidence')}</div>`)
  return `<div class="grid">${hero('Local EVM checks',lab.summary.passed+' / '+lab.summary.tests+' passed','Chain '+lab.chainId+' · No live assets',btn('evidence','Refresh evidence','bright','refresh'),'Ethereum lab')}
  ${panel(`<div class="stack"><h2>What was tested?</h2><p>One disbursement and three synthetic repayments were committed on a local Ethereum network. These are saved test results, separate from your current loan.</p><div><div class="small">Local contract</div><code class="hash">${lab.contract}</code></div></div>`)}</div>
  ${panel(top('Reference loan receipts',tag('Recorded run','grey'))+`<p class="marg">Open a receipt to view the event commitment and transaction ID. The contract checks the record. It cannot verify whether a bank transferred funds.</p>`+lab.receipts.map((r,i)=>`<details><summary>${r.date} · ${i?'Instalment '+i:'Principal issued'} · ${ng(r.principalKobo+r.interestKobo)}</summary>${pair('Principal',ng(r.principalKobo))}${pair('Interest',ng(r.interestKobo))}${pair('Separate fee',ng(r.feeKobo))}<div class="small">Commitment</div><code class="hash">${r.commitment}</code><div class="small">Transaction ID</div><code class="hash">${r.tx}</code></details>`).join('')+`<p class="note">Run the interactive lab in the source bundle to regenerate local evidence.</p>`,'padtop')}`
}
function authForm(enrol=false,selected='sme'){
  return form(enrol?'register':'login',field('Account ID','account',enrol?'':selected,'autocomplete="username" required')+field('Password','pass','','type="password" required autocomplete="'+(enrol?'new-password':'current-password')+'"')+(enrol?field('Demo invitation code','invite'):'')+`<p class="small">Demo credentials are in the project README. Use synthetic data only.</p>`,enrol?'Create account':'Sign in')
}
function render(){
  const r=state.actor
  const error='<div class="error" role="alert" hidden></div>'
  if(!r) {
    root.innerHTML=`<main class="loginwrap" id="workspace"><div class="login"><section class="hero">${logo}${contour()}<div><h1>Finance for your next stock order.</h1><p>Compare offers, review your costs and track every repayment.</p></div>${tag('Local sandbox · No real funds')}</section><div class="loginbox stack"><h1>Sign in</h1>${error}${authForm(false,state.enrol?'':'sme')}${state.enrol?btn('register','Register an SME account','light wide'):''}</div></div></main>`
    return
  }
  if(state.denied) {
    root.innerHTML='<main class="shell" id="workspace">'+error+panel('<div class="stack">'+logo+'<h1>Workspace paused</h1><p>Operations has suspended access. Sign in as Operations to restore it.</p>'+btn('switch','Switch account')+'</div>')+'</main>'
    return
  }
  const sme=r==='sme',ops=r==='ops',fund=r==='fund',bank=banks.includes(r)
  const tabs=sme?{home:'Overview',cash:'Cash flow',loan:'My loan',help:'Support'}:ops?{home:'Operations',ledger:'Ledger',cash:'Cash flow',lab:'Ethereum'}:fund?{home:'Portfolio',lab:'Ethereum'}:{home:'Applications',...(state.case?{cash:'Cash flow'}:{}),lab:'Ethereum'}
  if(!Object.hasOwn(tabs,page)&&page!=='lab')page='home'
  const title={cash:'Cash flow',loan:state.case?.funded?'My loan':state.case?.chosen?'Accepted offer':offers().length?'Compare offers':'Inventory finance',ledger:'Ledger & audit',lab:'Ethereum lab',help:'Support',home:sme?'Welcome, Ada':fund?'Capital overview':ops?'Operations desk':users[r].name}[page]
  const subtitle=sme&&state.org?esc(state.org.name)+' · '+esc(state.org.market):sme?'Set up a sample business to get started.':bank?'Lending partner · '+users[r].label:fund?'Naira Treasury · Aggregate exposure':'Verification, servicing and reconciliation'
  const main=page==='home'?(sme?overview:bank?lender:ops?admin:capital):{loan:finance,cash:credit,ledger,help,lab:evidence}[page]
  const initials=users[r].name.split(' ').map(s=>s[0]).join('').toUpperCase()
  root.innerHTML=`<header class="top"><div class="shell toprow"><button data-act="tab:home" aria-label="Valo home">${logo}</button><nav class="nav" aria-label="Workspace">${Object.entries(tabs).map(([k,v])=>`<button data-act="tab:${k}" ${k===page?'class="on" aria-current="page"':''}>${v}</button>`).join('')}</nav><div class="flex push">${btn('controls','Demo controls','light small','menu')}<button aria-label="Switch account" class="acct" data-act="switch"><span class="circle">${initials}</span><span class="more">${ico('down',14)}</span></button></div></div></header>
  <main class="shell" id="workspace">${error}${intro(title,subtitle)}${main()}</main>
  <footer class="shell between"><div class="flex">${ico('shield',16)}${offline?'Offline demo · Simulated roles':'Local sandbox · '+users[r].label} · No real funds${storage?'':' · Session only'}</div><div class="flex">${btn('refresh','Refresh','small light','refresh')}${link('tab:lab','Ethereum lab')}</div></footer>`
}
function switchAccounts(){
  const r=state.actor
  popup('Switch workspace',`<div class="stack"><p class="sub">${offline?'Explore one case as five fictional accounts. All roles share this browser’s local state.':'Sign in as a different user with their demo password.'}</p>${Object.entries(users).map(([u,x])=>`<button class="between line wide" data-act="switch:${u}"><div class="flex"><div class="circle">${ico(u==='sme'?'store':u==='fund'?'chart':u==='ops'?'shield':u)}</div><div>${x.name}<div class="sub">${x.label}</div></div></div>${r===u?tag('Active'):ico('arrow')}</button>`).join('')}${offline?'':btn('logout','Sign out','light wide')}</div>`)
}
function controls(){
  const reset=offline||state.actor==='ops'
  popup('Demo controls',`<div class="stack"><p>Synthetic inventory finance · ${date(state.day)}. No banks, payment systems or wallets are connected.</p>${btn('switch','Switch workspace','wide','arrow')}
  <details open><summary>How to run a loan</summary><ol class="guide"><li>Start with a new case. As the SME, register a business and apply from My loan.</li><li>Operations verifies the application. Switch to each lender to issue a separate offer.</li><li>The SME accepts one offer. That lender disburses the loan.</li><li>Operations advances the date. The SME records repayments. Check the ledger and treasury.</li></ol></details>
  ${reset?`<h3>Load a scenario</h3><div class="duo">${[['new','New case'],['offers','Two offers'],['active','One payment'],['late','91 days late']].map(([k,v])=>btn('reset:'+k,v,'soft')).join('')}</div>`:'<p class="small">Only Operations can reset the scenario.</p>'}
  ${link('tab:lab','Open Ethereum evidence')}</div>`)
}
function statement(){
  const csv=state.rows.map((r,i)=>[months[i],...r].join(',')).join('\n')
  popup('Edit sample statement',`<div class="stack"><p class="sub">Whole naira, July to December 2026. Keep the month labels and seven amounts on each line. Use fictional data only.</p><div class="info">Month, gross credits, internal transfers, duplicate settlements, reversed credits, loan proceeds, expenses, debt service.</div>${form('statement',`<label>Monthly records<textarea name="data" rows="9" spellcheck="false" required>${esc(csv)}</textarea></label><label>Load a synthetic CSV without headers<input type="file" accept=".csv,text/csv" id="csv"></label>${btn('sample','Restore sample in editor','light small')}`,'Save statement')}</div>`)
}
async function click(value) {
  const [action,k]=value.split(':')
  const a=state.case,m=state.stats
  switch(action){
    case 'tab': if(k==='lab')lab=await call('lab');return savePage(k)
    case 'evidence':lab=await call('lab');return savePage('lab')
    case 'close':return dialog.close()
    case 'controls':return controls()
    case 'register':return popup('Create an SME account',authForm(true))
    case 'logout':state=await call('logout',{});return savePage()
    case 'refresh':state=await call('state');savePage(page);return toast('Updated')
    case 'switch':
      if(!k)return switchAccounts()
      if(!offline)return popup('Sign in · '+users[k].label,authForm(false,k))
      state=await call('login',{account:k});return savePage()
    case 'profile':return popup('Register a business',form('profile',`<p>Use a fictional name and registry reference.</p>`+field('Business name','name',state.org?.name||'Karu Home Supplies','maxlength="55" required')+field('Market','market',state.org?.market||'Gudu Market, Abuja','maxlength="45" required')+field('Fictional registry code','reg',state.org?.reg||'DEMO-2048'),'Save business'))
    case 'statement':return statement()
    case 'sample':dialog.querySelector('textarea').value=sample.map((r,i)=>[months[i],...r].join(',')).join('\n');return
    case 'access':return popup('Update access',form('access:'+k,hint('This will '+(state.paused.includes(k)?'restore':'pause')+' access for '+users[k].name+'. It does not cancel an existing contract.'),'Confirm'))
    case 'withdraw':return popup('Withdraw this request?',form('withdraw',hint('Existing offers will be cancelled and lender access to the file will end. Your profile, statement and audit history remain available.'),'Withdraw application','red'))
    case 'cancel':return popup('Cancel this acceptance?',form('cancel',hint('No funds have been released. Your application reopens to the lenders you selected and any other offer becomes available again.'),'Cancel acceptance','red'))
    case 'accept':return popup('Review before accepting',form('accept:'+k,brief(k,a.offers[k],true)+tick('I accept these simulated terms and understand the other offers will close.'),'Accept offer'))
    case 'reset':return popup('Replace this demo case?',form('reset:'+k,hint('This replaces all applications, offers, payments and support history in the current demo. No real data should be stored here.','warn'),'Load scenario','red'))
    case 'payment':{
      const now=m.due||m.plan.find(r=>r.open).open
      return popup('Simulate payment',form('payment',hint('Money applies to the earliest unpaid instalment, interest first. No money is moved.')+cash('Amount in naira','amount',(now/100).toFixed(2),m.outstanding/100)+field('Unique receipt reference','ref','REC-'+String((a.receipts?.length||0)+1).padStart(3,'0'))+pair('Outstanding',ng(m.outstanding))+pair('Simulation date',date(state.day)),'Record payment'))
    }
    case 'release':return popup('Disburse inventory loan?',form('release',hint('Record a simulated payment of '+ng(a.amount)+' to the borrower and the separate lender-paid fee of '+ng(a.offers[a.chosen].fee)+'.'),'Confirm disbursement'))
    case 'writeoff':return popup('Write off the book balance?',form('writeoff',hint('Record a credit loss of '+ng(m.deployed)+'. The legal claim remains outstanding in this simulation.','warn'),'Record write-off','red'))
    case 'advance':return act({action,days:Number(k)},page,'Scenario date advanced')
  }
}
async function submit(el) {
  const [action,k]=el.dataset.type.split(':'),data=Object.fromEntries(new FormData(el))
  if(action==='login'||action==='register'){state=await call(action,data);return savePage()}
  let d={action},p=page
  switch(action){
    case 'reset':d.stage=k;d.confirm=true;p='home';break
    case 'apply':d.amount=kobo(data.amount);d.purpose=data.purpose;d.selected=banks.filter(b=>data[b]);d.consent=!!data.consent;break
    case 'access':d.user=k;d.pause=!state.paused.includes(k);break
    case 'verify':d.verified=!!data.confirm;break
    case 'statement':
      d.rows=data.data.trim().split(/\r?\n/).map((s,i)=>{
        let [mo,...r]=s.trim().split(',')
        if(mo!==months[i]||r.some(x=>!/^\d+$/.test(x.trim())))throw Error('Each row needs an English three-letter month and whole numbers.')
        return r.map(Number)
      });break
    case 'accept':d.bank=k;d.revision=state.case.offers[k].revision;d.confirm=!!data.confirm;break
    case 'payment':d.amount=kobo(data.amount);d.ref=data.ref;break
    case 'offer':d.bps=kobo(data.rate);d.reason=data.reason;break
    case 'resolve':d.id=Number(k);d.answer=data.answer;break
    case 'reply':d.bank=k;d.text=data.text;break
    default:Object.assign(d,data)
  }
  await act(d,p)
}
async function guard(f){
  if(busy)return
  busy=true
  try{await f()}catch(e){fail(e)}finally{busy=false}
}
document.addEventListener('click',ev=>{let b=ev.target.closest('[data-act]');if(b)guard(()=>click(b.dataset.act))})
document.addEventListener('submit',ev=>{ev.preventDefault();guard(()=>submit(ev.target))})
document.addEventListener('input',ev=>{if(ev.target.name==='rate')document.querySelector('#quote').innerHTML=quote(kobo(ev.target.value))})
document.addEventListener('change',async ev=>{
 if(ev.target.id==='csv'&&ev.target.files[0]){
   let f=ev.target.files[0]
   if(f.size>4096)return fail(Error('Sample file limit is 4 KB.'))
   dialog.querySelector('textarea').value=await f.text()
 }
})
async function start(){
  if(offline){
    try{
      const old=JSON.parse(localStorage.getItem(profileKey))
      if(old){role=old.role;full=old.full;page=old.page}
    }catch{storage=false}
    full??=seed()
    if(page==='lab')lab=globalThis.VALO_BUNDLE
  }
  state=await call('state')
  render()
}
start().catch(e=>{root.innerHTML=`<main class="shell" id="workspace">${hint(esc(e.message),'warn')}<p class="padtop">Connect to the local server and refresh, or reopen the offline file in a browser.</p></main>`})
