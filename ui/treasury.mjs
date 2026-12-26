import {app,nextCard} from './app.mjs'
const soon=()=>({title:app.next.title,sub:'',body:`<div class="stack">${nextCard()}</div>`})
app.use({pages:{fund:{capital:soon,exposure:soon,receipts:soon,losses:soon,evidence:soon}}})
