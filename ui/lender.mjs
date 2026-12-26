import {app,nextCard} from './app.mjs'
const soon=()=>({title:app.next.title,sub:'',body:`<div class="stack">${nextCard()}</div>`})
app.use({pages:{lender:{queue:soon,evidence:soon,offers:soon,releases:soon,collections:soon}}})
