// Draws the order scene with three.js. It draws only when something changes, never on a timer.
import {
  WebGLRenderer,
  Scene,
  PerspectiveCamera,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  ShaderMaterial,
  Texture,
  CanvasTexture,
  DataTexture,
  Vector2,
  Vector3,
  Vector4,
  Color,
  Raycaster,
  Box3,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  AdditiveBlending,
  FrontSide,
  BackSide,
  DoubleSide,
  RGBAFormat,
  LinearSRGBColorSpace,
  NoColorSpace,
} from 'three'
import { build, tiles } from './model.mjs'
import { pack, dice, cells } from './shapes.mjs'
import charts from './charts.json'
import lightImage from './light.webp'
import {
  solidVertex,
  solidFragment,
  glassVertex,
  glassFragment,
  topFragment,
  lineVertex,
  lineFragment,
  backVertex,
  backFragment,
} from './shaders.mjs'
import { drawInvoice, drawSign, drawDay } from './labels.mjs'
export const stops = ['boxes', 'bank', 'shop', 'calendar']
// Every object belongs to one tile, and every tile to one stop.
const home = {
  shop: 'shop',
  spare: 'shop',
  boxes: 'boxes',
  bank: 'bank',
  roof: 'bank',
  receipt: 'receipt',
  tick: 'receipt',
  calendar: 'calendar',
}
const stopOf = { shop: 2, boxes: 0, bank: 1, receipt: 3, calendar: 3 }
// Camera for the whole scene, then one for each stop: turn and tilt in degrees, point looked at, distance.
const views = [
  { turn: -36, tilt: 15, at: [0.55, 0.58, 0.2], far: 26.4 },
  { turn: -33, tilt: 16, at: [1.0, 3.62, -4.75], near: [1.0, 3.95, -5.1], far: 10.6 },
  { turn: -37, tilt: 15, at: [3.7, 2.65, -1.0], near: [4.9, 3.1, 0.1], far: 16.6 },
  { turn: -27, tilt: 11, at: [-0.1, 1.15, 0.4], near: [0.1, 1.2, 1.2], far: 14.5 },
  { turn: -29, tilt: 17, at: [-0.35, -0.4, 3.4], near: [-2.7, -0.75, 3.0], far: 16.8 },
]
const rad = Math.PI / 180
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const f32 = (a, n) => new BufferAttribute(new Float32Array(a), n)

