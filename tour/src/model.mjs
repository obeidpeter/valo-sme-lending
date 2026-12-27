// The shop, the supplier's boxes, the lender, the calendar and the receipt. One unit is about one metre.
// y=0 is the top of each glass tile. Nothing here is loaded from a file.
import {kit,add,unit,cross,sub,steps,dice,mix} from './shapes.mjs'
export const density=66
// Glass tiles: centre, width, depth, height, corner radius
export const tiles={
  shop:{at:[0,0,0],w:5.7,d:4.7,h:.46,r:.55},
  boxes:{at:[1.0,3.35,-5.1],w:2.5,d:2.5,h:.3,r:.32},
  bank:{at:[4.9,2.15,.1],w:2.6,d:2.6,h:.3,r:.32},
  receipt:{at:[2.3,-1.3,4.0],w:2.4,d:2.4,h:.3,r:.32},
  calendar:{at:[-2.7,-1.5,3.0],w:1.75,d:1.75,h:.26,r:.26}
}
const C={green:0x14573a,deep:0x0e3d2a,cream:0xe9dfc8,plaster:0xc4b9a2,stone:0xa39c8f,dark:0x8b857a,steel:0x24372f,card:0xc0905f,tape:0xdcbf95,wood:0x9a6236,oak:0xb27a45,clay:0xa58d78,paper:0xf1eee4,white:0xe9e5d8,sage:0x6fa583,lime:0x62c746}
export function build(){
  const k=kit(density),{box,at,quad,patch,rod,tube,turned,disc,ball,pack}=k,rnd=dice(24)
  const vary=(hex,amount=.08)=>{const f=1+(rnd()-.5)*2*amount;return [16,8,0].reduce((n,s)=>n|Math.min(255,Math.round((hex>>s&255)*f))<<s,0)}
  // A taped carton. big adds the tape down the front and a label.
  const carton=(x,y,z,w,h,d,{turn=0,big=false,part=''}={})=>at([x,y,z],()=>{
    const col=vary(C.card,.07),o={part}
    box(w,h,d,{r:.012,col,mat:'card',...o})
    const t=Math.min(.09,w*.16),over=Math.min(.16,h*.34),e=.004
    quad([-t/2,h+e,d/2-.008],[t,0,0],[0,0,-d+.016],{col:C.tape,mat:'gloss',...o})
    quad([-t/2,h-over,d/2+e],[t,0,0],[0,over-.006,0],{col:C.tape,mat:'gloss',fine:.7,...o})
    quad([t/2,h-over,-d/2-e],[-t,0,0],[0,over-.006,0],{col:C.tape,mat:'gloss',fine:.3,...o})
    if(big){quad([w*.12,h*.16,d/2+e],[w*.26,0,0],[0,h*.24,0],{col:0xe8dcc2,mat:'paper',...o});for(const n of [0,1,2])quad([w*.145,h*(.33-n*.06),d/2+e*2],[w*(n?.13:.2),0,0],[0,h*.022,0],{col:0x6b553c,mat:'paper',...o})}
  },turn)
  const shelfCartons=(x0,x1,y,z,h,d,n,rows=1)=>{const w=(x1-x0)/n;for(let r=0;r<rows;r++)for(let i=0;i<n;i++)carton(x0+w*(i+.5)+(rnd()-.5)*.012,y+r*h,z+(rnd()-.5)*.03,w-.022,h-.004,d,{turn:(rnd()-.5)*3})}
  const jar=(x,y,z,col,h=.2,r=.062)=>at([x,y,z],()=>{
    turned([[r*.9,0],[r,.012],[r,h*.74],[r*.8,h*.82]],12,{col,mat:'gloss'})
    turned([[r*.86,h*.8],[r*.88,h*.98],[r*.8,h]],12,{col:0xb98a3c,mat:'metal'});disc(r*.8,h,3,{col:0xc99a48,mat:'metal'})
    patch(steps(6),[0,1],(u,v)=>{const a=Math.PI*(.95-.9*u);return [(r+.002)*Math.cos(a),h*(.2+.34*v),(r+.002)*Math.sin(a)]},{col:C.cream,mat:'paper'})
  })
  const bags=(x0,x1,y,z,n,l,h,d,rows=1,col=0xe6dcc4)=>{const w=(x1-x0)/n;for(let r=0;r<rows;r++)for(let i=0;i<n;i++)at([x0+w*(i+.5)+(rnd()-.5)*.02,y+r*h*.86,z+(rnd()-.5)*.03],()=>pack(l,h,d,{col:vary(col,.05)}),90+(rnd()-.5)*10)}

  // ---- Shop ----
  k.on('shop',()=>{
    const L=-2.1,R=2.1,B=-1.35,F=1.15,H=2.9,base=.12
    // Pavement and floor
    at([0,0,.19],()=>box(4.42,base,3.5,{r:.03,col:C.stone,mat:'stone'}))
    quad([-1.93,base+.004,1.15],[3.86,0,0],[0,0,-2.35],{col:0x9a9284,mat:'stone'})
    const wall={mat:'stone'},band=1.08
    // Left wall with a window. Outside face, then the inside faces of the opening.
    const wy0=1.22,wy1=2.12,wz0=-.62,wz1=.42
    const span=(a,b,list)=>[0,...list.map(x=>(x-a)/(b-a)),1]
    quad([L,base,B],[0,0,F-B],[0,band-base,0],{...wall,col:C.green})
    patch(span(B,F,[wz0,wz1]),span(band,H,[wy0,wy1]),(u,v)=>[L,mix(band,H,v),mix(B,F,u)],{...wall,col:0xa79e8e,skip:(i,j)=>i===1&&j===1})
    quad([L,wy0,wz1],[.17,0,0],[0,wy1-wy0,0],{...wall,col:C.plaster,normal:()=>[0,0,-1],thin:true})
    quad([L+.17,wy0,wz0],[-.17,0,0],[0,wy1-wy0,0],{...wall,col:C.plaster,normal:()=>[0,0,1],thin:true})
    quad([L,wy0,wz1],[.17,0,0],[0,0,wz0-wz1],{...wall,col:C.plaster})
    quad([L,wy1,wz0],[.17,0,0],[0,0,wz1-wz0],{...wall,col:C.plaster})
    // Window frame, sill and bars
    const frame=(z0,z1,y0,y1)=>at([L+.035,y0,(z0+z1)/2],()=>box(.06,y1-y0,z1-z0,{r:.008,col:C.deep,mat:'metal',faces:'xXYyzZ'}))
    frame(wz0,wz0+.055,wy0,wy1);frame(wz1-.055,wz1,wy0,wy1);frame(wz0,wz1,wy0,wy0+.055);frame(wz0,wz1,wy1-.055,wy1)
    for(const n of [1,2,3])frame(wz0,wz1,wy0+n*.225-.011,wy0+n*.225+.011)
    for(const n of [1,2])frame(wz0+n*.347-.013,wz0+n*.347+.013,wy0,wy1)
    at([L-.03,wy0-.06,(wz0+wz1)/2],()=>box(.16,.06,1.2,{r:.012,col:C.stone,mat:'stone',faces:'xXYyzZ'}))
    // Inside of the left wall
    const inside=0xcdbd9b,lx=L+.17
    patch(span(F,B,[wz1,wz0]),span(base,H,[wy0,wy1]),(u,v)=>[lx,mix(base,H,v),mix(F,B,u)],{...wall,col:inside,fine:.6,skip:(i,j)=>i===1&&j===1})
    // Piers beside the opening, painted like the wall
    const pier=(x0,x1,turnIn)=>{
      quad([x0,base,F],[x1-x0,0,0],[0,band-base,0],{...wall,col:C.green});quad([x0,band,F],[x1-x0,0,0],[0,H-band,0],{...wall,col:C.plaster})
      const x=turnIn>0?x1:x0
      quad([x,base,turnIn>0?F:F-.2],[0,0,-.2*turnIn],[0,band-base,0],{...wall,col:C.green});quad([x,band,turnIn>0?F:F-.2],[0,0,-.2*turnIn],[0,H-band,0],{...wall,col:C.plaster})
    }
    pier(L,L+.34,1);pier(R-.22,R,-1)
    // Right wall, both sides, and the back
    quad([R,base,F],[0,0,B-F],[0,band-base,0],{...wall,col:C.green});quad([R,band,F],[0,0,B-F],[0,H-band,0],{...wall,col:C.plaster})
    quad([R-.17,base,B],[0,0,F-B],[0,H-base,0],{...wall,col:inside})
    quad([L,base,-.84],[R-L,0,0],[0,H-base,0],{...wall,col:inside})
    quad([R,base,B],[L-R,0,0],[0,band-base,0],{...wall,col:C.green,fine:.4});quad([R,band,B],[L-R,0,0],[0,H-band,0],{...wall,col:C.plaster,fine:.4})
    // Ceiling, beam over the opening and two warm lamps
    quad([L,2.76,B],[R-L,0,0],[0,0,F-B],{...wall,col:0xcfc2a6,fine:.4})
    at([0,2.56,F-.1],()=>box(R-L-.02,.34,.2,{r:.01,col:C.plaster,mat:'stone',faces:'yZz'}))
    for(const z of [-.05,.6])at([0,2.7,z],()=>box(3.2,.06,.1,{r:0,col:0xfff0d8,mat:'light',faces:'yzZxX'}))
    // Roof: ledge, raised edge and a sunken deck
    at([0,H,-.1],()=>box(4.52,.17,2.82,{r:.02,col:C.stone,mat:'stone',faces:'xXyYzZ'}))
    const top=H+.17,ph=.3,pw=.17,RW=4.32,RD=2.62
    for(const [x,z,w,d,f] of [[0,RD/2-pw/2,RW,pw,'xXYzZ'],[0,-RD/2+pw/2,RW,pw,'xXYzZ'],[-RW/2+pw/2,0,pw,RD-2*pw,'xXY'],[RW/2-pw/2,0,pw,RD-2*pw,'xXY']])at([x,top,z-.1],()=>box(w,ph,d,{r:.02,col:0xb0a99b,mat:'stone',faces:f}))
    quad([-RW/2+pw,top+.03,RD/2-pw-.1],[RW-2*pw,0,0],[0,0,-RD+2*pw],{col:C.dark,mat:'stone'})
    // Awning: eleven stripes, a rounded slope and a scalloped edge
    const ax0=-2.02,ax1=2.2,n=11,aw=(ax1-ax0)/n,y0=2.87,z0=1.17,y1=2.4,z1=1.98
    const slope=v=>[mix(y0,y1,v)+.05*Math.sin(Math.PI*v)-.03*v*v,mix(z0,z1,v)+.03*Math.sin(Math.PI*v)]
    for(let i=0;i<n;i++){
      const x=ax0+aw*i,col=i%2?C.cream:C.green,sag=u=>.012*Math.sin(Math.PI*u)
      patch(steps(10),steps(7),(u,v)=>{const [y,z]=slope(1-v);return [x+aw*u,y-sag(u)*(1-v),z]},{col,mat:'cloth',thin:true})
      patch(steps(3),steps(5),(u,v)=>{const [y,z]=slope(v);return [x+aw*u,y-sag(u)*v-.012,z-.004]},{col:i%2?0xb9ae97:C.deep,mat:'cloth',thin:true,fine:.35})
      const drop=u=>.1+.13*Math.sqrt(Math.max(0,1-(2*u-1)**2)),[ye,ze]=slope(1)
      patch(steps(10),[0,.5,1],(u,v)=>[x+aw*u,ye-sag(u)-drop(u)*(1-v),ze+.03*(1-v)],{col,mat:'cloth',thin:true})
      patch(steps(10),[0,1],(u,v)=>[x+aw*(1-u),ye-sag(u)-drop(u)*(1-v),ze+.03*(1-v)-.008],{col,mat:'cloth',thin:true,fine:.4})
    }
    for(const x of [ax0+.05,ax1-.05]){rod([x,1.86,1.16],[x,2.33,1.92],.02,{col:C.steel,mat:'metal'});at([x,1.8,1.16],()=>box(.07,.14,.03,{r:.006,col:C.steel,mat:'metal'}))}
    rod([ax0,2.335,1.93],[ax1,2.335,1.93],.02,{col:C.steel,mat:'metal'})

    // ---- Shelves along the back wall ----
    const post=(x,z,h=1.95)=>at([x,base,z],()=>box(.045,h,.045,{r:.006,col:C.steel,mat:'metal'})),board=(x0,x1,z0,z1,y)=>at([(x0+x1)/2,y-.035,(z0+z1)/2],()=>box(x1-x0,.035,z1-z0,{r:.006,col:0x33493f,mat:'metal',faces:'xXyYzZ'}))
    const bx=[-1.86,-.62,.36,1.3],levels=[.4,.86,1.3,1.72],bz0=-.8,bz1=-.26,bz=(bz0+bz1)/2
    for(const x of bx){post(x,bz1);post(x,bz0+.03)}
    for(let b=0;b<3;b++)for(const y of levels)board(bx[b]-.02,bx[b+1]+.02,bz0,bz1+.02,y)
    const [a0,a1,a2,a3]=bx.map(x=>x+.04)
    const [l0,l1,l2,l3]=levels
    shelfCartons(a0,a1-.08,l0,bz,.31,.44,3)
    shelfCartons(a0,a1-.08,l1,bz,.33,.44,4)
    shelfCartons(a0,a1-.1,l2,bz,.3,.44,4)
    bags(a0,a1-.08,l3,bz,4,.42,.19,.27,2,0xd9b277)
    shelfCartons(a1,a2-.08,l0,bz,.18,.44,3,2)
    shelfCartons(a1,a2-.08,l1,bz,.17,.44,3,2)
    for(let i=0;i<7;i++)for(let q=0;q<2;q++)jar(a1+.06+i*.128,l2,bz1-.08-q*.15,i>4?0xa8321c:0xb93c1e,.26,.056)
    bags(a1,a2-.08,l3,bz,3,.42,.18,.28,2)
    shelfCartons(a2,a3-.08,l0,bz,.26,.44,3);shelfCartons(a2,a3-.08,l1,bz,.17,.44,3,2)
    for(let i=0;i<6;i++)jar(a2+.08+i*.14,l2,bz1-.1,0x3c7a45,.24,.06);shelfCartons(a2,a3-.1,l3,bz,.2,.4,4,2)
    // ---- Shelves along the right wall ----
    const rx0=1.44,rx1=1.92,rz=[-.8,-.1,.6],rl=[.86,1.3,1.72]
    for(const z of rz){post(rx0,z);post(rx1-.03,z)}
    for(let b=0;b<2;b++)for(const y of [.4,...rl])board(rx0-.02,rx1,rz[b]-.02,rz[b+1]+.02,y)
    const side=(z0,z1,y,n,h,rows,f)=>{const w=(z1-z0)/n;for(let r=0;r<rows;r++)for(let i=0;i<n;i++)f((rx0+rx1)/2,y+r*h,z0+w*(i+.5),w)}
    const sack=(h,d)=>(x,y,z)=>at([x+(rnd()-.5)*.02,y,z],()=>pack(.44,h*1.12,d,{col:vary(0xe9dfc9,.05)}),(rnd()-.5)*8)
    const boxed=h=>(x,y,z,w)=>carton(x,y,z,.42,h-.004,w-.02)
    side(rz[0]+.04,rz[1]-.02,.86,2,.17,2,boxed(.17));side(rz[1]+.04,rz[2]-.02,.86,2,.17,2,sack(.17,.28))
    side(rz[0]+.04,rz[1]-.02,1.3,2,.17,2,boxed(.17));side(rz[1]+.04,rz[2]-.02,1.3,2,.17,2,sack(.17,.28))
    side(rz[0]+.04,rz[1]-.02,1.72,2,.22,2,boxed(.22));side(rz[1]+.04,rz[2]-.02,1.72,2,.18,2,sack(.18,.28))

    // ---- Stock on the floor. The last carton is the one a delivery note can miss. ----
    const f=base+.004
    carton(1.5,f,.7,.5,.46,.5,{turn:2});carton(1.5,f+.46,.7,.5,.42,.5,{turn:-3});carton(1.52,f+.88,.68,.46,.4,.46,{turn:4})
    carton(1.47,f,.1,.5,.5,.52,{turn:-2});carton(1.45,f+.5,.12,.48,.46,.5,{turn:3})
    carton(.9,f,.3,.56,.46,.5,{turn:5});carton(.9,f+.46,.28,.58,.42,.5,{turn:-2});carton(.38,f,.22,.42,.36,.44,{turn:-6});carton(.4,f+.36,.2,.36,.3,.4,{turn:4})
    carton(1.02,f,.92,.56,.52,.5,{turn:-7,big:true})
    k.on('spare',()=>carton(1.0,f+.525,.9,.42,.4,.4,{turn:9,big:true,part:'spare'}))
    // Stool
    at([-.18,f,1.02],()=>{
      turned([[.19,.5],[.215,.515],[.215,.55],[.2,.565]],18,{col:C.wood,mat:'wood'});disc(.2,.565,5,{col:C.oak,mat:'wood'})
      for(const a of [45,135,225,315]){const c=Math.cos(a*Math.PI/180),s=Math.sin(a*Math.PI/180);tube([[.21*c,0,.21*s],[.13*c,.51,.13*s]],.024,8,{col:C.wood,mat:'wood'})}
      for(const [a,b] of [[45,135],[135,225],[225,315],[315,405]]){const p=x=>[.178*Math.cos(x*Math.PI/180),.2,.178*Math.sin(x*Math.PI/180)];tube([p(a),p(b)],.014,6,{col:C.wood,mat:'wood'})}
    },12)
    // Crates of tomatoes and plantains
    const crate=(x,z,turn,fill)=>at([x,f,z],()=>{
      const w=.72,d=.5,h=.36
      for(const [a,b] of [[-1,-1],[1,-1],[-1,1],[1,1]])at([a*(w/2-.03),0,b*(d/2-.03)],()=>box(.045,h,.045,{r:.004,col:vary(0x7d4e2a),mat:'wood'}))
      for(const y of [.02,.135,.25])for(const s of [1,-1]){at([0,y,s*(d/2)],()=>box(w,.095,.018,{r:.004,col:vary(0xa06c3b,.14),mat:'wood',faces:'xXyYzZ'}));at([s*(w/2),y,0],()=>box(.018,.095,d,{r:.004,col:vary(0xa06c3b,.14),mat:'wood',faces:'xXyYzZ'}))}
      quad([-w/2,.2,d/2],[w,0,0],[0,0,-d],{col:0x2c1b0e,mat:'wood',fine:.3});fill()
    },turn)
    crate(-1.42,1.5,3,()=>{
      const spots=[];for(let i=0;i<5;i++)for(let j=0;j<3;j++)spots.push([-.27+i*.135,.27,-.15+j*.15]);for(let i=0;i<4;i++)for(let j=0;j<2;j++)spots.push([-.2+i*.135,.37,-.08+j*.15]);spots.push([-.06,.455,0],[.08,.45,.02])
      for(const [x,y,z] of spots)at([x+(rnd()-.5)*.02,y+(rnd()-.5)*.02,z+(rnd()-.5)*.02],()=>{ball(.078+rnd()*.01,12,7,{col:vary(0xc42a17,.12),mat:'gloss',squash:.86});turned([[.022,.06],[.012,.072],[.001,.08]],5,{col:0x3f6b2c,mat:'leaf'})},rnd()*360,(rnd()-.5)*50,(rnd()-.5)*50)
    })
    crate(-.67,1.5,-2,()=>{
      for(let i=0;i<13;i++){
        const y=.27+(i%3)*.075+(i>8?.06:0),z=-.17+(i%5)*.085,x=-.12+(i%4)*.08,b=.05+rnd()*.03
        at([x,y,z],()=>tube(steps(8).map(t=>[(t-.5)*.42,b*Math.sin(Math.PI*t),0]),t=>.044*(1-Math.abs(2*t-1)**5)+.006,7,{col:vary(i%4===1?0xa3b23a:0x6d9a2e,.1),mat:'leaf'}),(rnd()-.5)*46,(rnd()-.5)*30,(rnd()-.5)*24)
      }
    })
    // Plant in a clay pot
    at([-2.02,.004,1.86],()=>{
      turned([[.165,0],[.19,.02],[.235,.4],[.262,.41],[.265,.475],[.235,.48],[.225,.42]],22,{col:C.clay,mat:'stone'});disc(.228,.425,5,{col:0x2f2117,mat:'stone',fine:.6})
      for(let i=0;i<25;i++){
        // Inner leaves stand up. Outer leaves arch over.
        const ring=i<7?0:i<16?1:2,turn=i*137.5+rnd()*14,L=[.62,.74,.7][ring]*(.88+rnd()*.24),W=.1+rnd()*.03,col=vary([0x5aa24c,0x3b8a41,0x2a7038][ring],.12)
        const a0=([82,68,46][ring]+rnd()*8)*Math.PI/180,bend=[52,92,100][ring]*Math.PI/180
        const spine=t=>[L*(Math.sin(a0)-Math.sin(a0-bend*t))/bend+.02,.43+L*(Math.cos(a0-bend*t)-Math.cos(a0))/bend]
        const leaf=(u,t)=>{const [x,y]=spine(t),w=W*Math.sin(Math.PI*Math.min(1,.06+.94*t**.72))**.85*(t>.985?0:1)*(2*u-1);return [x,y+Math.abs(2*u-1)*W*.42*Math.sin(Math.PI*t),w]}
        at([0,0,0],()=>{
          patch([0,.25,.5,.75,1],steps(8),(u,t)=>leaf(u,t),{col,mat:'leaf',thin:true})
          patch([0,.5,1],steps(6),(u,t)=>add(leaf(1-u,t),[0,-.004,0]),{col:vary(col,.04),mat:'leaf',thin:true,fine:.6})
          tube(steps(3).map(t=>{const [x,y]=spine(t*.35);return [x,y-.008,0]}),.009,5,{col:0x4d7a37,mat:'leaf',fine:.5})
        },turn)
      }
    })
  })

  // ---- Supplier's boxes, with the invoice leaning on the larger one ----
  k.on('boxes',()=>at(tiles.boxes.at,()=>{
    const parcel=(x,z,w,h,d)=>at([x,.004,z],()=>{
      const col=vary(0xc69765,.03);box(w,h,d,{r:.02,col,mat:'card'})
      const t=.15,e=.004
      quad([-w/2+.01,h+e,t/2],[w-.02,0,0],[0,0,-t],{col:0xe5cfaa,mat:'gloss'});quad([-w/2-e,h-.3,-t/2],[0,0,t],[0,.292,0],{col:0xe5cfaa,mat:'gloss'});quad([w/2+e,h-.3,t/2],[0,0,-t],[0,.292,0],{col:0xe5cfaa,mat:'gloss'})
      quad([-w/2+.02,h+e/2,.004],[w-.04,0,0],[0,0,-.008],{col:0x7a5128,mat:'card'})
    })
    parcel(-.22,-.42,1.28,.98,.92);parcel(.5,.52,.86,.6,.68)
    at([-.62,.004,.3],()=>{
      quad([-.31,.0,.17],[.62,0,0],[0,.8,-.17],{col:C.paper,mat:'paper',tex:'invoice',thin:true,fine:1.4});quad([.31,0,.165],[-.62,0,0],[0,.8,-.17],{col:C.paper,mat:'paper',thin:true,fine:.5})
    },-12)
  }))

  // ---- Lender. The portico faces the shop. ----
  k.on('bank',()=>at(add(tiles.bank.at,[.1,.004,0]),()=>{
    const s={col:C.white,mat:'plain'}
    // Local z points out of the front door.
    at([0,0,.02],()=>box(1.72,.1,1.98,{r:.014,...s}));at([0,.1,0],()=>box(1.6,.1,1.8,{r:.014,...s}));at([0,.2,-.02],()=>box(1.5,.07,1.66,{r:.012,...s}))
    at([0,.27,-.2],()=>box(1.26,1.02,1.2,{r:.012,...s}))
    for(const x of [-.6,-.21,.21,.6])at([x,.27,.62],()=>{box(.21,.05,.21,{r:.01,...s});turned([[.088,.05],[.096,.07],[.084,.09],[.08,.12],[.072,.88],[.08,.9],[.09,.93]],24,{...s,flute:.06});at([0,.93,0],()=>box(.21,.07,.21,{r:.01,...s}))})
    at([0,1.27,0],()=>box(1.5,.2,1.62,{r:.014,...s,faces:'xXyYzZ'}));at([0,1.47,0],()=>box(1.62,.055,1.74,{r:.014,...s,faces:'xXyYzZ'}))
    quad([-.72,1.285,.8135],[1.44,0,0],[0,.17,0],{...s,tex:'sign',fine:1.2})
    // Gable ends, green roof and trim
    const e=1.525,p=.46,w=.79,fz=.83
    k.on('roof',()=>{
      for(const z of [1,-1])patch([0,1],[0,1],(u,v)=>[z*(u-.5)*2*(w-.1)*(1-v),e+.03+(p-.1)*v,z*(fz-.07)],{col:C.sage,mat:'plain',normal:()=>[0,0,z],part:'roof',fine:z>0?1:.3})
      const a=Math.atan2(p+.035,w+.05)*180/Math.PI,l=Math.sqrt((p+.035)**2+(w+.05)**2)
      for(const s of [1,-1])at([s*(w+.05)/2,e+(p+.035)/2-.01,0],()=>{box(l+.02,.045,1.78,{r:.01,col:C.sage,mat:'plain',part:'roof',faces:'xXyYzZ'})},0,0,-s*a)
      at([0,e+p+.035,0],()=>box(.07,.03,1.78,{r:.012,col:C.sage,mat:'plain',part:'roof'}))
    })
    for(const z of [fz-.045,-fz+.045])for(const x of [1,-1]){const a=Math.atan2(p,w)*180/Math.PI,l=Math.sqrt(p*p+w*w);at([x*w/2,e+p/2-.045,z],()=>box(l,.06,.09,{r:.01,...s,faces:'xXyYzZ'}),0,0,-x*a)}
    at([0,e-.005,fz-.045],()=>box(1.6,.05,.09,{r:.01,...s}))
    // Door and windows
    const z=.402;quad([-.24,.27,z],[.48,0,0],[0,.78,0],{col:0xd8d3c3,mat:'plain'});at([0,1.05,.42],()=>box(.54,.06,.06,{r:.01,...s}))
    for(const x of [-1,1])at([x*.1,.27,.405],()=>{box(.19,.72,.03,{r:.008,col:0x1c6b45,mat:'gloss'});for(const y of [.06,.29,.52])at([0,y,.03],()=>box(.13,.17,.012,{r:.006,col:0x237a50,mat:'gloss'}));at([-x*.065,.36,.032],()=>ball(.014,8,5,{col:0xd9b45a,mat:'metal'}))})
    for(const s1 of [1,-1])for(const zz of [-.52,.06])at([s1*.632,.5,zz],()=>{
      box(.03,.6,.3,{r:.008,...s,faces:'xXyYzZ'});at([s1*.012,.05,0],()=>box(.03,.5,.2,{r:.004,col:0x1a4a37,mat:'gloss'}));at([s1*.018,.05,0],()=>box(.03,.5,.018,{r:.003,...s}));at([s1*.018,.28,0],()=>box(.03,.018,.2,{r:.003,...s}));at([s1*.02,-.05,0],()=>box(.08,.045,.36,{r:.008,...s}))
    })
  },-90))

  // ---- Receipt with a tick ----
  k.on('receipt',()=>at(add(tiles.receipt.at,[.02,.0,-.05]),()=>{
    // One curve seen from the side: it flares at the foot, leans back and curls over at the top.
    const pts=[[.72,.03],[.5,.13],[.32,.36],[.19,.68],[.06,1.02],[-.08,1.32],[-.24,1.53],[-.43,1.6],[-.6,1.5],[-.63,1.33]]
    const curve=t=>{const n=pts.length-1,x=Math.min(n-1e-6,Math.max(0,t*n)),i=Math.floor(x),f=x-i,g=j=>pts[Math.min(n,Math.max(0,j))],[a,b,c,d]=[g(i-1),g(i),g(i+1),g(i+2)];return [0,1].map(q=>.5*(2*b[q]+(c[q]-a[q])*f+(2*a[q]-5*b[q]+4*c[q]-d[q])*f*f+(3*b[q]-a[q]-3*c[q]+d[q])*f*f*f))}
    const W=.62,T=.038,out=t=>{const a=curve(Math.max(0,t-.01)),b=curve(Math.min(1,t+.01)),d=[b[0]-a[0],b[1]-a[1]],l=Math.sqrt(d[0]*d[0]+d[1]*d[1])||1;return [0,-d[0]/l,d[1]/l]}
    const sheet=(x,t,lift=0)=>{const [z,y]=curve(t),n=out(t);return add([x*W,y,z],n,lift)}
    const paper={col:0xf4f1e8,mat:'paper'},teeth=18,us=steps(teeth),vs=[0,.06,...steps(26).slice(2)]
    const zig=(v,i)=>v<.03?(i%2?0:.045):v
    patch(us,vs,(u,v,i)=>sheet(2*u-1,zig(v,i)),paper)
    patch(us,vs,(u,v,i)=>sheet(1-2*u,zig(v,i),-T),{...paper,fine:.6})
    for(const s of [1,-1])patch([0,1],vs,(u,v,i,j)=>sheet(s,zig(v,0),s>0?-T*u:-T*(1-u)),{...paper,normal:()=>[s,0,0]})
    patch(us,[0,1],(u,v,i)=>sheet(2*u-1,zig(0,i),-T*(1-v)),{...paper,normal:()=>[0,-.4,1]})
    patch(us,[0,1],(u,v)=>sheet(2*u-1,1,-T*v),{...paper,normal:()=>[0,-1,0]})
    // Printed lines
    const bar=(t,x0,x1)=>patch(steps(2),steps(3),(u,v)=>sheet(mix(x0,x1,u),t+.013*(2*v-1),.011),{col:0xb4c1b4,mat:'paper',thin:true})
    bar(.62,-.62,.6);bar(.54,-.62,.6);bar(.46,-.62,.38);bar(.38,-.62,.05)
    // The tick: two arms, each a rounded bar following the paper
    const arm=(p,q,pad0,pad1)=>{
      const prof=steps(16).map(t=>{const a=2*Math.PI*t,c=Math.cos(a),s=Math.sin(a);return [.075*Math.sign(c)*Math.abs(c)**.55,.075+.05*Math.sign(s)*Math.abs(s)**.55]})
      const d=[q[0]-p[0],q[1]-p[1]],l=Math.sqrt(d[0]*d[0]+d[1]*d[1]),dir=[d[0]/l,d[1]/l],nrm=[-dir[1],dir[0]],ys=[0,.03,.1,.5,.9,.97,1]
      patch(steps(16),ys,(u,v,i,j)=>{const m=mix(-pad0,l+pad1,v),sq=j===0||j===6?.72:1,[c,h]=prof[i];return [p[0]+dir[0]*m+nrm[0]*c*sq,p[1]+dir[1]*m+nrm[1]*c*sq,mix(.075,h,sq)]},{col:C.lime,mat:'gloss',part:'tick'})
      for(const [m,s] of [[-pad0,-1],[l+pad1,1]])patch(steps(16),[0,1],(u,v,i)=>{const [c,h]=prof[i],w=s>0?1-v:v;return [p[0]+dir[0]*m+nrm[0]*c*.72*w,p[1]+dir[1]*m+nrm[1]*c*.72*w,mix(.075,mix(.075,h,.72),w)]},{col:C.lime,mat:'gloss',part:'tick',normal:()=>[dir[0]*s,dir[1]*s,0]})
    }
    k.on('tick',()=>{const [z,y]=curve(.3),n=out(.3);at([.24,y,z],()=>{arm([-.21,.02],[-.06,-.15],.05,.05);arm([-.06,-.15],[.27,.22],.05,.05)},0,-Math.asin(n[1])*180/Math.PI)})
  },-24))

  // ---- Desk calendar for the repayment dates ----
  k.on('calendar',()=>at(add(tiles.calendar.at,[0,.004,0]),()=>{
    const w=1.12,h=.98,lean=.32
    at([0,0,.05],()=>box(1.2,.07,.86,{r:.025,col:C.green,mat:'plain'}))
    const face=(z,s)=>{const o=[-s*w/2,.09,z+s*lean],u=[s*w,0,0],v=[0,h-.02,-s*lean];return [o,u,v]}
    const [o,u,v]=face(.05,1),n=unit(cross(u,v))
    // Board, page block and the printed page
    const slab=(inset,lift,t,col,mat,extra={})=>{const a=add(add(add(o,u,inset),v,inset*.8),n,lift),du=u.map(x=>x*(1-2*inset)),dv=v.map(x=>x*(1-inset*1.6))
      quad(add(a,n,t),du,dv,{col,mat,...extra});quad(a,du,n.map(x=>x*t),{col,mat});quad(add(a,du),dv,n.map(x=>x*t),{col,mat});quad(add(a,dv),n.map(x=>x*t),du,{col,mat});quad(a,n.map(x=>x*t),dv,{col,mat})}
    slab(0,-.03,.03,C.green,'plain');slab(.035,0,.035,0xe9e4d6,'paper');slab(.04,.0355,.004,C.paper,'paper',{tex:'day',fine:1.3})
    const [bo,bu,bv]=face(.05,-1);quad(add(bo,[0,0,0]),bu,bv,{col:C.green,mat:'plain',fine:.5})
    for(const x of [-.4,-.24,-.08,.08,.24,.4])tube(steps(14).map(t=>{const a=t*2*Math.PI*.86-.5;return [x,1.05+.062*Math.sin(a),.05+.062*Math.cos(a)]}),.0125,7,{col:0xd6c27a,mat:'metal'})
  },-31))
  // Tops of the glass tiles. They receive light and shadow in the light map. scene.mjs draws the glass itself.
  k.on('glass',()=>{for(const [id,t] of Object.entries(tiles))at(t.at,()=>quad([-t.w/2,0,t.d/2],[t.w,0,0],[0,0,-t.d],{part:id,hide:true,col:0x0f4a30,fine:.55}))})
  return k.patches
}
