// Path-traces the light map once, so phones never have to work out light or shadow.
// node bake.mjs [samples]   writes src/light.webp and src/charts.json. Takes some minutes on four cores.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { build } from './src/model.mjs'
import { pack, kinds, cells } from './src/shapes.mjs'
const here = dirname(fileURLToPath(import.meta.url))
export const RANGE = 5 // brightest stored light. The shader uses the same number.
const patches = build()
const map = pack(patches)
// Rectangular lamps: centre, half sides, colour. They shine towards the cross product of the sides.
const facing = (at, to, size, rgb) => {
  const n = norm(minus(to, at))
  const u = norm(cross([0, 1, 0], n))
  const v = cross(n, u)
  return {
    at,
    u: u.map(x => x * size[0]),
    v: v.map(x => x * size[1]),
    n,
    rgb,
    area: 4 * size[0] * size[1],
  }
}
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const norm = a => {
  const l = Math.hypot(...a)
  return a.map(x => x / l)
}
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const lamps = [
  facing([-2.5, 13, 12.5], [0.5, 0.6, 0], [2.3, 2.3], [24, 22, 18.8]), // key, high in front and a little to the left
  facing([13, 6, 6], [1, 0.5, 0], [3.5, 3.5], [1.3, 1.75, 1.5]), // soft fill from the right
  facing([-10, 4, 3], [0, 0.8, 0], [3, 3], [1.25, 1.6, 1.4]), // side wall and portico
  facing([-3, 6, -13], [0, 1, 0], [3.5, 2.5], [1.5, 2.6, 1.9]), // cool edge light from behind
  {
    at: [0, 2.695, -0.05],
    u: [1.6, 0, 0],
    v: [0, 0, 0.05],
    n: [0, -1, 0],
    rgb: [27, 17.5, 8.6],
    area: 0.32,
  },
  {
    at: [0, 2.695, 0.6],
    u: [1.6, 0, 0],
    v: [0, 0, 0.05],
    n: [0, -1, 0],
    rgb: [24, 15.8, 8],
    area: 0.32,
  },
  {
    at: [-1.9, 1.95, -0.2],
    u: [0, 0, 0.3],
    v: [0, 0.12, 0],
    n: [1, 0, 0],
    rgb: [20, 13, 6.4],
    area: 0.144,
  }, // glow behind the side window
]
const sky = (y, o) => {
  if (y > 0) {
    o[0] = 0.045 + 0.08 * y
    o[1] = 0.07 + 0.085 * y
    o[2] = 0.062 + 0.08 * y
  } else {
    o[0] = 0.02
    o[1] = 0.11
    o[2] = 0.06
  }
}
if (isMainThread) {
  const spp = Number(process.argv[2] || 96)
  const n = map.width * map.height
  const light = new Float32Array(new SharedArrayBuffer(n * 12))
  const good = new Uint8Array(new SharedArrayBuffer(n))
  const next = new Int32Array(new SharedArrayBuffer(4))
  console.log(patches.length, 'patches', map, spp, 'samples')
  console.time('bake')
  await Promise.all(
    Array.from(
      { length: Math.min(Number(process.env.THREADS) || 4, availableParallelism()) },
      () =>
        new Promise((ok, no) => {
          const w = new Worker(fileURLToPath(import.meta.url), {
            workerData: { light, good, next, spp },
          })
          w.on('error', no)
          w.on('exit', ok)
        }),
    ),
  )
  console.timeEnd('bake')
  await store(light, good)
} else work(workerData)

