// Saved examples for the browser demo. Never used by the authenticated local edition.
// By default everything stays in this tab. Saving on the device is opt-in.
// Only a decision writes case data. Moving between pages never does.
export const KEY='valo-demo-3'
export const OLD=['valo-sandbox-2027-4'] // Saved by the earlier edition. Removed only when the visitor clears the demo.
export const conflictText='This example changed in another tab. Reload to see the latest decision.'
export const blockedText='This browser blocked saving. The demo runs in this tab only. Closing the tab loses your progress.'
export const CLEARED='cleared' // Written for a moment, so other open tabs can tell a clear from an opt-out.
const stop=(message,code)=>Object.assign(Error(message),{code})
const blank=()=>({format:3,slots:{}})
const usable=s=>s&&s.rev&&Array.isArray(s.full?.paused)&&Array.isArray(s.full.tickets)
// Each write gets a new revision. Two tabs that saved different decisions never share one.
const newRev=old=>1+(parseInt(old)||0)+'-'+Math.random().toString(36).slice(2,10)
export function createStore({session,local,tell=()=>{}}={}) {
  let doc=blank(),keep=false,stale=false,blocked=false
  // Damaged or older data counts as nothing saved.
  const load=area=>{
    try{
      const x=JSON.parse(area.getItem(KEY))
      return x&&x.format===3&&x.slots?{format:3,slots:Object.fromEntries(Object.entries(x.slots).filter(([,s])=>usable(s)))}:null
    }catch{return null}
  }
  // Returns false and warns when the browser refuses. The copy in memory stays usable.
  // After a refused device write this tab stops saving there, so it cannot replace another tab's decision later.
  const save=(area,x)=>{
    try{area.setItem(KEY,JSON.stringify(x));return true}
    catch{blocked=true;if(area===local)keep=false;tell('blocked');return false}
  }
  const persist=()=>keep&&save(local,doc)||save(session,doc)
  try{const probe='valo-probe';session.setItem(probe,'1');session.removeItem(probe)}catch{blocked=true}
  // An example of this tab comes first. Without one, the tab opens what the visitor saved on the device.
  const mine=load(session)
  if(mine&&Object.keys(mine.slots).length)doc=mine
  else{const saved=load(local);if(saved){doc=saved;keep=true}}
  const slot=id=>{const s=doc.slots[id];if(!s)throw stop('This example is no longer saved.','gone');return s}
  const conflict=()=>{stale=true;tell('conflict');return stop(conflictText,'conflict')}
  // Compare with the device copy before any write, so an older tab can never replace a newer decision.
  function compare(id){
    if(!keep)return
    const disk=load(local)
    if(disk?.slots[id]?.rev!==doc.slots[id].rev)throw conflict()
    doc=disk // Keep other examples saved by other tabs.
  }
  return {
    get status(){return blocked?'blocked':keep?'saved':'tab'},
    get stale(){return stale},
    get remembered(){return keep},
    list:()=>Object.entries(doc.slots).map(([id,s])=>({id,profile:s.profile,saved:s.saved,rev:s.rev,full:s.full})),
    has:id=>Object.hasOwn(doc.slots,id),
    read:id=>slot(id).full,
    profile:id=>slot(id).profile,
    // An example that already exists is opened, not replaced. This also stops a double press from creating two profiles.
    create(id,{profile=null,full,at=null,replace=false}){
      const seen=doc.slots[id]?.rev
      if(keep){
        const disk=load(local)
        if(disk){
          if(replace&&disk.slots[id]&&disk.slots[id].rev!==seen)throw conflict()
          doc=disk
        }else{doc=blank();keep=false} // Another tab cleared the device. Do not write its examples back.
      }
      if(doc.slots[id]&&!replace)return id
      doc.slots[id]={rev:newRev(seen),profile,full,saved:at};persist();return id
    },
    commit(id,full,at=null){
      if(stale)throw stop(conflictText,'conflict')
      const mine=slot(id);compare(id)
      doc.slots[id]={...mine,rev:newRev(mine.rev),full,saved:at};persist()
      return full
    },
    // Called when another tab writes. Marks this tab read-only when its open example changed.
    // When another tab only stopped saving on the device, this tab keeps its own copy.
    changed(id,cleared=false){
      if(!keep||!doc.slots[id])return false
      const disk=load(local)
      if(!disk&&!cleared&&!stale){keep=false;save(session,doc);return false}
      if(disk?.slots[id]?.rev!==doc.slots[id].rev)conflict()
      return stale
    },
    // Opens the latest device copy. A tab that never opted in keeps its own.
    reload(){
      stale=false
      if(keep){const disk=load(local);doc=disk||blank();keep=!!disk}
      return doc
    },
    remember(on){
      if(on===keep)return
      const disk=load(local)
      if(on){
        if(Object.keys(doc.slots).some(id=>disk?.slots[id]&&disk.slots[id].rev!==doc.slots[id].rev))throw stop('Another tab already saved this example on this device. Nothing was replaced. This tab keeps its own copy.','taken')
        const next={format:3,slots:{...disk?.slots,...doc.slots}}
        if(!save(local,next))throw stop(blockedText,'blocked')
        doc=next;keep=true;blocked=false
        try{session.removeItem(KEY)}catch{}
      }else{
        if(disk)doc=disk // This tab may be older than the device copy it is about to remove.
        try{local.removeItem(KEY)}catch{}
        if(load(local))throw stop('This browser did not remove the saved copy. Clear it in your browser settings.','left')
        keep=false;stale=false;save(session,doc)
      }
    },
    // Ends the visit. Tab-only examples go. Remembered examples stay for a later visit.
    leave(){
      stale=false
      if(!keep){doc=blank();try{session.removeItem(KEY)}catch{}}
    },
    // Returns what could not be removed, so the page never claims more than it did.
    clear(){
      const left=[]
      try{if(local.getItem(KEY)!==null)local.setItem(KEY,CLEARED)}catch{}
      for(const [area,label] of [[session,'this tab'],[local,'this browser']])for(const k of [KEY,...OLD]){
        try{area.removeItem(k);if(area.getItem(k)!==null)left.push(label)}catch{left.push(label)}
      }
      doc=blank();keep=false;stale=false
      return [...new Set(left)]
    }
  }
}
