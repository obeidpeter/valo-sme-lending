import {app} from './app.mjs'
import {btn} from './kit.mjs'
export const landing=()=>`<main><h1>Will the next stock order pay off?</h1><img data-art="hero" src="assets/hero.avif" alt="">${btn('try','Try the demo')}</main>`
app.use({views:{home:()=>({title:'',html:landing()})},actions:{try:()=>app.enter()}})
