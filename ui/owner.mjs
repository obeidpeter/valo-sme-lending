// Business owner screens: order, statement, application, quotes, payments and support.
import {users,economics,choices,banks} from '../engine.mjs'
import {app,nextCard} from './app.mjs'
import {esc,ng,pct,date,card,table,facts,link,goto,notice,pairs,pair,tag,act} from './kit.mjs'
const short=k=>users[k].name.split(' ')[0]
// Profit is shown for one lender at a time. A lower total never becomes advice to borrow.
function payoff(k){
  const a=app.state.case,o=a.order,t=a.offers[k]
  if(!o)return card(`<h2>Will this order pay off?</h2><p>Add the sales you expect to compare them with the cost.</p>${link('#/app/loan','Add your estimate')}`,'mint')
  const e=economics({amount:a.amount,bps:t.bps,...o})
  return card(`<h2>Will this order pay off?</h2>${facts(['Sales you expect',ng(o.sales)],['Other costs',ng(o.costs)],['After '+short(k)+'’s charge',ng(Math.abs(e.profit))+(e.profit<0?' loss':e.profit?' profit':' · breaks even'),e.profit<0?'bad':''])}${link('#/app/loan','Change the assumptions')}`,'mint')
}
export function compareTable(live){
  const [x,y]=live,cols=live.map(([k])=>short(k)),t=live.map(o=>o[1])
  const rows=[...x[1].instalments.map((i,n)=>[date(i.day),...t.map(o=>ng(o.instalments[n].amount,true))]),['Annual cost',...t.map(o=>pct(o.annual))]]
  return table('Payments for each quote',['Date',...cols],rows,{foot:['Total to repay',...t.map(o=>ng(o.total))]})
}
function order(){
  const s=app.state,a=s.case,n=app.next
  if(!a)return {title:n.title,sub:s.org?esc(s.org.name)+' · '+esc(s.org.market):'Everything on this page is invented.',body:`<div class="stack">${nextCard({label:['New order','Not shared yet']})}</div>`}
  const c=choices(s),low=c.lowest||c.live[0]?.[0]
  let lead,detail=''
  if(c.state==='two'){
    const [k,t]=c.live[0],other=c.live[1][0],e=a.order&&economics({amount:a.amount,bps:t.bps,...a.order})
    lead=nextCard({label:[users[k].name,'Lower total'],big:ng(t.total)+' to repay',text:`${ng(c.saving)} less than ${short(other)}. ${e?.profit<0?'This order still loses '+ng(-e.profit)+' on your figures.':'Check the order’s profit before accepting.'}`})
  }else lead=nextCard({label:['Case 024',ng(a.amount)+' order']})
  if(c.live.length&&!a.chosen)detail=`<div class="two">${card(`<h2>Three payments over 90 days</h2>${compareTable(c.live)}${link('#/app/loan','How the '+c.live.map(o=>o[1].bps/100+'%').join(' and ')+' flat charge'+(c.live.length>1?'s work':' works'))}`)}${payoff(low)}</div>`
  return {title:n.title,sub:c.state==='two'?`Two illustrative offers for ${ng(a.amount)} of stock. Both give you the full amount on day one.`:`${ng(a.amount)} for 90 days · ${esc(a.purpose)}`,body:`<div class="stack">${lead}${detail}</div>`}
}
app.use({
  pages:{sme:{order}},
  help:{'sme.order':'<p>This page shows where your order stands and the one thing to do next. When quotes arrive it compares the payments and shows whether the stock would still make a profit.</p>'}
})
