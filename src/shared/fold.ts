// Crease fold engine. Pure geometry shared by the client, the server (which replays and checks every
// solution) and the puzzle tools. A sheet is a stack of flat facets. Every fold line belongs to one
// lattice family (x = c, y = c, x + y = c, x - y = c with integer c), so every vertex lands on the
// half-integer lattice and the visible pattern is constant on each of the four triangles that the two
// diagonals cut out of every unit square. That makes comparing two folded shapes exact.

export type Pt = readonly [number, number]
/** Affine map [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f (canvas order). */
export type Mat = readonly [number, number, number, number, number, number]
export type Facet = {
  readonly pts: readonly Pt[]
  /** Stacking order; higher is on top. Facets that share a layer never overlap. */
  readonly layer: number
  /** True when the front (coloured) side faces the viewer. */
  readonly up: boolean
  /** Maps original sheet coordinates to where this facet is now. */
  readonly m: Mat
}
export type Sheet = readonly Facet[]
export type Family = 'x' | 'y' | 'd' | 'e'
export type Line = {readonly k: Family; readonly c: number}
/** Fold the part of the sheet where side * (n·p - c) > 0 over the top of the rest. */
export type Fold = {readonly k: Family; readonly c: number; readonly s: 1 | -1}

export const SIZE = 4
/** Region used for signatures: the sheet can travel up to one sheet-width past any edge. */
export const REGION = {x0: -4, y0: -4, n: 12} as const

const ID: Mat = [1, 0, 0, 1, 0, 0]
const NORMAL: Record<Family, Pt> = {x: [1, 0], y: [0, 1], d: [1, 1], e: [1, -1]}
const snap = (v: number): number => Math.round(v * 2) / 2

export function newSheet(): Sheet {
  return [
    {
      pts: [
        [0, 0],
        [SIZE, 0],
        [SIZE, SIZE],
        [0, SIZE],
      ],
      layer: 0,
      up: true,
      m: ID,
    },
  ]
}

export function lineValue(l: Line, p: Pt): number {
  const n = NORMAL[l.k]
  return n[0] * p[0] + n[1] * p[1] - l.c
}

export function reflect(l: Line, p: Pt): Pt {
  const n = NORMAL[l.k]
  const nn = n[0] * n[0] + n[1] * n[1]
  const t = (2 * lineValue(l, p)) / nn
  return [p[0] - t * n[0], p[1] - t * n[1]]
}

/** Reflection across l as an affine map. */
export function reflectMat(l: Line): Mat {
  const o = reflect(l, [0, 0])
  const ex = reflect(l, [1, 0])
  const ey = reflect(l, [0, 1])
  return [ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]]
}

/** a ∘ b: apply b, then a. */
export function mul(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}

export function apply(m: Mat, p: Pt): Pt {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2]
  const a = m[3] / det
  const b = -m[1] / det
  const c = -m[2] / det
  const d = m[0] / det
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]
}

export function area(pts: readonly Pt[]): number {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!
    const q = pts[(i + 1) % pts.length]!
    s += p[0] * q[1] - q[0] * p[1]
  }
  return Math.abs(s) / 2
}

/** Keeps the part of a convex or concave polygon where side * value >= 0 (Sutherland–Hodgman). */
export function clip(pts: readonly Pt[], l: Line, side: 1 | -1): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % pts.length]!
    const fa = side * lineValue(l, a)
    const fb = side * lineValue(l, b)
    if (fa >= 0) out.push(a)
    if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) {
      const t = fa / (fa - fb)
      out.push([snap(a[0] + t * (b[0] - a[0])), snap(a[1] + t * (b[1] - a[1]))])
    }
  }
  return tidy(out)
}

function tidy(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const q = out.at(-1)
    if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p)
  }
  while (
    out.length > 1 &&
    out[0]![0] === out.at(-1)![0] &&
    out[0]![1] === out.at(-1)![1]
  )
    out.pop()
  // drop collinear points
  for (let i = 0; out.length > 2 && i < out.length; ) {
    const a = out[(i + out.length - 1) % out.length]!
    const b = out[i]!
    const c = out[(i + 1) % out.length]!
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (cross === 0) out.splice(i, 1)
    else i++
  }
  return out.length >= 3 && area(out) > 1e-9 ? out : []
}

export type Split = {moving: Facet[]; staying: Facet[]}

/** Splits the sheet by a fold line without moving anything. */
export function split(sheet: Sheet, f: Fold): Split {
  const moving: Facet[] = []
  const staying: Facet[] = []
  for (const fa of sheet) {
    const mv = clip(fa.pts, f, f.s)
    const st = clip(fa.pts, f, f.s === 1 ? -1 : 1)
    if (mv.length) moving.push({...fa, pts: mv})
    if (st.length) staying.push({...fa, pts: st})
  }
  return {moving, staying}
}

