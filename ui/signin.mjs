import {app} from './app.mjs'
import {form,field} from './kit.mjs'
app.use({views:{home:()=>({title:'Sign in',html:`<main class="plain"><h1>Sign in</h1>${form('login',field('Account ID','account','sme',{attrs:'autocomplete="username"'})+field('Password','pass','',{type:'password',attrs:'autocomplete="current-password"'}),'Sign in')}</main>`})},forms:{login:d=>app.login('login',d)}})