async function store(light, good) {
  const { default: sharp } = await import('sharp')
  const W = map.width
  const out = Buffer.alloc(W * map.height * 3)
  for (const p of patches) {
    heal(p, light, good, W)
    if (!process.env.RAW) smooth(p, light, W)
    // The border repeats the edge, so neighbours never bleed into each other.
    for (let y = -2; y < p.h + 2; y++)
      for (let x = -2; x < p.w + 2; x++) {
        const X = p.x + x
        const Y = p.y + y
        if (X < 0 || Y < 0 || X >= W || Y >= map.height) continue
        const s =
          ((p.y + Math.min(p.h - 1, Math.max(0, y))) * W +
            p.x +
            Math.min(p.w - 1, Math.max(0, x))) *
          3
        const d = (Y * W + X) * 3
        for (let c = 0; c < 3; c++)
          out[d + c] = Math.round(255 * Math.sqrt(Math.min(1, light[s + c] / RANGE)))
      }
  }
  const image = sharp(out, { raw: { width: W, height: map.height, channels: 3 } })
  const info = await image
    .webp({ quality: Number(process.env.Q) || 96, smartSubsample: true, effort: 6 })
    .toFile(join(here, 'src/light.webp'))
  if (process.env.PNG) await image.png().toFile(process.env.PNG)
  writeFileSync(
    join(here, 'src/charts.json'),
    JSON.stringify({ width: W, height: map.height, sizes: patches.flatMap(p => [p.w, p.h]) }),
  )
  console.log('light.webp', info.size, 'bytes')
}
// Points buried in another object see only its inside. They take the light of their nearest open neighbour.
function heal(p, light, good, W) {
  const at = (x, y) => (p.y + y) * W + p.x + x
  for (let pass = 0; pass < 256; pass++) {
    const fix = []
    let left = 0
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++) {
        if (good[at(x, y)]) continue
        let n = 0
        const s = [0, 0, 0]
        for (const [a, b] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const X = x + a
          const Y = y + b
          if (X < 0 || Y < 0 || X >= p.w || Y >= p.h || !good[at(X, Y)]) continue
          n++
          for (let c = 0; c < 3; c++) s[c] += light[at(X, Y) * 3 + c]
        }
        if (n) fix.push([at(x, y), s.map(v => v / n)])
        else left++
      }
    for (const [i, s] of fix) {
      good[i] = 1
      for (let c = 0; c < 3; c++) light[i * 3 + c] = s[c]
    }
    if (!fix.length || !left) break
  }
}
// Edge-aware blur inside one patch. Removes sampling grain and keeps shadow edges.
function smooth(p, light, W) {
  if (p.w < 4 || p.h < 4) return
  const at = (x, y) => ((p.y + y) * W + p.x + x) * 3
  for (const step of [1, 2]) {
    const copy = new Float32Array(p.w * p.h * 3)
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++) {
        const c0 = at(x, y)
        const l0 = Math.sqrt(light[c0] + light[c0 + 1] + light[c0 + 2])
        let sw = 0
        let s0 = 0
        let s1 = 0
        let s2 = 0
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++) {
            const X = x + a * step
            const Y = y + b * step
            if (X < 0 || Y < 0 || X >= p.w || Y >= p.h) continue
            const i = at(X, Y)
            const d = (Math.sqrt(light[i] + light[i + 1] + light[i + 2]) - l0) / (0.035 + 0.06 * l0)
            const w = Math.exp(-(a * a + b * b) / 3 - d * d)
            sw += w
            s0 += w * light[i]
            s1 += w * light[i + 1]
            s2 += w * light[i + 2]
          }
        const o = (y * p.w + x) * 3
        copy[o] = s0 / sw
        copy[o + 1] = s1 / sw
        copy[o + 2] = s2 / sw
      }
    for (let y = 0; y < p.h; y++)
      for (let x = 0; x < p.w; x++)
        for (let c = 0; c < 3; c++) light[at(x, y) + c] = copy[(y * p.w + x) * 3 + c]
  }
}

