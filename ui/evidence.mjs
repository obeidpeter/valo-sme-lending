// The second file of the browser demo: the evidence and research pages and the sample facilities they show.
// The demo reads it when one of those pages is first opened. The local edition keeps the same pages in its one script.
import { app } from './app.mjs'
import { reading } from './library.mjs'
import { portfolioView } from '../portfolio.mjs'
app.use({ views: { library: reading } })
export const facilities = portfolioView