// ---- Geometry ----
function solids() {
  const patches = build()
  // Sizes come from the bake, so rounding can never move a patch away from its light.
  patches.forEach((p, i) => {
    p.w = charts.sizes[i * 2]
    p.h = charts.sizes[i * 2 + 1]
  })
  pack(patches)
  const sets = new Map()
  const tops = {}
  const rnd = dice(5)
  for (const p of patches) {
    const U = (p.x + 0.5) / charts.width
    const V = (p.y + 0.5) / charts.height
    const UW = (p.w - 1) / charts.width
    const VH = (p.h - 1) / charts.height
    if (p.hide) {
      tops[p.part] = [U, V, UW, VH]
      continue
    }
    const key = p.object + (p.tex ? '/' + p.tex : '')
    if (!sets.has(key))
      sets.set(key, {
        object: p.object,
        tex: p.tex,
        pos: [],
        nor: [],
        col: [],
        uv: [],
        aux: [],
        own: [],
        index: [],
      })
    const s = sets.get(key)
    const base = s.pos.length / 3
    const nu = p.us.length
    const seed = rnd() * 8
    p.pos.forEach((q, n) => {
      const u = p.us[n % nu]
      const v = p.vs[(n / nu) | 0]
      s.pos.push(...q)
      s.nor.push(...p.nor[n])
      s.col.push(...p.col)
      s.uv.push(U + u * UW, V + v * VH)
      s.own.push(u, v)
      s.aux.push(
        p.mat === 3 && p.mv > p.mu ? v * p.mv + seed : u * p.mu + seed,
        p.mat === 3 && p.mv > p.mu ? u * p.mu + seed : v * p.mv + seed,
        p.mat,
        0,
      )
    })
    cells(p, (a, b, c, d) =>
      s.index.push(base + a, base + b, base + c, base + a, base + c, base + d),
    )
  }
  return { sets, tops }
}
function glassGeometry({ w, d, h, r }) {
  const ring = []
  const bev = 0.035
  const arc = 9
  let s = 0
  const corner = [
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
    [1, -1, 270],
  ]
  corner.forEach(([a, b, from], n) => {
    for (let i = 0; i <= arc; i++) {
      const t = (from + (90 * i) / arc) * rad
      ring.push([
        a * (w / 2 - r) + r * Math.cos(t),
        b * (d / 2 - r) + r * Math.sin(t),
        Math.cos(t),
        Math.sin(t),
        Math.sin((Math.PI * i) / arc),
      ])
    }
    // Straight runs are divided, so light on the glass can vary along them.
    const [p, q] = corner[(n + 1) % 4]
    const end = [
      p * (w / 2 - r) + r * Math.cos((from + 90) * rad),
      q * (d / 2 - r) + r * Math.sin((from + 90) * rad),
    ]
    const start = ring.at(-1)
    for (let i = 1; i < 8; i++)
      ring.push([
        start[0] + ((end[0] - start[0]) * i) / 8,
        start[1] + ((end[1] - start[1]) * i) / 8,
        Math.cos((from + 90) * rad),
        Math.sin((from + 90) * rad),
        0,
      ])
  })
  ring.push(ring[0])
  const rows = [
    [bev, 0, 1, 0],
    [0.3 * bev, -0.3 * bev, 0.7, 0.7],
    [0, -bev, 0, 1],
    [0, -h + bev, 0, 1],
    [0.3 * bev, -h + 0.3 * bev, -0.7, 0.7],
    [bev, -h, -1, 0],
  ]
  const pos = []
  const nor = []
  const aux = []
  const index = []
  ring.forEach((p, i) => {
    if (i) s += Math.hypot(p[0] - ring[i - 1][0], p[1] - ring[i - 1][1])
    rows.forEach(([inset, y, up, out], j) => {
      pos.push(p[0] - p[2] * inset, y, p[1] - p[3] * inset)
      nor.push(p[2] * out, up, p[3] * out)
      aux.push(s, 1 + y / h, j < 2 || j > 3 ? 1 : 0, p[4])
    })
  })
  for (let i = 0; i < ring.length - 1; i++)
    for (let j = 0; j < rows.length - 1; j++) {
      const a = i * rows.length + j
      const b = a + 1
      const c = a + rows.length
      const e = c + 1
      index.push(a, c, b, b, c, e)
    }
  const g = new BufferGeometry()
  g.setAttribute('position', f32(pos, 3))
  g.setAttribute('normal', f32(nor, 3))
  g.setAttribute('aux', f32(aux, 4))
  g.setIndex(index)
  g.userData.round = s
  return g
}
function flat(w, d, y = 0) {
  const g = new BufferGeometry()
  g.setAttribute(
    'position',
    f32([-w / 2, y, d / 2, w / 2, y, d / 2, w / 2, y, -d / 2, -w / 2, y, -d / 2], 3),
  )
  g.setAttribute('uv', f32([0, 0, 1, 0, 1, 1, 0, 1], 2))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}