function work({ light, good, next, spp }) {
  // Triangles
  const T = []
  const owner = []
  patches.forEach((p, id) =>
    cells(p, (a, b, c, d) => {
      for (const t of [
        [a, b, c],
        [a, c, d],
      ]) {
        T.push(...t.map(i => p.pos[i]))
        owner.push(id)
      }
    }),
  )
  const n = owner.length
  const order = Int32Array.from({ length: n }, (_, i) => i)
  const mid = new Float32Array(n * 3)
  const lo = new Float32Array(n * 3)
  const hi = new Float32Array(n * 3)
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) {
      const a = T[i * 3][c]
      const b = T[i * 3 + 1][c]
      const d = T[i * 3 + 2][c]
      lo[i * 3 + c] = Math.min(a, b, d)
      hi[i * 3 + c] = Math.max(a, b, d)
      mid[i * 3 + c] = (lo[i * 3 + c] + hi[i * 3 + c]) / 2
    }
  // Bounding boxes in a flat tree: min, max, then first child or first triangle, then count
  const box = new Float32Array(n * 2 * 6)
  const link = new Int32Array(n * 2 * 2)
  let used = 1
  const area = a => {
    const x = a[3] - a[0]
    const y = a[4] - a[1]
    const z = a[5] - a[2]
    return x < 0 ? 0 : x * y + y * z + z * x
  }
  const grow = (a, i) => {
    for (let c = 0; c < 3; c++) {
      a[c] = Math.min(a[c], lo[i * 3 + c])
      a[c + 3] = Math.max(a[c + 3], hi[i * 3 + c])
    }
  }
  const empty = () => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
  const split = (node, start, end) => {
    const b = empty()
    const m = empty()
    for (let k = start; k < end; k++) {
      const i = order[k]
      grow(b, i)
      for (let c = 0; c < 3; c++) {
        m[c] = Math.min(m[c], mid[i * 3 + c])
        m[c + 3] = Math.max(m[c + 3], mid[i * 3 + c])
      }
    }
    box.set(b, node * 6)
    let best = (end - start) * area(b)
    let ax = -1
    let cut = 0
    if (end - start > 2)
      for (let c = 0; c < 3; c++) {
        const w = m[c + 3] - m[c]
        if (w < 1e-6) continue
        const B = 12
        const bins = Array.from({ length: B }, () => [0, empty()])
        for (let k = start; k < end; k++) {
          const i = order[k]
          const q = Math.min(B - 1, Math.floor(((mid[i * 3 + c] - m[c]) / w) * B))
          bins[q][0]++
          grow(bins[q][1], i)
        }
        const right = []
        const r = empty()
        let rn = 0
        for (let q = B - 1; q > 0; q--) {
          rn += bins[q][0]
          for (let e = 0; e < 3; e++) {
            r[e] = Math.min(r[e], bins[q][1][e])
            r[e + 3] = Math.max(r[e + 3], bins[q][1][e + 3])
          }
          right[q] = rn * area(r)
        }
        const l = empty()
        let ln = 0
        for (let q = 0; q < B - 1; q++) {
          ln += bins[q][0]
          for (let e = 0; e < 3; e++) {
            l[e] = Math.min(l[e], bins[q][1][e])
            l[e + 3] = Math.max(l[e + 3], bins[q][1][e + 3])
          }
          const cost = ln * area(l) + right[q + 1] + area(b) * 0.6
          if (ln && ln < end - start && cost < best) {
            best = cost
            ax = c
            cut = m[c] + (w * (q + 1)) / B
          }
        }
      }
    if (ax < 0) {
      link[node * 2] = start
      link[node * 2 + 1] = end - start
      return
    }
    let i = start
    let j = end - 1
    while (i <= j) {
      if (mid[order[i] * 3 + ax] < cut) i++
      else {
        const t = order[i]
        order[i] = order[j]
        order[j] = t
        j--
      }
    }
    if (i === start || i === end) {
      link[node * 2] = start
      link[node * 2 + 1] = end - start
      return
    }
    const kid = used
    used += 2
    link[node * 2] = kid
    link[node * 2 + 1] = 0
    split(kid, start, i)
    split(kid + 1, i, end)
  }
  split(0, 0, n)
  const V = new Float32Array(n * 9)
  const own = new Int32Array(n)
  const G = new Float32Array(n * 3)
  for (let k = 0; k < n; k++) {
    const i = order[k]
    const a = T[i * 3]
    const b = T[i * 3 + 1]
    const c = T[i * 3 + 2]
    const e = minus(b, a)
    const f = minus(c, a)
    V.set([...a, ...e, ...f], k * 9)
    own[k] = owner[i]
    const g = cross(e, f)
    const l = Math.hypot(...g) || 1
    G.set(
      g.map(x => x / l),
      k * 3,
    )
  }
  // The tick can be hidden, so it leaves no shadow behind. Rays pass through it as they pass through the lamps.
  const thin = patches.map(p => p.thin)
  const lampId = patches.map(p => p.mat === kinds.light)
  const gone = patches.map(p => p.object === 'tick')
  const alb = patches.map(p => p.col)
  const glassy = patches.map(p => p.hide)
  const stack = new Int32Array(64)
  let hitT = 0
  let hitK = -1
  // any: stop at the first hit, for shadows. Shop lamps never block light.
  function trace(ox, oy, oz, dx, dy, dz, max, any) {
    const ix = 1 / dx
    const iy = 1 / dy
    const iz = 1 / dz
    let sp = 0
    stack[sp++] = 0
    hitT = max
    hitK = -1
    while (sp) {
      const q = stack[--sp]
      const b = q * 6
      let a = (box[b] - ox) * ix
      let c = (box[b + 3] - ox) * ix
      let t0 = a < c ? a : c
      let t1 = a < c ? c : a
      a = (box[b + 1] - oy) * iy
      c = (box[b + 4] - oy) * iy
      if (a < c) {
        if (a > t0) t0 = a
        if (c < t1) t1 = c
      } else {
        if (c > t0) t0 = c
        if (a < t1) t1 = a
      }
      a = (box[b + 2] - oz) * iz
      c = (box[b + 5] - oz) * iz
      if (a < c) {
        if (a > t0) t0 = a
        if (c < t1) t1 = c
      } else {
        if (c > t0) t0 = c
        if (a < t1) t1 = a
      }
      if (t1 < 0 || t0 > t1 || t0 > hitT) continue
      const cnt = link[q * 2 + 1]
      const first = link[q * 2]
      if (!cnt) {
        const A = first * 6
        const B = A + 6
        const near =
          (box[A] + box[A + 3] - box[B] - box[B + 3]) * dx +
            (box[A + 1] + box[A + 4] - box[B + 1] - box[B + 4]) * dy +
            (box[A + 2] + box[A + 5] - box[B + 2] - box[B + 5]) * dz <
          0
        stack[sp++] = near ? first + 1 : first
        stack[sp++] = near ? first : first + 1
        continue
      }
      for (let k = first; k < first + cnt; k++) {
        const v = k * 9
        const e1 = V[v + 3]
        const e2 = V[v + 4]
        const e3 = V[v + 5]
        const f1 = V[v + 6]
        const f2 = V[v + 7]
        const f3 = V[v + 8]
        const p1 = dy * f3 - dz * f2
        const p2 = dz * f1 - dx * f3
        const p3 = dx * f2 - dy * f1
        const det = e1 * p1 + e2 * p2 + e3 * p3
        if (det > -1e-12 && det < 1e-12) continue
        const inv = 1 / det
        const s1 = ox - V[v]
        const s2 = oy - V[v + 1]
        const s3 = oz - V[v + 2]
        const u = (s1 * p1 + s2 * p2 + s3 * p3) * inv
        if (u < 0 || u > 1) continue
        const q1 = s2 * e3 - s3 * e2
        const q2 = s3 * e1 - s1 * e3
        const q3 = s1 * e2 - s2 * e1
        const w = (dx * q1 + dy * q2 + dz * q3) * inv
        if (w < 0 || u + w > 1) continue
        const t = (f1 * q1 + f2 * q2 + f3 * q3) * inv
        if (t > 1e-4 && t < hitT) {
          if (gone[own[k]]) continue
          if (lampId[own[k]]) {
            if (any) continue
          }
          hitT = t
          hitK = k
          if (any) return true
        }
      }
    }
    return hitK >= 0
  }
  let seed = 1
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const O = new Float64Array(3)
  function lit(l, px, py, pz, nx, ny, nz, a, b, w) {
    const X = l.at[0] + l.u[0] * a + l.v[0] * b - px
    const Y = l.at[1] + l.u[1] * a + l.v[1] * b - py
    const Z = l.at[2] + l.u[2] * a + l.v[2] * b - pz
    const d2 = X * X + Y * Y + Z * Z
    const d = Math.sqrt(d2)
    const x = X / d
    const y = Y / d
    const z = Z / d
    const cs = nx * x + ny * y + nz * z
    if (cs <= 0) return
    const cl = -(l.n[0] * x + l.n[1] * y + l.n[2] * z)
    if (cl <= 0) return
    if (trace(px, py, pz, x, y, z, d - 0.002, true)) return
    const f = (w * cs * cl * l.area) / (d2 * Math.PI)
    O[0] += l.rgb[0] * f
    O[1] += l.rgb[1] * f
    O[2] += l.rgb[2] * f
  }
  const env = new Float64Array(3)
  const D = new Float64Array(3)
  function aim(nx, ny, nz, a, b) {
    // cosine-weighted direction
    const r = Math.sqrt(a)
    const t = 2 * Math.PI * b
    const x = r * Math.cos(t)
    const y = r * Math.sin(t)
    const z = Math.sqrt(1 - a)
    const s = nz < 0 ? -1 : 1
    const q = -1 / (s + nz)
    const m = nx * ny * q
    D[0] = x * (1 + s * nx * nx * q) + y * m + z * nx
    D[1] = x * s * m + y * (s + ny * ny * q) + z * ny
    D[2] = -x * s * nx - y * ny + z * nz
  }
  const side = Math.max(2, Math.round(Math.sqrt(spp)))
  const total = side * side
  for (;;) {
    const id = Atomics.add(next, 0, 1)
    if (id >= patches.length) break
    const p = patches[id]
    const nu = p.us.length
    seed = id * 7919 + 13
    const line = (g, x) => {
      let i = 0
      while (i < g.length - 2 && g[i + 1] < x) i++
      return [i, (x - g[i]) / (g[i + 1] - g[i] || 1)]
    }
    const get = (set, i, j, f, g, c) => {
      const a = set[j * nu + i][c]
      const b = set[j * nu + i + 1][c]
      const d = set[(j + 1) * nu + i][c]
      const e = set[(j + 1) * nu + i + 1][c]
      return (a * (1 - f) + b * f) * (1 - g) + (d * (1 - f) + e * f) * g
    }
    for (let ty = 0; ty < p.h; ty++)
      for (let tx = 0; tx < p.w; tx++) {
        let r = 0
        let g = 0
        let b = 0
        let inside = 0
        for (let s = 0; s < total; s++) {
          const u = Math.min(1, Math.max(0, (tx + (rnd() - 0.5) * 0.9) / (p.w - 1)))
          const v = Math.min(1, Math.max(0, (ty + (rnd() - 0.5) * 0.9) / (p.h - 1)))
          const [i, f] = line(p.us, u)
          const [j, h] = line(p.vs, v)
          let nx = get(p.nor, i, j, f, h, 0)
          let ny = get(p.nor, i, j, f, h, 1)
          let nz = get(p.nor, i, j, f, h, 2)
          const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
          nx /= l
          ny /= l
          nz /= l
          let px = get(p.pos, i, j, f, h, 0) + nx * 0.003
          let py = get(p.pos, i, j, f, h, 1) + ny * 0.003
          let pz = get(p.pos, i, j, f, h, 2) + nz * 0.003
          O[0] = O[1] = O[2] = 0
          const a = ((s % side) + rnd()) / side
          const c = (((s / side) | 0) + rnd()) / side
          for (const L of lamps)
            lit(
              L,
              px,
              py,
              pz,
              nx,
              ny,
              nz,
              2 * ((a + rnd() * 0.3) % 1) - 1,
              2 * ((c + rnd() * 0.3) % 1) - 1,
              1,
            )
          let wr = 1
          let wg = 1
          let wb = 1
          aim(nx, ny, nz, a, c)
          for (let bounce = 0; bounce < 4; bounce++) {
            const dx = D[0]
            const dy = D[1]
            const dz = D[2]
            if (!trace(px, py, pz, dx, dy, dz, 1e9, false)) {
              sky(dy, env)
              O[0] += wr * env[0]
              O[1] += wg * env[1]
              O[2] += wb * env[2]
              break
            }
            const k = hitK
            const o = own[k]
            if (lampId[o]) break
            let gx = G[k * 3]
            let gy = G[k * 3 + 1]
            let gz = G[k * 3 + 2]
            if (gx * dx + gy * dy + gz * dz > 0) {
              if (!bounce && !thin[o]) inside++
              gx = -gx
              gy = -gy
              gz = -gz
            }
            const m = alb[o]
            wr *= m[0]
            wg *= m[1]
            wb *= m[2]
            if (glassy[o]) {
              O[0] += wr * 0.25
              O[1] += wg * 2.6
              O[2] += wb * 2.2
            } // the tiles glow faintly
            px += dx * hitT + gx * 0.003
            py += dy * hitT + gy * 0.003
            pz += dz * hitT + gz * 0.003
            const before = [O[0], O[1], O[2]]
            O[0] = O[1] = O[2] = 0
            lit(
              lamps[Math.min(lamps.length - 1, Math.floor(rnd() * lamps.length))],
              px,
              py,
              pz,
              gx,
              gy,
              gz,
              2 * rnd() - 1,
              2 * rnd() - 1,
              lamps.length,
            )
            // Clamp rare bright paths, which would show as sparkles.
            O[0] = before[0] + Math.min(4, O[0]) * wr
            O[1] = before[1] + Math.min(4, O[1]) * wg
            O[2] = before[2] + Math.min(4, O[2]) * wb
            aim(gx, gy, gz, rnd(), rnd())
          }
          r += O[0]
          g += O[1]
          b += O[2]
        }
        const q = (p.y + ty) * map.width + p.x + tx
        light[q * 3] = r / total
        light[q * 3 + 1] = g / total
        light[q * 3 + 2] = b / total
        good[q] = inside / total > 0.35 ? 0 : 1
      }
  }
}
