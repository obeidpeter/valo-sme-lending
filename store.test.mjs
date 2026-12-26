import {test} from 'node:test'
import assert from 'node:assert/strict'
import {seed,change} from './engine.mjs'
import {createStore,KEY,OLD} from './ui/store.mjs'
const area=()=>{const m=new Map();return {m,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>void m.set(k,String(v)),removeItem:k=>void m.delete(k)}}
const denied=()=>{const no=()=>{throw Error('denied')};return {getItem:no,setItem:no,removeItem:no}}
const take=s=>change(s,'sme',{action:'accept',bank:'cedar',revision:4,confirm:true})
test('V14 an older tab can never undo an acceptance, five times',()=>{
 for(let i=0;i<5;i++){
  const local=area(),told=[]
  const a=createStore({session:area(),local});a.remember(true);a.create('tour',{full:seed('offers')})
  const b=createStore({session:area(),local,tell:x=>told.push(x)})
  assert.equal(b.read('tour').case.chosen,undefined)
  a.commit('tour',take(a.read('tour')))
  const before=local.getItem(KEY)
  assert.throws(()=>b.commit('tour',change(b.read('tour'),'sme',{action:'accept',bank:'grove',revision:5,confirm:true})),/another tab/)
  assert.equal(b.stale,true);assert.deepEqual(told,['conflict'])
  assert.throws(()=>b.commit('tour',b.read('tour')),/another tab/)
  assert.equal(local.getItem(KEY),before)
  b.reload();assert.equal(b.read('tour').case.chosen,'cedar')
  b.commit('tour',change(b.read('tour'),'cedar',{action:'release'}))
  assert.equal(JSON.parse(local.getItem(KEY)).slots.tour.full.case.funded,true)
 }
})
test('V14 a storage event makes the other tab read-only before it acts',()=>{
 const local=area(),a=createStore({session:area(),local});a.remember(true);a.create('tour',{full:seed('offers')})
 const b=createStore({session:area(),local})
 assert.equal(b.changed('tour'),false)
 a.commit('tour',take(a.read('tour')))
 assert.equal(b.changed('tour'),true);assert.throws(()=>b.commit('tour',{}),/another tab/)
 const c=createStore({session:area(),local});a.clear()
 assert.equal(c.changed('tour'),true)
})
test('V14 examples stay in the tab unless the visitor opts in',()=>{
 const local=area(),session=area(),s=createStore({session,local})
 s.create('tour',{full:seed()});assert.equal(s.status,'tab');assert.equal(local.m.size,0)
 assert.equal(createStore({session,local}).read('tour').version,seed().version)
 s.remember(true);assert.equal(s.status,'saved');assert.equal(local.m.size,1);assert.equal(session.m.size,0)
 s.leave();assert.equal(createStore({session:area(),local}).has('tour'),true)
 s.remember(false);assert.equal(local.m.size,0);assert.equal(session.m.size,1)
 s.leave();assert.equal(session.m.size,0);assert.equal(s.has('tour'),false)
})
test('V14 blocked storage warns, keeps working in memory and never claims to save',()=>{
 const told=[],s=createStore({session:denied(),local:denied(),tell:x=>told.push(x)})
 assert.equal(s.status,'blocked')
 s.create('tour',{full:seed()});assert.ok(told.includes('blocked'))
 s.commit('tour',take(s.read('tour')));assert.equal(s.read('tour').case.chosen,'cedar')
 assert.equal(s.remember(true),false);assert.equal(s.remembered,false)
 assert.deepEqual(s.clear(),['this tab','this browser'])
 const full=area();full.setItem=()=>{throw Error('quota')}
 const q=createStore({session:area(),local:full});q.create('tour',{full:seed()})
 assert.equal(q.remember(true),false);assert.equal(q.status,'blocked')
})
test('V04 one press creates one profile and saved examples stay separate',()=>{
 const s=createStore({session:area(),local:area()})
 s.create('tour',{full:seed('offers')});s.create('p-1',{full:seed('draft'),profile:{name:'Ada'}})
 s.create('p-1',{full:seed('late'),profile:{name:'Other'}})
 assert.equal(s.list().length,2);assert.equal(s.profile('p-1').name,'Ada');assert.equal(s.read('p-1').case,null)
 s.commit('tour',take(s.read('tour')));assert.equal(s.read('p-1').case,null)
})
test('V14 two tabs can save different examples without losing either',()=>{
 const local=area(),a=createStore({session:area(),local});a.remember(true);a.create('tour',{full:seed()})
 const b=createStore({session:area(),local});b.create('p-2',{full:seed('draft'),profile:{name:'Ada'}})
 a.commit('tour',take(a.read('tour')));b.commit('p-2',b.read('p-2'))
 const c=createStore({session:area(),local})
 assert.equal(c.read('tour').case.chosen,'cedar');assert.equal(c.has('p-2'),true)
})
test('V14 clearing removes the earlier edition too, and damaged data is ignored',()=>{
 const local=area();local.setItem(OLD[0],'{}');local.setItem(KEY,'{broken')
 const s=createStore({session:area(),local});assert.equal(s.remembered,false)
 assert.deepEqual(s.clear(),[]);assert.equal(local.m.size,0)
})
