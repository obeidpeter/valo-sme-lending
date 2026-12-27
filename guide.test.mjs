import {test} from 'node:test'
import assert from 'node:assert/strict'
import {seed,change,project,stages,users} from './engine.mjs'
import {next} from './ui/guide.mjs'
const edit=(s,actor,action,args={})=>change(s,actor,{action,...args})
const see=(s,r)=>next(project(s,r))
test('V05 every role has exactly one next action or one waiting reason in every sample state',()=>{
 const extra={
  verification:edit(seed('draft'),'sme','apply',{purpose:'Restock',amount:2e8,selected:['cedar','grove'],consent:true}),
  declined:edit(edit(seed('offers'),'cedar','decline',{reason:'Too thin'}),'grove','decline',{reason:'Too thin'}),
  paused:edit(seed('offers'),'ops','access',{user:'cedar',pause:true}),
  question:edit(seed('review'),'cedar','request',{reason:'Which supplier?'}),
  defaulted:edit(seed('late'),'cedar','default',{reason:'Late'})
 }
 extra.written=edit(extra.defaulted,'ops','writeoff')
 for(const [label,s] of [...stages.map(x=>[x,seed(x)]),...Object.entries(extra)])for(const r of Object.keys(users)){
  const n=see(s,r),at=label+' '+r
  assert.ok(n.who&&n.title&&n.text&&n.state,at)
  assert.equal(n.wait,!n.go,at);assert.equal(!!n.label,!!n.go,at)
  assert.doesNotMatch(n.text+n.title,/undefined|NaN|null/,at)
  if(r==='fund')assert.doesNotMatch(JSON.stringify(n),/Wuse|Ada|Cedar|Grove/,at)
 }
})
test('V05 named states route each role to the right place',()=>{
 const cases=[['draft','sme','apply'],['offers','sme','loan'],['review','cedar','evidence'],['accepted','cedar','releases'],['accepted','sme',null],
  ['late','sme','payments'],['late','fund','exposure'],['late','cedar','collections'],['dispute','ops','complaints'],['settled','sme','payments'],['active','ops',null]]
 for(const [stage,r,go] of cases)assert.equal(see(seed(stage),r).go,go,stage+' '+r)
 assert.equal(see(seed('late'),'sme').title,'Two missed payments')
 assert.equal(see(seed('late'),'fund').title,'One loan is 91 days overdue')
 let s=seed('offers')
 s=edit(s,'sme','estimate',{sales:25e7,costs:8e6,saleDay:20})
 assert.equal(see(s,'cedar').state,'changed')
 const zero=edit(seed('draft'),'sme','statement',{rows:Array.from({length:6},()=>[0,0,0,0,0,10,0])})
 assert.equal(see(zero,'sme').state,'blocked')
})

test('V05 the guide names the right work after a pause, a reply and a full recovery',()=>{
 let s=seed('review')
 for(const user of ['cedar','grove'])s=edit(s,'ops','access',{user,pause:true})
 assert.equal(see(s,'sme').who,'Operations');assert.match(see(s,'sme').text,/Cedar Finance and Grove Credit cannot act/)
 s=edit(seed('late'),'sme','ticket',{kind:'other',text:'When is this due?'})
 s=edit(edit(s,'ops','acknowledge',{id:0}),'ops','respond',{id:0,answer:'It was due in March'})
 assert.match(see(s,'ops').title,/Close the ticket/)
 s=edit(s,'sme','ticket',{kind:'payment',text:'Missing payment',ref:'REF-9',amount:1000})
 assert.equal(see(s,'ops').title,'A payment needs matching')
 s=edit(edit(seed('late'),'cedar','default',{reason:'No reply'}),'ops','writeoff')
 assert.equal(see(s,'fund').state,'written')
 s=edit(s,'ops','payment',{ref:'REC-ALL',amount:project(s,'ops').stats.outstanding})
 assert.equal(see(s,'fund').state,'settled');assert.equal(project(s,'fund').stats.claim,0)
})

test('V05 a paused lender is never named as the one who acts next',()=>{
 const pause=(s,user)=>edit(s,'ops','access',{user,pause:true})
 let s=pause(seed('accepted'),'cedar')
 assert.deepEqual([see(s,'sme').who,see(s,'sme').state],['Operations','paused-release']);assert.deepEqual([see(s,'ops').who,see(s,'ops').go],['You','access'])
 s=pause(seed('late'),'cedar');assert.equal(see(s,'ops').state,'paused')
 s=pause(seed('review'),'cedar');assert.equal(see(s,'ops').state,'offers')
 s=pause(s,'grove');assert.match(see(s,'ops').text,/Cedar Finance and Grove Credit cannot act/)
 s=edit(edit(seed('review'),'cedar','decline',{reason:'Too thin'}),'grove','decline',{reason:'Too thin'})
 assert.equal(see(s,'ops').who,'The owner');assert.equal(see(pause(s,'cedar'),'ops').state,'declined')
})