/** Returns the folded sheet, or null when the line misses the sheet or one side is empty. */
export function fold(sheet: Sheet, f: Fold): Sheet | null {
  const {moving, staying} = split(sheet, f)
  if (!moving.length || !staying.length) return null
  const top = Math.max(...sheet.map(x => x.layer))
  const r = reflectMat(f)
  const moved = moving.map(fa => ({
    pts: fa.pts.map(p => {
      const q = reflect(f, p)
      return [snap(q[0]), snap(q[1])] as Pt
    }),
    layer: 2 * top + 1 - fa.layer,
    up: !fa.up,
    m: mul(r, fa.m),
  }))
  return renumber([...staying, ...moved])
}

function renumber(facets: Facet[]): Sheet {
  const layers = [...new Set(facets.map(f => f.layer))].sort((a, b) => a - b)
  const idx = new Map(layers.map((l, i) => [l, i]))
  return facets
    .map(f => ({...f, layer: idx.get(f.layer)!}))
    .sort((a, b) => a.layer - b.layer)
}

export function replay(folds: readonly Fold[]): Sheet | null {
  let s: Sheet | null = newSheet()
  for (const f of folds) {
    s = fold(s, f)
    if (!s) return null
  }
  return s
}

export function bbox(sheet: Sheet): [number, number, number, number] {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const f of sheet)
    for (const p of f.pts) {
      x0 = Math.min(x0, p[0])
      y0 = Math.min(y0, p[1])
      x1 = Math.max(x1, p[0])
      y1 = Math.max(y1, p[1])
    }
  return [x0, y0, x1, y1]
}

/** Every fold line that crosses the sheet's bounding box. */
export function candidateLines(sheet: Sheet): Line[] {
  const [x0, y0, x1, y1] = bbox(sheet)
  const out: Line[] = []
  for (let c = Math.ceil(x0) + (Number.isInteger(x0) ? 1 : 0); c < x1; c++)
    out.push({k: 'x', c})
  for (let c = Math.ceil(y0) + (Number.isInteger(y0) ? 1 : 0); c < y1; c++)
    out.push({k: 'y', c})
  for (let c = Math.floor(x0 + y0) + 1; c < x1 + y1; c++) out.push({k: 'd', c})
  for (let c = Math.floor(x0 - y1) + 1; c < x1 - y0; c++) out.push({k: 'e', c})
  return out
}

export function legalFolds(sheet: Sheet): {f: Fold; next: Sheet}[] {
  const out: {f: Fold; next: Sheet}[] = []
  for (const l of candidateLines(sheet))
    for (const s of [1, -1] as const) {
      const f = {k: l.k, c: l.c, s}
      const next = fold(sheet, f)
      if (next && inRegion(next)) out.push({f, next})
    }
  return out
}

export function inRegion(sheet: Sheet): boolean {
  const [x0, y0, x1, y1] = bbox(sheet)
  return (
    x0 >= REGION.x0 &&
    y0 >= REGION.y0 &&
    x1 <= REGION.x0 + REGION.n &&
    y1 <= REGION.y0 + REGION.n
  )
}

export function contains(pts: readonly Pt[], p: Pt): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!
    const b = pts[j]!
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside
  }
  return inside
}

/** 0 = empty, 1 = front, 2 = back. */
export function colorAt(sheet: Sheet, p: Pt): 0 | 1 | 2 {
  for (let i = sheet.length - 1; i >= 0; i--) {
    const f = sheet[i]!
    if (contains(f.pts, p)) return f.up ? 1 : 2
  }
  return 0
}

// Sample points inside the four triangles of a unit square (top, right, bottom, left).
const TRI: readonly Pt[] = [
  [0.5, 0.2],
  [0.8, 0.5],
  [0.5, 0.8],
  [0.2, 0.5],
]

/** Exact visible pattern: one char per triangle over the whole region, row by row. */
export function signature(sheet: Sheet): string {
  const {x0, y0, n} = REGION
  const [bx0, by0, bx1, by1] = bbox(sheet)
  let s = ''
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = x0 + i
      const y = y0 + j
      if (x + 1 <= bx0 || x >= bx1 || y + 1 <= by0 || y >= by1) {
        s += '0000'
        continue
      }
      for (const t of TRI) s += colorAt(sheet, [x + t[0], y + t[1]])
    }
  return s
}

export function coverage(sig: string): {front: number; back: number} {
  let front = 0
  let back = 0
  for (const ch of sig) {
    if (ch === '1') front++
    else if (ch === '2') back++
  }
  return {front: front / 4, back: back / 4}
}

