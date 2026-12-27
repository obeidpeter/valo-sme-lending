// Shape kit. Everything in the scene is a grid of points called a patch, and every patch owns one rectangle of the light map.
// Pure arithmetic with no browser or three.js calls, so bake.mjs (Node) and scene.mjs (browser) build the same geometry.
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const len = a => Math.sqrt(dot(a, a))
export const unit = a => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const mix = (a, b, t) => a + (b - a) * t
export const steps = n => Array.from({ length: n + 1 }, (_, i) => i / n)
// sRGB hex to linear light
export const linear = hex =>
  [16, 8, 0].map(s => {
    const c = ((hex >> s) & 255) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
// Repeatable random numbers, so each build places the goods in the same way.
export const dice = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
// Surface kinds understood by the shader in scene.mjs
export const kinds = {
  plain: 0,
  stone: 1,
  card: 2,
  wood: 3,
  cloth: 4,
  leaf: 5,
  gloss: 6,
  metal: 7,
  paper: 8,
  light: 9,
}
export function kit(density) {
  const patches = []
  let M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
  let object = 'shop' // rotation rows, then translation
  const place = p => [
    M[0] * p[0] + M[1] * p[1] + M[2] * p[2] + M[9],
    M[3] * p[0] + M[4] * p[1] + M[5] * p[2] + M[10],
    M[6] * p[0] + M[7] * p[1] + M[8] * p[2] + M[11],
  ]
  const turn = n => [
    M[0] * n[0] + M[1] * n[1] + M[2] * n[2],
    M[3] * n[0] + M[4] * n[1] + M[5] * n[2],
    M[6] * n[0] + M[7] * n[1] + M[8] * n[2],
  ]
  const k = {
    patches,
    on(name, f) {
      const old = object
      object = name
      f()
      object = old
    },
    // Moves, then turns by degrees about y, x and z.
    at([x, y, z], f, ry = 0, rx = 0, rz = 0) {
      const old = M
      const [a, b, c] = [ry, rx, rz].map(d => (d * Math.PI) / 180)
      const [ca, sa, cb, sb, cc, sc] = [
        Math.cos(a),
        Math.sin(a),
        Math.cos(b),
        Math.sin(b),
        Math.cos(c),
        Math.sin(c),
      ]
      const R = [
        ca * cc + sa * sb * sc,
        -ca * sc + sa * sb * cc,
        sa * cb,
        cb * sc,
        cb * cc,
        -sb,
        -sa * cc + ca * sb * sc,
        sa * sc + ca * sb * cc,
        ca * cb,
      ]
      const t = place([x, y, z])
      const m = (i, j) => M[i * 3] * R[j] + M[i * 3 + 1] * R[3 + j] + M[i * 3 + 2] * R[6 + j]
      M = [m(0, 0), m(0, 1), m(0, 2), m(1, 0), m(1, 1), m(1, 2), m(2, 0), m(2, 1), m(2, 2), ...t]
      f()
      M = old
    },
    // us and vs are the grid lines from 0 to 1. skip(i,j) leaves a cell open, such as a window.
    // point(u,v,i,j) returns a position. The outside is where du x dv points.
    patch(
      us,
      vs,
      point,
      {
        normal = null,
        col = 0xffffff,
        mat = 'plain',
        fine = 1,
        thin = false,
        part = '',
        tex = '',
        hide = false,
        skip = null,
      } = {},
    ) {
      const nu = us.length
      const nv = vs.length
      const pos = []
      const nor = []
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) pos.push(point(us[i], vs[j], i, j))
      const p = (i, j) => pos[j * nu + i]
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          if (normal) {
            nor.push(unit(normal(us[i], vs[j], i, j)))
            continue
          }
          let n = [0, 0, 0]
          // A row that shrinks to a point has no direction of its own, so its neighbour is used.
          for (const jj of [j, j ? j - 1 : j + 1]) {
            const du = sub(p(Math.min(i + 1, nu - 1), jj), p(Math.max(i - 1, 0), jj))
            const dv = sub(p(i, Math.min(j + 1, nv - 1)), p(i, Math.max(j - 1, 0)))
            n = cross(du, dv)
            if (len(n) > 1e-9) break
          }
          nor.push(unit(n))
        }
      const run = (n, f) => {
        let s = 0
        for (let a = 1; a < n; a++) s += f(a)
        return s
      }
      const long = (a, b) => len(sub(a, b))
      const mu = Math.max(
        ...[0, nv >> 1, nv - 1].map(j => run(nu, i => long(p(i, j), p(i - 1, j)))),
      )
      const mv = Math.max(
        ...[0, nu >> 1, nu - 1].map(i => run(nv, j => long(p(i, j), p(i, j - 1)))),
      )
      const size = m => Math.min(256, Math.max(2, Math.round(m * density * fine)))
      patches.push({
        us,
        vs,
        pos: pos.map(place),
        nor: nor.map(turn),
        mu,
        mv,
        w: size(mu),
        h: size(mv),
        col: linear(col),
        mat: kinds[mat],
        thin,
        part,
        tex,
        hide,
        skip,
        object,
      })
    },
    quad: (o, u, v, opts) =>
      k.patch([0, 1], [0, 1], (a, b) => add(add(o, u, a), v, b), {
        normal: () => cross(u, v),
        ...opts,
      }),
    // Box standing on y=0. Rounded edges catch the light. faces lists the sides to draw: x X y Y z Z (lower case is the negative side).
    box(w, h, d, { r = 0.02, faces = 'xXYzZ', ...opts } = {}) {
      const W = w / 2
      const D = d / 2
      const sides = {
        X: [[W, 0, D], [0, 0, -1], [0, 1, 0], d, h],
        x: [[-W, 0, -D], [0, 0, 1], [0, 1, 0], d, h],
        Z: [[-W, 0, D], [1, 0, 0], [0, 1, 0], w, h],
        z: [[W, 0, -D], [-1, 0, 0], [0, 1, 0], w, h],
        Y: [[-W, h, D], [1, 0, 0], [0, 0, -1], w, d],
        y: [[-W, 0, -D], [1, 0, 0], [0, 0, 1], w, d],
      }
      for (const f of faces) {
        const [o, u, v, a, b] = sides[f]
        const n = cross(u, v)
        if (!r) {
          k.quad(
            o,
            u.map(x => x * a),
            v.map(x => x * b),
            opts,
          )
          continue
        }
        const c = Math.min(r, a / 2.01, b / 2.01)
        const us = [0, c / a, 1 - c / a, 1]
        const vs = [0, c / b, 1 - c / b, 1]
        const pull = i => (i === 0 ? 0.293 * c : i === 3 ? -0.293 * c : 0)
        const edge = i => i === 0 || i === 3
        k.patch(
          us,
          vs,
          (s, t, i, j) =>
            add(
              add(add(o, u, s * a + pull(i)), v, t * b + pull(j)),
              n,
              -(edge(i) && edge(j) ? 0.42 : edge(i) || edge(j) ? 0.293 : 0) * c,
            ),
          {
            normal: (s, t, i, j) =>
              add(add(n, u, i === 0 ? -1 : i === 3 ? 1 : 0), v, j === 0 ? -1 : j === 3 ? 1 : 0),
            ...opts,
          },
        )
      }
    },
    // Turned shape about y. profile is a list of [radius,height] from bottom to top.
    turned(profile, seg = 16, opts = {}) {
      let s = 0
      const at = [0]
      for (let i = 1; i < profile.length; i++)
        at.push(
          (s += Math.sqrt(
            (profile[i][0] - profile[i - 1][0]) ** 2 + (profile[i][1] - profile[i - 1][1]) ** 2,
          )),
        )
      k.patch(
        steps(seg),
        at.map(x => x / s),
        (u, v, i, j) => {
          const a = -2 * Math.PI * u
          const [r, y] = profile[j]
          const f = opts.flute ? 1 - opts.flute * (i % 2) : 1
          return [r * f * Math.cos(a), y, r * f * Math.sin(a)]
        },
        opts,
      )
    },
    disc(r, y, n = 4, opts = {}) {
      const g = steps(n)
      k.patch(
        g,
        g,
        (u, v) => {
          const a = 2 * u - 1
          const b = 1 - 2 * v
          const m = Math.max(Math.abs(a), Math.abs(b))
          const l = Math.sqrt(a * a + b * b) || 1
          return [(r * a * m) / l, y, (r * b * m) / l]
        },
        { normal: () => [0, 1, 0], ...opts },
      )
    },
    ball(r, seg = 12, rows = 8, opts = {}) {
      k.turned(
        steps(rows).map(t => [
          r * Math.sin(Math.PI * t) || 0,
          -r * Math.cos(Math.PI * t) * (opts.squash || 1),
        ]),
        seg,
        opts,
      )
    },
    // Tube along points. radius(t) may taper.
    tube(path, radius, seg = 8, opts = {}) {
      const n = path.length
      const dir = i => unit(sub(path[Math.min(i + 1, n - 1)], path[Math.max(i - 1, 0)]))
      let side = unit(cross(dir(0), Math.abs(dir(0)[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]))
      const frames = path.map((p, i) => {
        const d = dir(i)
        side = unit(add(side, d, -dot(side, d)))
        return [side, cross(d, side)]
      })
      k.patch(
        steps(seg),
        steps(n - 1),
        (u, v, i, j) => {
          const a = 2 * Math.PI * u
          const r = typeof radius === 'function' ? radius(v) : radius
          const [s, t] = frames[j]
          return add(add(path[j], s, r * Math.cos(a)), t, r * Math.sin(a))
        },
        opts,
      )
    },
    rod: (a, b, r, opts) => k.tube([a, b], r, 8, opts),
    // Soft wrapped pack, such as a bag of rice.
    pack(l, h, d, opts) {
      const pow = (x, p) => Math.sign(x) * Math.abs(x) ** p
      k.patch(
        steps(14),
        steps(8),
        (u, v) => {
          const s = (1 - Math.abs(2 * v - 1) ** 5) ** 0.4 || 0
          const a = 2 * Math.PI * u
          return [
            (v - 0.5) * l,
            h / 2 + (h / 2) * (0.55 + 0.45 * s) * (s ? 1 : 0.02) * pow(Math.sin(a), 0.65),
            (-d / 2) * (s ? 0.62 + 0.38 * s : 0.02) * pow(Math.cos(a), 0.65),
          ]
        },
        { mat: 'cloth', ...opts },
      )
    },
  }
  return k
}
// Calls f with the four corner numbers of each visible cell, in order.
export function cells(p, f) {
  const n = p.us.length
  for (let j = 0; j < p.vs.length - 1; j++)
    for (let i = 0; i < n - 1; i++)
      if (!p.skip?.(i, j)) {
        const a = j * n + i
        f(a, a + 1, a + n + 1, a + n)
      }
}
// Places every light-map rectangle in rows. Sizes are whole numbers, so both sides agree on the result.
export function pack(patches, width = 1024, gap = 2) {
  let x = gap
  let y = gap
  let row = 0
  for (const i of patches
    .map((_, i) => i)
    .sort((a, b) => patches[b].h - patches[a].h || patches[b].w - patches[a].w || a - b)) {
    const p = patches[i]
    if (x + p.w + gap > width) {
      x = gap
      y += row + gap
      row = 0
    }
    p.x = x
    p.y = y
    x += p.w + gap
    row = Math.max(row, p.h)
  }
  return { width, height: Math.ceil((y + row + gap) / 4) * 4 }
}
