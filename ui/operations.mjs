import {app,nextCard} from './app.mjs'
const soon=()=>({title:app.next.title,sub:'',body:`<div class="stack">${nextCard()}</div>`})
app.use({pages:{ops:{queue:soon,verification:soon,complaints:soon,reconciliation:soon,access:soon}}})