/** Triangle polygons (in sheet coordinates) for drawing a signature. */
export function sigTriangles(sig: string): {pts: Pt[]; color: 1 | 2}[] {
  const {x0, y0, n} = REGION
  const out: {pts: Pt[]; color: 1 | 2}[] = []
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = x0 + i
      const y = y0 + j
      const c: Pt = [x + 0.5, y + 0.5]
      const corners: Pt[] = [
        [x, y],
        [x + 1, y],
        [x + 1, y + 1],
        [x, y + 1],
      ]
      for (let t = 0; t < 4; t++) {
        const ch = sig[(j * n + i) * 4 + t]
        if (ch === '1' || ch === '2')
          out.push({
            pts: [corners[t]!, corners[(t + 1) % 4]!, c],
            color: ch === '1' ? 1 : 2,
          })
      }
    }
  return out
}

export function sigBox(sig: string): [number, number, number, number] | null {
  const {x0, y0, n} = REGION
  let bx0 = Infinity
  let by0 = Infinity
  let bx1 = -Infinity
  let by1 = -Infinity
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      if (sig.slice((j * n + i) * 4, (j * n + i) * 4 + 4) !== '0000') {
        bx0 = Math.min(bx0, x0 + i)
        by0 = Math.min(by0, y0 + j)
        bx1 = Math.max(bx1, x0 + i + 1)
        by1 = Math.max(by1, y0 + j + 1)
      }
  return bx0 === Infinity ? null : [bx0, by0, bx1, by1]
}

export function stateKey(sheet: Sheet): string {
  return sheet
    .map(
      f =>
        `${f.layer}${f.up ? '+' : '-'}${f.pts.map(p => `${p[0]},${p[1]}`).join(' ')}`,
    )
    .sort()
    .join('|')
}

/** Shortest fold count (up to maxDepth) that reproduces the target pattern; null if none, -1 if the budget ran out. */
export function shortest(
  target: string,
  maxDepth: number,
  budget = 400_000,
): number | null {
  if (signature(newSheet()) === target) return 0
  let frontier: Sheet[] = [newSheet()]
  const seen = new Set<number>([hash(stateKey(frontier[0]!))])
  let work = 0
  for (let d = 1; d <= maxDepth; d++) {
    const next: Sheet[] = []
    const last = d === maxDepth
    for (const s of frontier)
      for (const {next: n} of legalFolds(s)) {
        if (++work > budget) return -1
        if (!last) {
          const key = hash(stateKey(n))
          if (seen.has(key)) continue
          seen.add(key)
          next.push(n)
        }
        if (signature(n) === target) return d
      }
    frontier = next
  }
  return null
}

/** 53-bit string hash (cyrb53). */
export function hash(str: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

export const encodeFolds = (folds: readonly Fold[]): string =>
  folds.map(f => `${f.k}${f.c}${f.s === 1 ? '+' : '-'}`).join(' ')

export function decodeFolds(s: string): Fold[] | null {
  if (!s.trim()) return []
  const out: Fold[] = []
  for (const tok of s.trim().split(/\s+/)) {
    const m = /^([xyde])(-?\d{1,2})([+-])$/.exec(tok)
    if (!m) return null
    out.push({k: m[1] as Family, c: Number(m[2]), s: m[3] === '+' ? 1 : -1})
  }
  return out
}

/** Endpoints of the line clipped to a box, for drawing. */
export function lineSegment(
  l: Line,
  box: [number, number, number, number],
): [Pt, Pt] | null {
  const [x0, y0, x1, y1] = box
  const pts: Pt[] = []
  const n = NORMAL[l.k]
  const add = (p: Pt) => {
    if (
      p[0] >= x0 - 1e-9 &&
      p[0] <= x1 + 1e-9 &&
      p[1] >= y0 - 1e-9 &&
      p[1] <= y1 + 1e-9
    )
      pts.push(p)
  }
  if (n[1] !== 0) {
    add([x0, (l.c - n[0] * x0) / n[1]])
    add([x1, (l.c - n[0] * x1) / n[1]])
  }
  if (n[0] !== 0) {
    add([(l.c - n[1] * y0) / n[0], y0])
    add([(l.c - n[1] * y1) / n[0], y1])
  }
  if (pts.length < 2) return null
  let best: [Pt, Pt] = [pts[0]!, pts[1]!]
  let bd = -1
  for (const a of pts)
    for (const b of pts) {
      const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
      if (d > bd) {
        bd = d
        best = [a, b]
      }
    }
  return bd > 1e-9 ? best : null
}

export {NORMAL}
