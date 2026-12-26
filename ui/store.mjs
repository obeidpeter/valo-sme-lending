// Saved examples for the browser demo. Never used by the authenticated local edition.
// By default everything stays in this tab. Saving on the device is opt-in.
// Only a decision writes case data. Moving between pages never does.
export const KEY='valo-demo-3'
export const OLD=['valo-sandbox-2027-4'] // Saved by the earlier edition. Removed only when the visitor clears the demo.
export const conflictText='This example changed in another tab. Reload to see the latest decision.'
export const blockedText='This browser blocked saving. The demo runs in this tab only. Closing the tab loses your progress.'
const stop=(message,code)=>Object.assign(Error(message),{code})
export function createStore({session,local,tell=()=>{}}={}) {
  let doc={format:3,slots:{}},keep=false,stale=false,blocked=false
  const get=area=>{
    const raw=area.getItem(KEY)
    if(!raw)return null
    const x=JSON.parse(raw)
    return x&&x.format===3&&x.slots?x:null
  }
  const load=area=>{try{return get(area)}catch{return null}}
  // Returns false and warns when the browser refuses. The copy in memory stays usable.
  const save=(area,x)=>{
    try{area.setItem(KEY,JSON.stringify(x));return true}
    catch{blocked=true;tell('blocked');return false}
  }
  const persist=()=>keep?save(local,{...doc,keep:true}):save(session,doc)
  try{const probe='valo-probe';session.setItem(probe,'1');session.removeItem(probe)}catch{blocked=true}
  const saved=load(local??{getItem(){return null}})
  if(saved){doc=saved;keep=true}else{const mine=load(session??{getItem(){return null}});if(mine)doc=mine}
  const slot=id=>{const s=doc.slots[id];if(!s)throw stop('This example is no longer saved.','gone');return s}
  // Compare with the device copy before any write, so an older tab can never replace a newer decision.
  function compare(id){
    if(!keep||blocked)return
    const disk=load(local),theirs=disk?.slots[id]?.rev
    if(theirs!==doc.slots[id].rev){stale=true;tell('conflict');throw stop(conflictText,'conflict')}
    doc={...disk,slots:{...disk.slots,[id]:doc.slots[id]}} // Keep other examples saved by other tabs.
  }
  return {
    get status(){return blocked?'blocked':keep?'saved':'tab'},
    get stale(){return stale},
    get remembered(){return keep},
    list:()=>Object.entries(doc.slots).map(([id,s])=>({id,profile:s.profile,saved:s.saved,rev:s.rev,full:s.full})),
    has:id=>Object.hasOwn(doc.slots,id),
    read:id=>slot(id).full,
    profile:id=>slot(id).profile,
    // token stops a double press from creating a second profile.
    create(id,{profile=null,full,at=null,replace=false}){
      if(doc.slots[id]&&!replace)return id
      const rev=(doc.slots[id]?.rev||0)+1
      if(keep&&!blocked){
        const disk=load(local)
        if(disk&&replace&&disk.slots[id]&&disk.slots[id].rev!==doc.slots[id]?.rev){stale=true;tell('conflict');throw stop(conflictText,'conflict')}
        if(disk)doc={...disk,slots:{...disk.slots}}
      }
      doc.slots[id]={rev,profile,full,saved:at};persist();return id
    },
    commit(id,full,at=null){
      if(stale)throw stop(conflictText,'conflict')
      const mine=slot(id);compare(id)
      doc.slots[id]={...mine,rev:mine.rev+1,full,saved:at};persist()
      return full
    },
    // Called when another tab writes. Marks this tab read-only when its open example changed.
    changed(id){
      if(!keep||!doc.slots[id])return false
      const theirs=load(local)?.slots[id]?.rev
      if(theirs!==doc.slots[id].rev){stale=true;tell('conflict')}
      return stale
    },
    reload(){
      stale=false
      const disk=load(local)
      if(disk){doc=disk;keep=true}else if(keep){doc={format:3,slots:{}};keep=false}
      return doc
    },
    remember(on){
      if(on===keep)return !blocked
      if(on){
        const disk=load(local),next={...doc,slots:{...(disk?.slots||{}),...doc.slots},keep:true}
        if(!save(local,next))return false
        doc=next;keep=true
        try{session.removeItem(KEY)}catch{}
      }else{
        keep=false
        try{local.removeItem(KEY)}catch{}
        save(session,doc)
      }
      return true
    },
    // Ends the visit. Tab-only examples go. Remembered examples stay for a later visit.
    leave(){
      if(!keep){doc={format:3,slots:{}};try{session.removeItem(KEY)}catch{}}
    },
    // Returns what could not be removed, so the page never claims more than it did.
    clear(){
      const left=[]
      for(const [area,label] of [[session,'this tab'],[local,'this browser']])for(const k of [KEY,...OLD]){
        try{area.removeItem(k);if(area.getItem(k)!==null)left.push(label)}catch{left.push(label)}
      }
      doc={format:3,slots:{}};keep=false;stale=false
      return [...new Set(left)]
    }
  }
}
