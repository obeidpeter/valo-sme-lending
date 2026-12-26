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
