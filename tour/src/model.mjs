// The shop, the supplier's boxes, the lender, the calendar and the receipt. One unit is about one metre.
// y=0 is the top of each glass tile. Nothing here is loaded from a file.
import { kit, add, unit, cross, sub, steps, dice, mix } from './shapes.mjs'
export const density = 66
// Glass tiles: centre, width, depth, height, corner radius
export const tiles = {
  shop: { at: [0, 0, 0], w: 5.7, d: 4.7, h: 0.46, r: 0.55 },
  boxes: { at: [1.0, 3.35, -5.1], w: 2.5, d: 2.5, h: 0.3, r: 0.32 },
  bank: { at: [4.9, 2.15, 0.1], w: 2.6, d: 2.6, h: 0.3, r: 0.32 },
  receipt: { at: [2.3, -1.3, 4.0], w: 2.4, d: 2.4, h: 0.3, r: 0.32 },
  calendar: { at: [-2.7, -1.5, 3.0], w: 1.75, d: 1.75, h: 0.26, r: 0.26 },
}
const C = {
  green: 0x14573a,
  deep: 0x0e3d2a,
  cream: 0xe9dfc8,
  plaster: 0xc4b9a2,
  stone: 0xa39c8f,
  dark: 0x8b857a,
  steel: 0x24372f,
  card: 0xc0905f,
  tape: 0xdcbf95,
  wood: 0x9a6236,
  oak: 0xb27a45,
  clay: 0xa58d78,
  paper: 0xf1eee4,
  white: 0xe9e5d8,
  sage: 0x6fa583,
  lime: 0x62c746,
}
export function build() {
  const k = kit(density)
  const { box, at, quad, patch, rod, tube, turned, disc, ball, pack } = k
  const rnd = dice(24)
  const vary = (hex, amount = 0.08) => {
    const f = 1 + (rnd() - 0.5) * 2 * amount
    return [16, 8, 0].reduce(
      (n, s) => n | (Math.min(255, Math.round(((hex >> s) & 255) * f)) << s),
      0,
    )
  }
  // A taped carton. big adds the tape down the front and a label.
  const carton = (x, y, z, w, h, d, { turn = 0, big = false, part = '' } = {}) =>
    at(
      [x, y, z],
      () => {
        const col = vary(C.card, 0.07)
        const o = { part }
        box(w, h, d, { r: 0.012, col, mat: 'card', ...o })
        const t = Math.min(0.09, w * 0.16)
        const over = Math.min(0.16, h * 0.34)
        const e = 0.004
        quad([-t / 2, h + e, d / 2 - 0.008], [t, 0, 0], [0, 0, -d + 0.016], {
          col: C.tape,
          mat: 'gloss',
          ...o,
        })
        quad([-t / 2, h - over, d / 2 + e], [t, 0, 0], [0, over - 0.006, 0], {
          col: C.tape,
          mat: 'gloss',
          fine: 0.7,
          ...o,
        })
        quad([t / 2, h - over, -d / 2 - e], [-t, 0, 0], [0, over - 0.006, 0], {
          col: C.tape,
          mat: 'gloss',
          fine: 0.3,
          ...o,
        })
        if (big) {
          quad([w * 0.12, h * 0.16, d / 2 + e], [w * 0.26, 0, 0], [0, h * 0.24, 0], {
            col: 0xe8dcc2,
            mat: 'paper',
            ...o,
          })
          for (const n of [0, 1, 2])
            quad(
              [w * 0.145, h * (0.33 - n * 0.06), d / 2 + e * 2],
              [w * (n ? 0.13 : 0.2), 0, 0],
              [0, h * 0.022, 0],
              { col: 0x6b553c, mat: 'paper', ...o },
            )
        }
      },
      turn,
    )
  const shelfCartons = (x0, x1, y, z, h, d, n, rows = 1) => {
    const w = (x1 - x0) / n
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < n; i++)
        carton(
          x0 + w * (i + 0.5) + (rnd() - 0.5) * 0.012,
          y + r * h,
          z + (rnd() - 0.5) * 0.03,
          w - 0.022,
          h - 0.004,
          d,
          { turn: (rnd() - 0.5) * 3 },
        )
  }
  const jar = (x, y, z, col, h = 0.2, r = 0.062) =>
    at([x, y, z], () => {
      turned(
        [
          [r * 0.9, 0],
          [r, 0.012],
          [r, h * 0.74],
          [r * 0.8, h * 0.82],
        ],
        12,
        { col, mat: 'gloss' },
      )
      turned(
        [
          [r * 0.86, h * 0.8],
          [r * 0.88, h * 0.98],
          [r * 0.8, h],
        ],
        12,
        { col: 0xb98a3c, mat: 'metal' },
      )
      disc(r * 0.8, h, 3, { col: 0xc99a48, mat: 'metal' })
      patch(
        steps(6),
        [0, 1],
        (u, v) => {
          const a = Math.PI * (0.95 - 0.9 * u)
          return [(r + 0.002) * Math.cos(a), h * (0.2 + 0.34 * v), (r + 0.002) * Math.sin(a)]
        },
        { col: C.cream, mat: 'paper' },
      )
    })
  const bags = (x0, x1, y, z, n, l, h, d, rows = 1, col = 0xe6dcc4) => {
    const w = (x1 - x0) / n
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < n; i++)
        at(
          [x0 + w * (i + 0.5) + (rnd() - 0.5) * 0.02, y + r * h * 0.86, z + (rnd() - 0.5) * 0.03],
          () => pack(l, h, d, { col: vary(col, 0.05) }),
          90 + (rnd() - 0.5) * 10,
        )
  }

  // ---- Shop ----
  k.on('shop', () => {
    const L = -2.1
    const R = 2.1
    const B = -1.35
    const F = 1.15
    const H = 2.9
    const base = 0.12
    // Pavement and floor
    at([0, 0, 0.19], () => box(4.42, base, 3.5, { r: 0.03, col: C.stone, mat: 'stone' }))
    quad([-1.93, base + 0.004, 1.15], [3.86, 0, 0], [0, 0, -2.35], { col: 0x9a9284, mat: 'stone' })
    const wall = { mat: 'stone' }
    const band = 1.08
    // Left wall with a window. Outside face, then the inside faces of the opening.
    const wy0 = 1.22
    const wy1 = 2.12
    const wz0 = -0.62
    const wz1 = 0.42
    const span = (a, b, list) => [0, ...list.map(x => (x - a) / (b - a)), 1]
    quad([L, base, B], [0, 0, F - B], [0, band - base, 0], { ...wall, col: C.green })
    patch(
      span(B, F, [wz0, wz1]),
      span(band, H, [wy0, wy1]),
      (u, v) => [L, mix(band, H, v), mix(B, F, u)],
      { ...wall, col: 0xa79e8e, skip: (i, j) => i === 1 && j === 1 },
    )
    quad([L, wy0, wz1], [0.17, 0, 0], [0, wy1 - wy0, 0], {
      ...wall,
      col: C.plaster,
      normal: () => [0, 0, -1],
      thin: true,
    })
    quad([L + 0.17, wy0, wz0], [-0.17, 0, 0], [0, wy1 - wy0, 0], {
      ...wall,
      col: C.plaster,
      normal: () => [0, 0, 1],
      thin: true,
    })
    quad([L, wy0, wz1], [0.17, 0, 0], [0, 0, wz0 - wz1], { ...wall, col: C.plaster })
    quad([L, wy1, wz0], [0.17, 0, 0], [0, 0, wz1 - wz0], { ...wall, col: C.plaster })
    // Window frame, sill and bars
    const frame = (z0, z1, y0, y1) =>
      at([L + 0.035, y0, (z0 + z1) / 2], () =>
        box(0.06, y1 - y0, z1 - z0, { r: 0.008, col: C.deep, mat: 'metal', faces: 'xXYyzZ' }),
      )
    frame(wz0, wz0 + 0.055, wy0, wy1)
    frame(wz1 - 0.055, wz1, wy0, wy1)
    frame(wz0, wz1, wy0, wy0 + 0.055)
    frame(wz0, wz1, wy1 - 0.055, wy1)
    for (const n of [1, 2, 3]) frame(wz0, wz1, wy0 + n * 0.225 - 0.011, wy0 + n * 0.225 + 0.011)
    for (const n of [1, 2]) frame(wz0 + n * 0.347 - 0.013, wz0 + n * 0.347 + 0.013, wy0, wy1)
    at([L - 0.03, wy0 - 0.06, (wz0 + wz1) / 2], () =>
      box(0.16, 0.06, 1.2, { r: 0.012, col: C.stone, mat: 'stone', faces: 'xXYyzZ' }),
    )
    // Inside of the left wall
    const inside = 0xcdbd9b
    const lx = L + 0.17
    patch(
      span(F, B, [wz1, wz0]),
      span(base, H, [wy0, wy1]),
      (u, v) => [lx, mix(base, H, v), mix(F, B, u)],
      { ...wall, col: inside, fine: 0.6, skip: (i, j) => i === 1 && j === 1 },
    )
    // Piers beside the opening, painted like the wall
    const pier = (x0, x1, turnIn) => {
      quad([x0, base, F], [x1 - x0, 0, 0], [0, band - base, 0], { ...wall, col: C.green })
      quad([x0, band, F], [x1 - x0, 0, 0], [0, H - band, 0], { ...wall, col: C.plaster })
      const x = turnIn > 0 ? x1 : x0
      quad([x, base, turnIn > 0 ? F : F - 0.2], [0, 0, -0.2 * turnIn], [0, band - base, 0], {
        ...wall,
        col: C.green,
      })
      quad([x, band, turnIn > 0 ? F : F - 0.2], [0, 0, -0.2 * turnIn], [0, H - band, 0], {
        ...wall,
        col: C.plaster,
      })
    }
    pier(L, L + 0.34, 1)
    pier(R - 0.22, R, -1)
    // Right wall, both sides, and the back
    quad([R, base, F], [0, 0, B - F], [0, band - base, 0], { ...wall, col: C.green })
    quad([R, band, F], [0, 0, B - F], [0, H - band, 0], { ...wall, col: C.plaster })
    quad([R - 0.17, base, B], [0, 0, F - B], [0, H - base, 0], { ...wall, col: inside })
    quad([L, base, -0.84], [R - L, 0, 0], [0, H - base, 0], { ...wall, col: inside })
    quad([R, base, B], [L - R, 0, 0], [0, band - base, 0], { ...wall, col: C.green, fine: 0.4 })
    quad([R, band, B], [L - R, 0, 0], [0, H - band, 0], { ...wall, col: C.plaster, fine: 0.4 })
    // Ceiling, beam over the opening and two warm lamps
    quad([L, 2.76, B], [R - L, 0, 0], [0, 0, F - B], { ...wall, col: 0xcfc2a6, fine: 0.4 })
    at([0, 2.56, F - 0.1], () =>
      box(R - L - 0.02, 0.34, 0.2, { r: 0.01, col: C.plaster, mat: 'stone', faces: 'yZz' }),
    )
    for (const z of [-0.05, 0.6])
      at([0, 2.7, z], () =>
        box(3.2, 0.06, 0.1, { r: 0, col: 0xfff0d8, mat: 'light', faces: 'yzZxX' }),
      )
    // Roof: ledge, raised edge and a sunken deck
    at([0, H, -0.1], () =>
      box(4.52, 0.17, 2.82, { r: 0.02, col: C.stone, mat: 'stone', faces: 'xXyYzZ' }),
    )
    const top = H + 0.17
    const ph = 0.3
    const pw = 0.17
    const RW = 4.32
    const RD = 2.62
    for (const [x, z, w, d, f] of [
      [0, RD / 2 - pw / 2, RW, pw, 'xXYzZ'],
      [0, -RD / 2 + pw / 2, RW, pw, 'xXYzZ'],
      [-RW / 2 + pw / 2, 0, pw, RD - 2 * pw, 'xXY'],
      [RW / 2 - pw / 2, 0, pw, RD - 2 * pw, 'xXY'],
    ])
      at([x, top, z - 0.1], () => box(w, ph, d, { r: 0.02, col: 0xb0a99b, mat: 'stone', faces: f }))
    quad([-RW / 2 + pw, top + 0.03, RD / 2 - pw - 0.1], [RW - 2 * pw, 0, 0], [0, 0, -RD + 2 * pw], {
      col: C.dark,
      mat: 'stone',
    })
    // Awning: eleven stripes, a rounded slope and a scalloped edge
    const ax0 = -2.02
    const ax1 = 2.2
    const n = 11
    const aw = (ax1 - ax0) / n
    const y0 = 2.87
    const z0 = 1.17
    const y1 = 2.4
    const z1 = 1.98
    const slope = v => [
      mix(y0, y1, v) + 0.05 * Math.sin(Math.PI * v) - 0.03 * v * v,
      mix(z0, z1, v) + 0.03 * Math.sin(Math.PI * v),
    ]
    for (let i = 0; i < n; i++) {
      const x = ax0 + aw * i
      const col = i % 2 ? C.cream : C.green
      const sag = u => 0.012 * Math.sin(Math.PI * u)
      patch(
        steps(10),
        steps(7),
        (u, v) => {
          const [y, z] = slope(1 - v)
          return [x + aw * u, y - sag(u) * (1 - v), z]
        },
        { col, mat: 'cloth', thin: true },
      )
      patch(
        steps(3),
        steps(5),
        (u, v) => {
          const [y, z] = slope(v)
          return [x + aw * u, y - sag(u) * v - 0.012, z - 0.004]
        },
        { col: i % 2 ? 0xb9ae97 : C.deep, mat: 'cloth', thin: true, fine: 0.35 },
      )
      const drop = u => 0.1 + 0.13 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2))
      const [ye, ze] = slope(1)
      patch(
        steps(10),
        [0, 0.5, 1],
        (u, v) => [x + aw * u, ye - sag(u) - drop(u) * (1 - v), ze + 0.03 * (1 - v)],
        { col, mat: 'cloth', thin: true },
      )
      patch(
        steps(10),
        [0, 1],
        (u, v) => [x + aw * (1 - u), ye - sag(u) - drop(u) * (1 - v), ze + 0.03 * (1 - v) - 0.008],
        { col, mat: 'cloth', thin: true, fine: 0.4 },
      )
    }
    for (const x of [ax0 + 0.05, ax1 - 0.05]) {
      rod([x, 1.86, 1.16], [x, 2.33, 1.92], 0.02, { col: C.steel, mat: 'metal' })
      at([x, 1.8, 1.16], () => box(0.07, 0.14, 0.03, { r: 0.006, col: C.steel, mat: 'metal' }))
    }
    rod([ax0, 2.335, 1.93], [ax1, 2.335, 1.93], 0.02, { col: C.steel, mat: 'metal' })

    // ---- Shelves along the back wall ----
    const post = (x, z, h = 1.95) =>
      at([x, base, z], () => box(0.045, h, 0.045, { r: 0.006, col: C.steel, mat: 'metal' }))
    const board = (x0, x1, z0, z1, y) =>
      at([(x0 + x1) / 2, y - 0.035, (z0 + z1) / 2], () =>
        box(x1 - x0, 0.035, z1 - z0, { r: 0.006, col: 0x33493f, mat: 'metal', faces: 'xXyYzZ' }),
      )
    const bx = [-1.86, -0.62, 0.36, 1.3]
    const levels = [0.4, 0.86, 1.3, 1.72]
    const bz0 = -0.8
    const bz1 = -0.26
    const bz = (bz0 + bz1) / 2
    for (const x of bx) {
      post(x, bz1)
      post(x, bz0 + 0.03)
    }
    for (let b = 0; b < 3; b++)
      for (const y of levels) board(bx[b] - 0.02, bx[b + 1] + 0.02, bz0, bz1 + 0.02, y)
    const [a0, a1, a2, a3] = bx.map(x => x + 0.04)
    const [l0, l1, l2, l3] = levels
    shelfCartons(a0, a1 - 0.08, l0, bz, 0.31, 0.44, 3)
    shelfCartons(a0, a1 - 0.08, l1, bz, 0.33, 0.44, 4)
    shelfCartons(a0, a1 - 0.1, l2, bz, 0.3, 0.44, 4)
    bags(a0, a1 - 0.08, l3, bz, 4, 0.42, 0.19, 0.27, 2, 0xd9b277)
    shelfCartons(a1, a2 - 0.08, l0, bz, 0.18, 0.44, 3, 2)
    shelfCartons(a1, a2 - 0.08, l1, bz, 0.17, 0.44, 3, 2)
    for (let i = 0; i < 7; i++)
      for (let q = 0; q < 2; q++)
        jar(
          a1 + 0.06 + i * 0.128,
          l2,
          bz1 - 0.08 - q * 0.15,
          i > 4 ? 0xa8321c : 0xb93c1e,
          0.26,
          0.056,
        )
    bags(a1, a2 - 0.08, l3, bz, 3, 0.42, 0.18, 0.28, 2)
    shelfCartons(a2, a3 - 0.08, l0, bz, 0.26, 0.44, 3)
    shelfCartons(a2, a3 - 0.08, l1, bz, 0.17, 0.44, 3, 2)
    for (let i = 0; i < 6; i++) jar(a2 + 0.08 + i * 0.14, l2, bz1 - 0.1, 0x3c7a45, 0.24, 0.06)
    shelfCartons(a2, a3 - 0.1, l3, bz, 0.2, 0.4, 4, 2)
    // ---- Shelves along the right wall ----
    const rx0 = 1.44
    const rx1 = 1.92
    const rz = [-0.8, -0.1, 0.6]
    const rl = [0.86, 1.3, 1.72]
    for (const z of rz) {
      post(rx0, z)
      post(rx1 - 0.03, z)
    }
    for (let b = 0; b < 2; b++)
      for (const y of [0.4, ...rl]) board(rx0 - 0.02, rx1, rz[b] - 0.02, rz[b + 1] + 0.02, y)
    const side = (z0, z1, y, n, h, rows, f) => {
      const w = (z1 - z0) / n
      for (let r = 0; r < rows; r++)
        for (let i = 0; i < n; i++) f((rx0 + rx1) / 2, y + r * h, z0 + w * (i + 0.5), w)
    }
    const sack = (h, d) => (x, y, z) =>
      at(
        [x + (rnd() - 0.5) * 0.02, y, z],
        () => pack(0.44, h * 1.12, d, { col: vary(0xe9dfc9, 0.05) }),
        (rnd() - 0.5) * 8,
      )
    const boxed = h => (x, y, z, w) => carton(x, y, z, 0.42, h - 0.004, w - 0.02)
    side(rz[0] + 0.04, rz[1] - 0.02, 0.86, 2, 0.17, 2, boxed(0.17))
    side(rz[1] + 0.04, rz[2] - 0.02, 0.86, 2, 0.17, 2, sack(0.17, 0.28))
    side(rz[0] + 0.04, rz[1] - 0.02, 1.3, 2, 0.17, 2, boxed(0.17))
    side(rz[1] + 0.04, rz[2] - 0.02, 1.3, 2, 0.17, 2, sack(0.17, 0.28))
    side(rz[0] + 0.04, rz[1] - 0.02, 1.72, 2, 0.22, 2, boxed(0.22))
    side(rz[1] + 0.04, rz[2] - 0.02, 1.72, 2, 0.18, 2, sack(0.18, 0.28))

    // ---- Stock on the floor. The last carton is the one a delivery note can miss. ----
    const f = base + 0.004
    carton(1.5, f, 0.7, 0.5, 0.46, 0.5, { turn: 2 })
    carton(1.5, f + 0.46, 0.7, 0.5, 0.42, 0.5, { turn: -3 })
    carton(1.52, f + 0.88, 0.68, 0.46, 0.4, 0.46, { turn: 4 })
    carton(1.47, f, 0.1, 0.5, 0.5, 0.52, { turn: -2 })
    carton(1.45, f + 0.5, 0.12, 0.48, 0.46, 0.5, { turn: 3 })
    carton(0.9, f, 0.3, 0.56, 0.46, 0.5, { turn: 5 })
    carton(0.9, f + 0.46, 0.28, 0.58, 0.42, 0.5, { turn: -2 })
    carton(0.38, f, 0.22, 0.42, 0.36, 0.44, { turn: -6 })
    carton(0.4, f + 0.36, 0.2, 0.36, 0.3, 0.4, { turn: 4 })
    carton(1.02, f, 0.92, 0.56, 0.52, 0.5, { turn: -7, big: true })
    k.on('spare', () =>
      carton(1.0, f + 0.525, 0.9, 0.42, 0.4, 0.4, { turn: 9, big: true, part: 'spare' }),
    )
    // Stool
    at(
      [-0.18, f, 1.02],
      () => {
        turned(
          [
            [0.19, 0.5],
            [0.215, 0.515],
            [0.215, 0.55],
            [0.2, 0.565],
          ],
          18,
          { col: C.wood, mat: 'wood' },
        )
        disc(0.2, 0.565, 5, { col: C.oak, mat: 'wood' })
        for (const a of [45, 135, 225, 315]) {
          const c = Math.cos((a * Math.PI) / 180)
          const s = Math.sin((a * Math.PI) / 180)
          tube(
            [
              [0.21 * c, 0, 0.21 * s],
              [0.13 * c, 0.51, 0.13 * s],
            ],
            0.024,
            8,
            { col: C.wood, mat: 'wood' },
          )
        }
        for (const [a, b] of [
          [45, 135],
          [135, 225],
          [225, 315],
          [315, 405],
        ]) {
          const p = x => [
            0.178 * Math.cos((x * Math.PI) / 180),
            0.2,
            0.178 * Math.sin((x * Math.PI) / 180),
          ]
          tube([p(a), p(b)], 0.014, 6, { col: C.wood, mat: 'wood' })
        }
      },
      12,
    )
    // Crates of tomatoes and plantains
    const crate = (x, z, turn, fill) =>
      at(
        [x, f, z],
        () => {
          const w = 0.72
          const d = 0.5
          const h = 0.36
          for (const [a, b] of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
          ])
            at([a * (w / 2 - 0.03), 0, b * (d / 2 - 0.03)], () =>
              box(0.045, h, 0.045, { r: 0.004, col: vary(0x7d4e2a), mat: 'wood' }),
            )
          for (const y of [0.02, 0.135, 0.25])
            for (const s of [1, -1]) {
              at([0, y, s * (d / 2)], () =>
                box(w, 0.095, 0.018, {
                  r: 0.004,
                  col: vary(0xa06c3b, 0.14),
                  mat: 'wood',
                  faces: 'xXyYzZ',
                }),
              )
              at([s * (w / 2), y, 0], () =>
                box(0.018, 0.095, d, {
                  r: 0.004,
                  col: vary(0xa06c3b, 0.14),
                  mat: 'wood',
                  faces: 'xXyYzZ',
                }),
              )
            }
          quad([-w / 2, 0.2, d / 2], [w, 0, 0], [0, 0, -d], {
            col: 0x2c1b0e,
            mat: 'wood',
            fine: 0.3,
          })
          fill()
        },
        turn,
      )
    crate(-1.42, 1.5, 3, () => {
      const spots = []
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 3; j++) spots.push([-0.27 + i * 0.135, 0.27, -0.15 + j * 0.15])
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 2; j++) spots.push([-0.2 + i * 0.135, 0.37, -0.08 + j * 0.15])
      spots.push([-0.06, 0.455, 0], [0.08, 0.45, 0.02])
      for (const [x, y, z] of spots)
        at(
          [x + (rnd() - 0.5) * 0.02, y + (rnd() - 0.5) * 0.02, z + (rnd() - 0.5) * 0.02],
          () => {
            ball(0.078 + rnd() * 0.01, 12, 7, {
              col: vary(0xc42a17, 0.12),
              mat: 'gloss',
              squash: 0.86,
            })
            turned(
              [
                [0.022, 0.06],
                [0.012, 0.072],
                [0.001, 0.08],
              ],
              5,
              { col: 0x3f6b2c, mat: 'leaf' },
            )
          },
          rnd() * 360,
          (rnd() - 0.5) * 50,
          (rnd() - 0.5) * 50,
        )
    })
    crate(-0.67, 1.5, -2, () => {
      for (let i = 0; i < 13; i++) {
        const y = 0.27 + (i % 3) * 0.075 + (i > 8 ? 0.06 : 0)
        const z = -0.17 + (i % 5) * 0.085
        const x = -0.12 + (i % 4) * 0.08
        const b = 0.05 + rnd() * 0.03
        at(
          [x, y, z],
          () =>
            tube(
              steps(8).map(t => [(t - 0.5) * 0.42, b * Math.sin(Math.PI * t), 0]),
              t => 0.044 * (1 - Math.abs(2 * t - 1) ** 5) + 0.006,
              7,
              { col: vary(i % 4 === 1 ? 0xa3b23a : 0x6d9a2e, 0.1), mat: 'leaf' },
            ),
          (rnd() - 0.5) * 46,
          (rnd() - 0.5) * 30,
          (rnd() - 0.5) * 24,
        )
      }
    })
    // Plant in a clay pot
    at([-2.02, 0.004, 1.86], () => {
      turned(
        [
          [0.165, 0],
          [0.19, 0.02],
          [0.235, 0.4],
          [0.262, 0.41],
          [0.265, 0.475],
          [0.235, 0.48],
          [0.225, 0.42],
        ],
        22,
        { col: C.clay, mat: 'stone' },
      )
      disc(0.228, 0.425, 5, { col: 0x2f2117, mat: 'stone', fine: 0.6 })
      for (let i = 0; i < 25; i++) {
        // Inner leaves stand up. Outer leaves arch over.
        const ring = i < 7 ? 0 : i < 16 ? 1 : 2
        const turn = i * 137.5 + rnd() * 14
        const L = [0.62, 0.74, 0.7][ring] * (0.88 + rnd() * 0.24)
        const W = 0.1 + rnd() * 0.03
        const col = vary([0x5aa24c, 0x3b8a41, 0x2a7038][ring], 0.12)
        const a0 = (([82, 68, 46][ring] + rnd() * 8) * Math.PI) / 180
        const bend = ([52, 92, 100][ring] * Math.PI) / 180
        const spine = t => [
          (L * (Math.sin(a0) - Math.sin(a0 - bend * t))) / bend + 0.02,
          0.43 + (L * (Math.cos(a0 - bend * t) - Math.cos(a0))) / bend,
        ]
        const leaf = (u, t) => {
          const [x, y] = spine(t)
          const w =
            W *
            Math.sin(Math.PI * Math.min(1, 0.06 + 0.94 * t ** 0.72)) ** 0.85 *
            (t > 0.985 ? 0 : 1) *
            (2 * u - 1)
          return [x, y + Math.abs(2 * u - 1) * W * 0.42 * Math.sin(Math.PI * t), w]
        }
        at(
          [0, 0, 0],
          () => {
            patch([0, 0.25, 0.5, 0.75, 1], steps(8), (u, t) => leaf(u, t), {
              col,
              mat: 'leaf',
              thin: true,
            })
            patch([0, 0.5, 1], steps(6), (u, t) => add(leaf(1 - u, t), [0, -0.004, 0]), {
              col: vary(col, 0.04),
              mat: 'leaf',
              thin: true,
              fine: 0.6,
            })
            tube(
              steps(3).map(t => {
                const [x, y] = spine(t * 0.35)
                return [x, y - 0.008, 0]
              }),
              0.009,
              5,
              { col: 0x4d7a37, mat: 'leaf', fine: 0.5 },
            )
          },
          turn,
        )
      }
    })
  })

  // ---- Supplier's boxes, with the invoice leaning on the larger one ----
  k.on('boxes', () =>
    at(tiles.boxes.at, () => {
      const parcel = (x, z, w, h, d) =>
        at([x, 0.004, z], () => {
          const col = vary(0xc69765, 0.03)
          box(w, h, d, { r: 0.02, col, mat: 'card' })
          const t = 0.15
          const e = 0.004
          quad([-w / 2 + 0.01, h + e, t / 2], [w - 0.02, 0, 0], [0, 0, -t], {
            col: 0xe5cfaa,
            mat: 'gloss',
          })
          quad([-w / 2 - e, h - 0.3, -t / 2], [0, 0, t], [0, 0.292, 0], {
            col: 0xe5cfaa,
            mat: 'gloss',
          })
          quad([w / 2 + e, h - 0.3, t / 2], [0, 0, -t], [0, 0.292, 0], {
            col: 0xe5cfaa,
            mat: 'gloss',
          })
          quad([-w / 2 + 0.02, h + e / 2, 0.004], [w - 0.04, 0, 0], [0, 0, -0.008], {
            col: 0x7a5128,
            mat: 'card',
          })
        })
      parcel(-0.22, -0.42, 1.28, 0.98, 0.92)
      parcel(0.5, 0.52, 0.86, 0.6, 0.68)
      at(
        [-0.62, 0.004, 0.3],
        () => {
          quad([-0.31, 0.0, 0.17], [0.62, 0, 0], [0, 0.8, -0.17], {
            col: C.paper,
            mat: 'paper',
            tex: 'invoice',
            thin: true,
            fine: 1.4,
          })
          quad([0.31, 0, 0.165], [-0.62, 0, 0], [0, 0.8, -0.17], {
            col: C.paper,
            mat: 'paper',
            thin: true,
            fine: 0.5,
          })
        },
        -12,
      )
    }),
  )

  // ---- Lender. The portico faces the shop. ----
  k.on('bank', () =>
    at(
      add(tiles.bank.at, [0.1, 0.004, 0]),
      () => {
        const s = { col: C.white, mat: 'plain' }
        // Local z points out of the front door.
        at([0, 0, 0.02], () => box(1.72, 0.1, 1.98, { r: 0.014, ...s }))
        at([0, 0.1, 0], () => box(1.6, 0.1, 1.8, { r: 0.014, ...s }))
        at([0, 0.2, -0.02], () => box(1.5, 0.07, 1.66, { r: 0.012, ...s }))
        at([0, 0.27, -0.2], () => box(1.26, 1.02, 1.2, { r: 0.012, ...s }))
        for (const x of [-0.6, -0.21, 0.21, 0.6])
          at([x, 0.27, 0.62], () => {
            box(0.21, 0.05, 0.21, { r: 0.01, ...s })
            turned(
              [
                [0.088, 0.05],
                [0.096, 0.07],
                [0.084, 0.09],
                [0.08, 0.12],
                [0.072, 0.88],
                [0.08, 0.9],
                [0.09, 0.93],
              ],
              24,
              { ...s, flute: 0.06 },
            )
            at([0, 0.93, 0], () => box(0.21, 0.07, 0.21, { r: 0.01, ...s }))
          })
        at([0, 1.27, 0], () => box(1.5, 0.2, 1.62, { r: 0.014, ...s, faces: 'xXyYzZ' }))
        at([0, 1.47, 0], () => box(1.62, 0.055, 1.74, { r: 0.014, ...s, faces: 'xXyYzZ' }))
        quad([-0.72, 1.285, 0.8135], [1.44, 0, 0], [0, 0.17, 0], { ...s, tex: 'sign', fine: 1.2 })
        // Gable ends, green roof and trim
        const e = 1.525
        const p = 0.46
        const w = 0.79
        const fz = 0.83
        k.on('roof', () => {
          for (const z of [1, -1])
            patch(
              [0, 1],
              [0, 1],
              (u, v) => [
                z * (u - 0.5) * 2 * (w - 0.1) * (1 - v),
                e + 0.03 + (p - 0.1) * v,
                z * (fz - 0.07),
              ],
              {
                col: C.sage,
                mat: 'plain',
                normal: () => [0, 0, z],
                part: 'roof',
                fine: z > 0 ? 1 : 0.3,
              },
            )
          const a = (Math.atan2(p + 0.035, w + 0.05) * 180) / Math.PI
          const l = Math.sqrt((p + 0.035) ** 2 + (w + 0.05) ** 2)
          for (const s of [1, -1])
            at(
              [(s * (w + 0.05)) / 2, e + (p + 0.035) / 2 - 0.01, 0],
              () => {
                box(l + 0.02, 0.045, 1.78, {
                  r: 0.01,
                  col: C.sage,
                  mat: 'plain',
                  part: 'roof',
                  faces: 'xXyYzZ',
                })
              },
              0,
              0,
              -s * a,
            )
          at([0, e + p + 0.035, 0], () =>
            box(0.07, 0.03, 1.78, { r: 0.012, col: C.sage, mat: 'plain', part: 'roof' }),
          )
        })
        for (const z of [fz - 0.045, -fz + 0.045])
          for (const x of [1, -1]) {
            const a = (Math.atan2(p, w) * 180) / Math.PI
            const l = Math.sqrt(p * p + w * w)
            at(
              [(x * w) / 2, e + p / 2 - 0.045, z],
              () => box(l, 0.06, 0.09, { r: 0.01, ...s, faces: 'xXyYzZ' }),
              0,
              0,
              -x * a,
            )
          }
        at([0, e - 0.005, fz - 0.045], () => box(1.6, 0.05, 0.09, { r: 0.01, ...s }))
        // Door and windows
        const z = 0.402
        quad([-0.24, 0.27, z], [0.48, 0, 0], [0, 0.78, 0], { col: 0xd8d3c3, mat: 'plain' })
        at([0, 1.05, 0.42], () => box(0.54, 0.06, 0.06, { r: 0.01, ...s }))
        for (const x of [-1, 1])
          at([x * 0.1, 0.27, 0.405], () => {
            box(0.19, 0.72, 0.03, { r: 0.008, col: 0x1c6b45, mat: 'gloss' })
            for (const y of [0.06, 0.29, 0.52])
              at([0, y, 0.03], () =>
                box(0.13, 0.17, 0.012, { r: 0.006, col: 0x237a50, mat: 'gloss' }),
              )
            at([-x * 0.065, 0.36, 0.032], () => ball(0.014, 8, 5, { col: 0xd9b45a, mat: 'metal' }))
          })
        for (const s1 of [1, -1])
          for (const zz of [-0.52, 0.06])
            at([s1 * 0.632, 0.5, zz], () => {
              box(0.03, 0.6, 0.3, { r: 0.008, ...s, faces: 'xXyYzZ' })
              at([s1 * 0.012, 0.05, 0], () =>
                box(0.03, 0.5, 0.2, { r: 0.004, col: 0x1a4a37, mat: 'gloss' }),
              )
              at([s1 * 0.018, 0.05, 0], () => box(0.03, 0.5, 0.018, { r: 0.003, ...s }))
              at([s1 * 0.018, 0.28, 0], () => box(0.03, 0.018, 0.2, { r: 0.003, ...s }))
              at([s1 * 0.02, -0.05, 0], () => box(0.08, 0.045, 0.36, { r: 0.008, ...s }))
            })
      },
      -90,
    ),
  )

  // ---- Receipt with a tick ----
  k.on('receipt', () =>
    at(
      add(tiles.receipt.at, [0.02, 0.0, -0.05]),
      () => {
        // One curve seen from the side: it flares at the foot, leans back and curls over at the top.
        const pts = [
          [0.72, 0.03],
          [0.5, 0.13],
          [0.32, 0.36],
          [0.19, 0.68],
          [0.06, 1.02],
          [-0.08, 1.32],
          [-0.24, 1.53],
          [-0.43, 1.6],
          [-0.6, 1.5],
          [-0.63, 1.33],
        ]
        const curve = t => {
          const n = pts.length - 1
          const x = Math.min(n - 1e-6, Math.max(0, t * n))
          const i = Math.floor(x)
          const f = x - i
          const g = j => pts[Math.min(n, Math.max(0, j))]
          const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]
          return [0, 1].map(
            q =>
              0.5 *
              (2 * b[q] +
                (c[q] - a[q]) * f +
                (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f +
                (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f),
          )
        }
        const W = 0.62
        const T = 0.038
        const out = t => {
          const a = curve(Math.max(0, t - 0.01))
          const b = curve(Math.min(1, t + 0.01))
          const d = [b[0] - a[0], b[1] - a[1]]
          const l = Math.sqrt(d[0] * d[0] + d[1] * d[1]) || 1
          return [0, -d[0] / l, d[1] / l]
        }
        const sheet = (x, t, lift = 0) => {
          const [z, y] = curve(t)
          const n = out(t)
          return add([x * W, y, z], n, lift)
        }
        const paper = { col: 0xf4f1e8, mat: 'paper' }
        const teeth = 18
        const us = steps(teeth)
        const vs = [0, 0.06, ...steps(26).slice(2)]
        const zig = (v, i) => (v < 0.03 ? (i % 2 ? 0 : 0.045) : v)
        patch(us, vs, (u, v, i) => sheet(2 * u - 1, zig(v, i)), paper)
        patch(us, vs, (u, v, i) => sheet(1 - 2 * u, zig(v, i), -T), { ...paper, fine: 0.6 })
        for (const s of [1, -1])
          patch([0, 1], vs, (u, v, i, j) => sheet(s, zig(v, 0), s > 0 ? -T * u : -T * (1 - u)), {
            ...paper,
            normal: () => [s, 0, 0],
          })
        patch(us, [0, 1], (u, v, i) => sheet(2 * u - 1, zig(0, i), -T * (1 - v)), {
          ...paper,
          normal: () => [0, -0.4, 1],
        })
        patch(us, [0, 1], (u, v) => sheet(2 * u - 1, 1, -T * v), {
          ...paper,
          normal: () => [0, -1, 0],
        })
        // Printed lines
        const bar = (t, x0, x1) =>
          patch(
            steps(2),
            steps(3),
            (u, v) => sheet(mix(x0, x1, u), t + 0.013 * (2 * v - 1), 0.011),
            { col: 0xb4c1b4, mat: 'paper', thin: true },
          )
        bar(0.62, -0.62, 0.6)
        bar(0.54, -0.62, 0.6)
        bar(0.46, -0.62, 0.38)
        bar(0.38, -0.62, 0.05)
        // The tick: two arms, each a rounded bar following the paper
        const arm = (p, q, pad0, pad1) => {
          const prof = steps(16).map(t => {
            const a = 2 * Math.PI * t
            const c = Math.cos(a)
            const s = Math.sin(a)
            return [
              0.075 * Math.sign(c) * Math.abs(c) ** 0.55,
              0.075 + 0.05 * Math.sign(s) * Math.abs(s) ** 0.55,
            ]
          })
          const d = [q[0] - p[0], q[1] - p[1]]
          const l = Math.sqrt(d[0] * d[0] + d[1] * d[1])
          const dir = [d[0] / l, d[1] / l]
          const nrm = [-dir[1], dir[0]]
          const ys = [0, 0.03, 0.1, 0.5, 0.9, 0.97, 1]
          patch(
            steps(16),
            ys,
            (u, v, i, j) => {
              const m = mix(-pad0, l + pad1, v)
              const sq = j === 0 || j === 6 ? 0.72 : 1
              const [c, h] = prof[i]
              return [
                p[0] + dir[0] * m + nrm[0] * c * sq,
                p[1] + dir[1] * m + nrm[1] * c * sq,
                mix(0.075, h, sq),
              ]
            },
            { col: C.lime, mat: 'gloss', part: 'tick' },
          )
          for (const [m, s] of [
            [-pad0, -1],
            [l + pad1, 1],
          ])
            patch(
              steps(16),
              [0, 1],
              (u, v, i) => {
                const [c, h] = prof[i]
                const w = s > 0 ? 1 - v : v
                return [
                  p[0] + dir[0] * m + nrm[0] * c * 0.72 * w,
                  p[1] + dir[1] * m + nrm[1] * c * 0.72 * w,
                  mix(0.075, mix(0.075, h, 0.72), w),
                ]
              },
              {
                col: C.lime,
                mat: 'gloss',
                part: 'tick',
                normal: () => [dir[0] * s, dir[1] * s, 0],
              },
            )
        }
        k.on('tick', () => {
          const [z, y] = curve(0.3)
          const n = out(0.3)
          at(
            [0.24, y, z],
            () => {
              arm([-0.21, 0.02], [-0.06, -0.15], 0.05, 0.05)
              arm([-0.06, -0.15], [0.27, 0.22], 0.05, 0.05)
            },
            0,
            (-Math.asin(n[1]) * 180) / Math.PI,
          )
        })
      },
      -24,
    ),
  )

  // ---- Desk calendar for the repayment dates ----
  k.on('calendar', () =>
    at(
      add(tiles.calendar.at, [0, 0.004, 0]),
      () => {
        const w = 1.12
        const h = 0.98
        const lean = 0.32
        at([0, 0, 0.05], () => box(1.2, 0.07, 0.86, { r: 0.025, col: C.green, mat: 'plain' }))
        const face = (z, s) => {
          const o = [(-s * w) / 2, 0.09, z + s * lean]
          const u = [s * w, 0, 0]
          const v = [0, h - 0.02, -s * lean]
          return [o, u, v]
        }
        const [o, u, v] = face(0.05, 1)
        const n = unit(cross(u, v))
        // Board, page block and the printed page
        const slab = (inset, lift, t, col, mat, extra = {}) => {
          const a = add(add(add(o, u, inset), v, inset * 0.8), n, lift)
          const du = u.map(x => x * (1 - 2 * inset))
          const dv = v.map(x => x * (1 - inset * 1.6))
          quad(add(a, n, t), du, dv, { col, mat, ...extra })
          quad(
            a,
            du,
            n.map(x => x * t),
            { col, mat },
          )
          quad(
            add(a, du),
            dv,
            n.map(x => x * t),
            { col, mat },
          )
          quad(
            add(a, dv),
            n.map(x => x * t),
            du,
            { col, mat },
          )
          quad(
            a,
            n.map(x => x * t),
            dv,
            { col, mat },
          )
        }
        slab(0, -0.03, 0.03, C.green, 'plain')
        slab(0.035, 0, 0.035, 0xe9e4d6, 'paper')
        slab(0.04, 0.0355, 0.004, C.paper, 'paper', { tex: 'day', fine: 1.3 })
        const [bo, bu, bv] = face(0.05, -1)
        quad(add(bo, [0, 0, 0]), bu, bv, { col: C.green, mat: 'plain', fine: 0.5 })
        for (const x of [-0.4, -0.24, -0.08, 0.08, 0.24, 0.4])
          tube(
            steps(14).map(t => {
              const a = t * 2 * Math.PI * 0.86 - 0.5
              return [x, 1.05 + 0.062 * Math.sin(a), 0.05 + 0.062 * Math.cos(a)]
            }),
            0.0125,
            7,
            { col: 0xd6c27a, mat: 'metal' },
          )
      },
      -31,
    ),
  )
  // Tops of the glass tiles. They receive light and shadow in the light map. scene.mjs draws the glass itself.
  k.on('glass', () => {
    for (const [id, t] of Object.entries(tiles))
      at(t.at, () =>
        quad([-t.w / 2, 0, t.d / 2], [t.w, 0, 0], [0, 0, -t.d], {
          part: id,
          hide: true,
          col: 0x0f4a30,
          fine: 0.55,
        }),
      )
  })
  return k.patches
}