// Ribbon that always faces the camera. Beads are square sprites in the same mesh.
function strands(paths, beads = [], wide = 0.2) {
  const pos = []
  const dir = []
  const side = []
  const index = []
  for (const pts of paths) {
    let run = 0
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(pts.length - 1, i + 1)]
      if (i) run += p.distanceTo(pts[i - 1])
      for (const s of [-1, 1]) {
        pos.push(p.x, p.y, p.z)
        dir.push(b.x - a.x, b.y - a.y, b.z - a.z)
        side.push(s, run, wide)
      }
      if (i) {
        const n = pos.length / 3 - 4
        index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2)
      }
    })
  }
  for (const [p, size] of beads) {
    const n = pos.length / 3
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      pos.push(p.x, p.y, p.z)
      dir.push(0, 0, 0)
      side.push(a, b, -size)
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', f32(pos, 3))
  g.setAttribute('dir', f32(dir, 3))
  g.setAttribute('side', f32(side, 3))
  g.setIndex(index)
  return g
}
// Smooth curve through points, with two strands that part and meet again.
function curve(points, n = 72) {
  const P = points.map(p => new Vector3(...p))
  const out = []
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * (P.length - 1)
    const k = Math.min(P.length - 2, Math.floor(x))
    const f = x - k
    const a = P[Math.max(0, k - 1)]
    const b = P[k]
    const c = P[k + 1]
    const d = P[Math.min(P.length - 1, k + 2)]
    out.push(
      new Vector3(
        ...['x', 'y', 'z'].map(
          q =>
            0.5 *
            (2 * b[q] +
              (c[q] - a[q]) * f +
              (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f +
              (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f),
        ),
      ),
    )
  }
  return out
}
const twin = (line, gap = 0.07, turns = 1.5) =>
  line.map((p, i) => {
    const t = i / (line.length - 1)
    const e = Math.sin(Math.PI * t * turns * 2) * gap * Math.min(1, Math.sin(Math.PI * t) * 3)
    return new Vector3(p.x + e * 0.55, p.y + e * 0.7, p.z + e * 0.45)
  })
const routes = {
  stock: [
    [-0.1, 3.05, -4.4],
    [-2.2, 2.75, -3.6],
    [-3.95, 1.75, -2.2],
    [-4.3, 0.55, -0.7],
    [-2.95, -0.18, -0.25],
  ],
  pay: [
    [4.7, 2.05, -1.22],
    [4.85, 2.6, -2.4],
    [4.2, 3.25, -4.0],
    [3.1, 3.3, -5.0],
    [2.25, 3.2, -5.2],
  ],
  lend: [
    [5.3, 1.9, 1.45],
    [5.75, 1.25, 2.2],
    [5.1, 0.5, 2.75],
    [4.1, 0, 2.2],
    [2.92, -0.2, 1.1],
  ],
  dates: [
    [-2.3, -0.36, 2.4],
    [-3.5, -0.6, 2.55],
    [-4.25, -1.05, 2.75],
    [-4.2, -1.5, 3.0],
    [-3.6, -1.66, 3.15],
  ],
  receipts: [
    [-2.2, -1.72, 3.87],
    [-1.6, -2.15, 5.0],
    [-0.2, -2.3, 5.6],
    [0.8, -1.9, 5.3],
    [1.12, -1.52, 4.7],
  ],
}
// Which routes and tiles light up at each stop
const bright = [{ stock: 1 }, { lend: 0.35 }, { stock: 0.7, dates: 0.4 }, { dates: 1, receipts: 1 }]

function grain() {
  // Tiling noise for concrete, card, wood and cloth
  const n = 256
  const rnd = dice(77)
  const data = new Uint8Array(n * n * 4)
  const layer = (cx, cy, oct) => {
    const out = new Float32Array(n * n)
    let amp = 1
    let sum = 0
    for (let o = 0; o < oct; o++, cx = Math.min(n, cx * 2), cy = Math.min(n, cy * 2), amp *= 0.55) {
      const g = Float32Array.from({ length: cx * cy }, rnd)
      sum += amp
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const X = (x / n) * cx
          const Y = (y / n) * cy
          const i = X | 0
          const j = Y | 0
          const f = (t => t * t * (3 - 2 * t))(X - i)
          const h = (t => t * t * (3 - 2 * t))(Y - j)
          const q = (a, b) => g[((j + b) % cy) * cx + ((i + a) % cx)]
          out[y * n + x] +=
            amp *
            ((q(0, 0) * (1 - f) + q(1, 0) * f) * (1 - h) + (q(0, 1) * (1 - f) + q(1, 1) * f) * h)
        }
    }
    return out.map(v => v / sum)
  }
  ;[layer(6, 6, 6), layer(3, 3, 3), layer(3, 48, 3), layer(128, 128, 2)].forEach((l, c) =>
    l.forEach((v, i) => {
      data[i * 4 + c] = clamp(((v - 0.5) * 1.7 + 0.5) * 255, 0, 255)
    }),
  )
  const t = new DataTexture(data, n, n, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.colorSpace = NoColorSpace
  t.needsUpdate = true
  return t
}

export async function mount(
  el,
  { stop = -1, state = {}, still = false, onPick = () => {}, onLost = () => {}, limit = 1.5 } = {},
) {
  const canvas = document.createElement('canvas')
  let gl
  try {
    gl = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: false,
    })
  } catch (e) {
    throw Object.assign(Error('No WebGL'), { code: 'webgl' })
  }
  gl.debug.checkShaderErrors = !!globalThis.VALO_TOUR_DEBUG
  gl.outputColorSpace = LinearSRGBColorSpace // The shaders write display colours themselves.
  gl.autoClear = false
  gl.sortObjects = true
  const picture = new Image()
  picture.src = lightImage
  await picture.decode()
  const light = new Texture(picture)
  light.flipY = false
  light.generateMipmaps = false
  light.minFilter = light.magFilter = LinearFilter
  light.colorSpace = NoColorSpace
  light.needsUpdate = true
  const noise = grain()
  const scene = new Scene()
  const camera = new PerspectiveCamera(24, 1, 0.5, 80)
  const shared = { uLight: { value: light }, uNoise: { value: noise } }
  const glow = Object.fromEntries(Object.keys(tiles).map(k => [k, { value: 0.5 }]))
  const lit = Object.fromEntries(Object.keys(tiles).map(k => [k, { value: 1 }]))
  const line = Object.fromEntries(Object.keys(routes).map(k => [k, { value: 0.4 }]))
  const { sets, tops } = solids()
  const trash = [light, noise]
  const picks = []
  const meshes = {}
  const pictures = {}
  const add = (geometry, material, order, parent = scene) => {
    const m = new Mesh(geometry, material)
    m.renderOrder = order
    m.frustumCulled = false
    parent.add(m)
    trash.push(geometry, material)
    return m
  }
  // Backdrop
  add(
    (() => {
      const g = new BufferGeometry()
      g.setAttribute('position', f32([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
      return g
    })(),
    new ShaderMaterial({
      vertexShader: backVertex,
      fragmentShader: backFragment,
      depthTest: false,
      depthWrite: false,
    }),
    -10,
  )
  // Solid objects, and the same objects upside down as reflections in the glass
  for (const s of sets.values()) {
    const g = new BufferGeometry()
    for (const [n, a, k] of [
      ['position', s.pos, 3],
      ['normal', s.nor, 3],
      ['color', s.col, 3],
      ['uv', s.uv, 2],
      ['aux', s.aux, 4],
      ['own', s.own, 2],
    ])
      g.setAttribute(n, f32(a, k))
    g.setIndex(s.index)
    const id = home[s.object]
    const t = tiles[id]
    const tint = { value: new Color(1, 1, 1) }
    if (s.tex) {
      const c = document.createElement('canvas')
      ;[c.width, c.height] =
        s.tex === 'sign' ? [1024, 120] : s.tex === 'day' ? [512, 470] : [512, 676]
      const tex = new CanvasTexture(c)
      tex.colorSpace = NoColorSpace
      tex.anisotropy = 4
      pictures[s.tex] = tex
      trash.push(tex)
    }
    const make = mirror =>
      new ShaderMaterial({
        vertexShader: solidVertex,
        fragmentShader: solidFragment,
        defines: { ...(s.tex ? { PICTURE: 1 } : {}), ...(mirror ? { MIRROR: 1 } : {}) },
        uniforms: {
          ...shared,
          uLit: lit[id],
          uTint: tint,
          uPicture: { value: pictures[s.tex] || null },
          uTile: { value: new Vector4(t.at[0], t.at[2], t.w / 2, t.d / 2) },
          uEdge: { value: new Vector2(t.at[1], t.r) },
        },
      })
    const list = [add(g, make(false), 0)]
    // The shop has the most triangles and its reflection hardly shows, so only the small tiles have one.
    if (id !== 'shop') {
      const b = add(g, make(true), 2)
      b.scale.y = -1
      b.position.y = 2 * t.at[1]
      list.push(b)
    }
    ;(meshes[s.object] ??= []).push({ list, tint })
  }
  // Glass tiles, their glow and simple boxes for picking
  for (const [id, t] of Object.entries(tiles)) {
    const g = glassGeometry(t)
    const at = new Vector3(...t.at)
    const u = {
      ...shared,
      uGlow: glow[id],
      uSize: { value: new Vector4(t.w / 2, t.d / 2, t.h, t.r) },
      uSeed: { value: t.at[0] * 0.37 + t.at[2] * 0.71 + 3.3 },
      uRound: { value: g.userData.round },
    }
    for (const [side, order] of [
      [BackSide, 1],
      [FrontSide, 4],
    ])
      add(
        g,
        new ShaderMaterial({
          vertexShader: glassVertex,
          fragmentShader: glassFragment,
          uniforms: u,
          side,
          transparent: side === FrontSide,
          depthWrite: side === FrontSide,
          defines: side === BackSide ? { INNER: 1 } : {},
        }),
        order,
      ).position.copy(at)
    const [a, b, c, d] = tops[id]
    add(
      flat(t.w, t.d),
      new ShaderMaterial({
        vertexShader: glassVertex.replace('attribute vec4 aux;', 'const vec4 aux=vec4(0.);'),
        fragmentShader: topFragment,
        uniforms: { ...u, uChart: { value: new Vector4(a, b, c, d) } },
        transparent: true,
        depthWrite: false,
      }),
      3,
    ).position.copy(at)
    const pool = add(
      flat(t.w * 2.6, t.d * 2.6),
      new ShaderMaterial({
        vertexShader: glassVertex.replace('attribute vec4 aux;', 'const vec4 aux=vec4(0.);'),
        fragmentShader: topFragment,
        defines: { POOL: 1 },
        uniforms: { ...u, uChart: { value: new Vector4() } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
      -5,
    )
    pool.position.set(at.x, at.y - t.h - (id === 'shop' ? 0.5 : 0.4), at.z)
    const tall = { shop: 3.4, boxes: 1.2, bank: 2.2, receipt: 1.7, calendar: 1.3 }[id]
    picks.push({
      id,
      box: new Box3(
        new Vector3(at.x - t.w / 2, at.y - t.h, at.z - t.d / 2),
        new Vector3(at.x + t.w / 2, at.y + tall, at.z + t.d / 2),
      ),
    })
  }
  // Ring of light
  for (const [k, points] of Object.entries(routes)) {
    const l = curve(points)
    const n = l.length - 1
    const short = k === 'dates'
    add(
      strands(
        [l, twin(l, short ? 0.03 : 0.07)],
        [
          [l[0], 0.24],
          [l[n], 0.24],
          [l[Math.round(n * 0.52)], short ? 0.24 : 0.42],
          ...(short
            ? []
            : [
                [l[Math.round(n * 0.24)], 0.2],
                [l[Math.round(n * 0.8)], 0.24],
              ]),
        ],
      ),
      new ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        uniforms: {
          uGlow: line[k],
          uColor: { value: new Color(0.6, 1, 0.33) },
          uDash: { value: 0 },
          uPixel: { value: 0.01 },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
      }),
      6,
    )
  }
  // Outline shown where a missing carton should be
  const gone = meshes.spare[0].list[0].geometry
  gone.computeBoundingBox()
  const ghost = (() => {
    const { min: a, max: b } = gone.boundingBox
    const v = (i, j, k) => new Vector3(i ? b.x : a.x, j ? b.y : a.y, k ? b.z : a.z)
    const e = []
    for (const [i, j] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ])
      e.push([v(0, i, j), v(1, i, j)], [v(i, 0, j), v(i, 1, j)], [v(i, j, 0), v(i, j, 1)])
    return add(
      strands(e, [], 0.09),
      new ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        uniforms: {
          uGlow: { value: 1.1 },
          uColor: { value: new Color(1, 0.42, 0.28) },
          uDash: { value: 9 },
          uPixel: { value: 0.01 },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
      }),
      7,
    )
  })()

  // ---- View, movement and drawing on request ----
  const now = { turn: 0, tilt: 0, x: 0, y: 0, z: 0, far: 20, zoom: 1 }
  let current = stop
  let zoom = 1
  let spin = 0
  let lift = 0
  let frames = 0
  let handle = 0
  let move = null
  let visible = true
  let dirty = false
  let dead = false
  let last = 0
  let worst = 0
  const tasks = new Set()
  const wide = () => current < 0 || !!state.wide
  // Zooming in also moves the view towards the chosen object.
  const goal = () => {
    const v = views[wide() ? 0 : current + 1]
    const [x, y, z] = v.at.map((a, i) => a + ((v.near || v.at)[i] - a) * (zoom - 1))
    return { turn: v.turn + spin, tilt: clamp(v.tilt + lift, 8, 52), x, y, z, far: v.far, zoom }
  }
  function light2() {
    // brightness wanted at this stop
    // The whole-scene view keeps everything bright, with a little more on the chosen object.
    const want = []
    const b = bright[current]
    const w = wide()
    for (const k of Object.keys(tiles)) {
      const on = stopOf[k] === current
      want.push(
        [glow[k], on ? 1 : w ? 0.55 : 0.32],
        [lit[k], on ? 1.06 : w ? 0.95 : k === 'shop' ? 0.6 : 0.48],
      )
    }
    for (const k of Object.keys(routes))
      want.push([
        line[k],
        k === 'pay' ? (state.accepted && current === 1 ? 1.35 : 0) : w ? 0.75 : (b?.[k] ?? 0.22),
      ])
    return want
  }
  function apply(v) {
    for (const k in v) now[k] = v[k]
    const a = now.turn * rad
    const b = now.tilt * rad
    const fit = Math.max(1, 1.02 / camera.aspect) * now.far
    camera.position.set(
      now.x + fit * Math.sin(a) * Math.cos(b),
      now.y + fit * Math.sin(b),
      now.z + fit * Math.cos(a) * Math.cos(b),
    )
    camera.lookAt(now.x, now.y, now.z)
    camera.zoom = now.zoom
    camera.updateProjectionMatrix()
  }
  function go(cut = still) {
    const to = goal()
    const want = light2()
    if (cut || still) {
      move = null
      apply(to)
      for (const [u, v] of want) u.value = v
    } else move = { from: { ...now }, to, want: want.map(([u, v]) => [u, u.value, v]), start: 0 }
    ask()
  }
  const ask = () => {
    dirty = true
    if (!handle && visible && !dead) handle = requestAnimationFrame(frame)
  }
  function frame(t) {
    handle = 0
    if (dead || !visible) return
    if (move) {
      move.start ||= t
      const x = Math.min(1, (t - move.start) / 560)
      const e = x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
      const v = {}
      for (const k in move.to) v[k] = move.from[k] + (move.to[k] - move.from[k]) * e
      apply(v)
      for (const [u, a, b] of move.want) u.value = a + (b - a) * e
      if (x >= 1) move = null
    }
    const begin = performance.now()
    const px = (2 * Math.tan((camera.fov * rad) / 2)) / (gl.domElement.height * camera.zoom)
    for (const m of scene.children)
      if (m.material.uniforms?.uPixel) m.material.uniforms.uPixel.value = px
    gl.clear()
    gl.render(scene, camera)
    frames++
    dirty = false
    last = performance.now() - begin
    worst = Math.max(worst, last)
    if (move) ask()
    else {
      for (const f of tasks) f()
      tasks.clear()
    }
  }
  function paint() {
    drawInvoice(pictures.invoice.image, state)
    drawSign(pictures.sign.image, state)
    drawDay(pictures.day.image, state)
    for (const k in pictures) pictures[k].needsUpdate = true
    const show = (name, on) => {
      for (const m of meshes[name]) for (const x of m.list) x.visible = on
    }
    show('spare', !state.missing)
    ghost.visible = !!state.missing
    const roof = state.bank === 'grove' ? [1.75, 1.02, 0.42] : [1, 1, 1]
    for (const m of meshes.roof) m.tint.value.setRGB(...roof)
    show('tick', !(state.late && state.day > 30))
  }
  function resize() {
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    gl.setPixelRatio(Math.min(devicePixelRatio || 1, innerWidth < 700 ? 1 : 1.5, limit))
    gl.setSize(w, h, false)
    camera.aspect = w / h
    apply({})
    ask()
  }
  canvas.setAttribute('aria-hidden', 'true')
  el.append(canvas)
  // ---- Pointer: drag to turn, click to choose. Up and down swipes still scroll the page. ----
  let hold = null
  let far = 99
  const ray = new Raycaster()
  // What the visitor sees under the pointer. The loose boxes only help with gaps in the small tiles.
  const kin = { spare: 'shop', roof: 'bank', tick: 'receipt' }
  const solid = Object.keys(meshes)
    .flatMap(n => meshes[n].flatMap(m => m.list.map(x => [x, kin[n] || n])))
    .filter(([, n]) => tiles[n])
  const under = ev => {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new Vector2(
        ((ev.clientX - r.left) / r.width) * 2 - 1,
        1 - ((ev.clientY - r.top) / r.height) * 2,
      ),
      camera,
    )
    const hit = ray.intersectObjects(
      solid.map(([x]) => x),
      false,
    )[0]
    if (hit) return solid.find(([x]) => x === hit.object)[1]
    let best = null
    let d = 1e9
    for (const p of picks) {
      const h = ray.ray.intersectBox(p.box, new Vector3())
      if (h && h.distanceTo(camera.position) < d) {
        d = h.distanceTo(camera.position)
        best = p.id
      }
    }
    return best === 'shop' ? null : best
  }
  const turn = (dx, dy) => {
    spin = clamp(spin + dx, -42, 42)
    lift = clamp(lift + dy, -16, 24)
    move = null
    apply(goal())
    ask()
  }
  const on = (t, n, f, o) => {
    t.addEventListener(n, f, o)
    off.push(() => t.removeEventListener(n, f, o))
  }
  const off = []
  on(canvas, 'pointerdown', ev => {
    if (ev.button) return
    if (!ev.isPrimary) {
      hold = null
      return
    }
    hold = { x: ev.clientX, y: ev.clientY, far: 0 }
    canvas.setPointerCapture?.(ev.pointerId)
  })
  on(canvas, 'pointermove', ev => {
    if (!hold) {
      canvas.style.cursor = under(ev) ? 'pointer' : 'grab'
      return
    }
    const dx = ev.clientX - hold.x
    const dy = ev.clientY - hold.y
    hold.far += Math.abs(dx) + Math.abs(dy)
    hold.x = ev.clientX
    hold.y = ev.clientY
    if (hold.far > 6) {
      canvas.style.cursor = 'grabbing'
      turn(-dx * 0.28, ev.pointerType === 'touch' ? 0 : dy * 0.18)
    }
  })
  on(canvas, 'pointerup', () => {
    far = hold ? hold.far : 99
    hold = null
    canvas.style.cursor = 'grab'
  })
  // Choosing waits for the click. The page scrolls to the stop it opens, and a choice made when the finger lifts
  // would let the click of the same tap land on whatever button had scrolled under it.
  on(canvas, 'click', ev => {
    const still = far <= 6
    far = 99
    if (!still) return
    const id = under(ev)
    if (id) onPick(stopOf[id])
  })
  on(canvas, 'pointercancel', () => {
    hold = null
  })
  on(canvas, 'webglcontextlost', ev => {
    ev.preventDefault()
    if (!dead) onLost()
  })
  on(document, 'visibilitychange', () => see(!document.hidden && inView))
  let inView = true
  const see = v => {
    visible = v
    if (v && (dirty || move)) ask()
  }
  const watch = new IntersectionObserver(e => {
    inView = e.at(-1).isIntersecting
    see(inView && !document.hidden)
  })
  watch.observe(el)
  const sized = new ResizeObserver(resize)
  sized.observe(el)
  paint()
  resize()
  go(true)
  await new Promise(r => {
    tasks.add(r)
    ask()
  })
  return {
    set(s, next = {}) {
      const was = current + '/' + wide()
      current = s
      Object.assign(state, next)
      if (was !== current + '/' + wide()) spin = lift = 0
      paint()
      go()
    },
    zoom(z) {
      zoom = clamp(z, 1, 2)
      go()
      return zoom
    },
    turn(dx, dy = 0) {
      turn(dx, dy)
    },
    reset() {
      state.wide = true
      zoom = 1
      spin = lift = 0
      go()
    },
    resize,
    dispose() {
      if (dead) return
      dead = true
      cancelAnimationFrame(handle)
      watch.disconnect()
      sized.disconnect()
      for (const f of off) f()
      for (const x of trash) x.dispose()
      gl.dispose()
      gl.forceContextLoss()
      canvas.remove()
    },
    stats: () => ({
      frames,
      moving: !!move,
      last,
      worst,
      triangles: gl.info.render.triangles,
      calls: gl.info.render.calls,
      ratio: gl.getPixelRatio(),
      stop: current,
      zoom,
      view: { ...now },
      visible,
      state: { ...state },
    }),
  }
}
