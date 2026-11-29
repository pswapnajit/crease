// Canvas drawing for Crease: the cutting mat, the folded paper (with textures and creases that stay
// attached to the paper as it moves), the lifting flap while a fold is in progress, and target shapes.
import {BACK, PAPERS} from '../shared/api.ts'
import {
  type Facet,
  type Fold,
  type Line,
  type Mat,
  mul,
  NORMAL,
  type Pt,
  REGION,
  type Sheet,
  SIZE,
  sigTriangles,
} from '../shared/fold.ts'

export type Crease = {a: Pt; b: Pt}
export type Box = [number, number, number, number]

export class Camera {
  s = 60
  ox = 0
  oy = 0
  private ts = 60
  private tox = 0
  private toy = 0

  /** Frame a world box inside the screen rect (CSS pixels). */
  fit(
    box: Box,
    rect: {x: number; y: number; w: number; h: number},
    instant = false,
  ): void {
    const [x0, y0, x1, y1] = box
    const s = Math.min(rect.w / (x1 - x0), rect.h / (y1 - y0))
    this.ts = s
    this.tox = rect.x + rect.w / 2 - s * ((x0 + x1) / 2)
    this.toy = rect.y + rect.h / 2 - s * ((y0 + y1) / 2)
    if (instant) {
      this.s = this.ts
      this.ox = this.tox
      this.oy = this.toy
    }
  }

  /** Eases toward the framed box; returns true while still moving. */
  step(k = 0.16): boolean {
    const d =
      Math.abs(this.ts - this.s) +
      Math.abs(this.tox - this.ox) +
      Math.abs(this.toy - this.oy)
    if (d < 0.05) {
      this.s = this.ts
      this.ox = this.tox
      this.oy = this.toy
      return false
    }
    this.s += (this.ts - this.s) * k
    this.ox += (this.tox - this.ox) * k
    this.oy += (this.toy - this.oy) * k
    return true
  }

  toScreen(p: Pt): Pt {
    return [this.ox + p[0] * this.s, this.oy + p[1] * this.s]
  }

  toWorld(x: number, y: number): Pt {
    return [(x - this.ox) / this.s, (y - this.oy) / this.s]
  }

  mat(): Mat {
    return [this.s, 0, 0, this.s, this.ox, this.oy]
  }
}

/** Scaling by cos(theta) across the fold line: theta = 0 flat, pi = folded over (a reflection). */
export function flapMat(l: Line, theta: number): Mat {
  const n = NORMAL[l.k]
  const len = Math.hypot(n[0], n[1])
  const nx = n[0] / len
  const ny = n[1] / len
  const k = 1 - Math.cos(theta)
  const c = l.c / len
  return [
    1 - k * nx * nx,
    -k * nx * ny,
    -k * nx * ny,
    1 - k * ny * ny,
    k * c * nx,
    k * c * ny,
  ]
}

// ---------------------------------------------------------------- textures

function noiseCanvas(
  size: number,
  base: string,
  fibres: string,
  dots: number,
  seed: number,
): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.fillStyle = base
  g.fillRect(0, 0, size, size)
  let s = seed
  const r = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
  // speckle
  const img = g.getImageData(0, 0, size, size)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (r() - 0.5) * 14
    img.data[i] = Math.max(0, Math.min(255, img.data[i]! + v))
    img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + v))
    img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + v))
  }
  g.putImageData(img, 0, 0)
  // long washi fibres
  g.strokeStyle = fibres
  g.lineCap = 'round'
  for (let i = 0; i < dots; i++) {
    const x = r() * size
    const y = r() * size
    const a = r() * Math.PI * 2
    const l = 6 + r() * 26
    g.lineWidth = 0.4 + r() * 0.9
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo(
      x + Math.cos(a + 0.6) * l * 0.5,
      y + Math.sin(a + 0.6) * l * 0.5,
      x + Math.cos(a) * l,
      y + Math.sin(a) * l,
    )
    g.stroke()
  }
  return c
}

const texCache = new Map<string, HTMLCanvasElement>()
function texture(
  key: string,
  make: () => HTMLCanvasElement,
): HTMLCanvasElement {
  let t = texCache.get(key)
  if (!t) {
    t = make()
    texCache.set(key, t)
  }
  return t
}

export function frontTexture(color: number): HTMLCanvasElement {
  const p = PAPERS[color % PAPERS.length]!
  return texture(`f${color}`, () => {
    const c = noiseCanvas(
      512,
      p.front,
      'rgba(255,255,255,0.10)',
      260,
      11 + color,
    )
    // a faint printed lattice of tiny diamonds, like a patterned origami sheet
    const g = c.getContext('2d')!
    g.fillStyle = 'rgba(255,255,255,0.075)'
    const step = 512 / 8
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const cx = (x + 0.5) * step
        const cy = (y + 0.5) * step
        g.beginPath()
        g.moveTo(cx, cy - 5)
        g.lineTo(cx + 5, cy)
        g.lineTo(cx, cy + 5)
        g.lineTo(cx - 5, cy)
        g.closePath()
        g.fill()
      }
    return c
  })
}

export function backTexture(): HTMLCanvasElement {
  return texture('back', () =>
    noiseCanvas(512, BACK, 'rgba(150,120,80,0.16)', 340, 5),
  )
}

// ---------------------------------------------------------------- mat

export function drawMat(
  g: CanvasRenderingContext2D,
  cam: Camera,
  w: number,
  h: number,
): void {
  g.fillStyle = '#26453a'
  g.fillRect(0, 0, w, h)
  const [wx0, wy0] = cam.toWorld(0, 0)
  const [wx1, wy1] = cam.toWorld(w, h)
  const line = (a: Pt, b: Pt) => {
    const p = cam.toScreen(a)
    const q = cam.toScreen(b)
    g.moveTo(p[0], p[1])
    g.lineTo(q[0], q[1])
  }
  // half units
  g.beginPath()
  for (let x = Math.floor(wx0 * 2) / 2; x <= wx1; x += 0.5)
    if (!Number.isInteger(x)) line([x, wy0], [x, wy1])
  for (let y = Math.floor(wy0 * 2) / 2; y <= wy1; y += 0.5)
    if (!Number.isInteger(y)) line([wx0, y], [wx1, y])
  g.strokeStyle = 'rgba(214,236,222,0.05)'
  g.lineWidth = 1
  g.stroke()
  // 45 degree guides
  g.beginPath()
  const span = wx1 - wx0 + wy1 - wy0
  for (let c = Math.floor(wx0 + wy0); c <= wx1 + wy1; c++)
    line([c - wy0, wy0], [c - wy0 - span, wy0 + span])
  for (let c = Math.floor(wx0 - wy1); c <= wx1 - wy0; c++)
    line([c + wy0, wy0], [c + wy0 + span, wy0 + span])
  g.strokeStyle = 'rgba(214,236,222,0.045)'
  g.stroke()
  // units
  g.beginPath()
  for (let x = Math.floor(wx0); x <= wx1; x++) line([x, wy0], [x, wy1])
  for (let y = Math.floor(wy0); y <= wy1; y++) line([wx0, y], [wx1, y])
  g.strokeStyle = 'rgba(214,236,222,0.13)'
  g.stroke()
  // ruler ticks along the sheet's home square
  g.fillStyle = 'rgba(214,236,222,0.42)'
  g.font = `600 ${Math.max(9, Math.min(12, cam.s * 0.16))}px ui-sans-serif, system-ui, sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'bottom'
  for (let i = 0; i <= SIZE; i++) {
    const p = cam.toScreen([i, -0.08])
    g.fillText(String(i), p[0], p[1])
  }
  g.textAlign = 'right'
  g.textBaseline = 'middle'
  for (let i = 1; i <= SIZE; i++) {
    const p = cam.toScreen([-0.1, i])
    g.fillText(String(i), p[0], p[1])
  }
}

// ---------------------------------------------------------------- paper

export type Flap = {facets: readonly Facet[]; line: Line; theta: number}

function polyPath(
  g: CanvasRenderingContext2D,
  pts: readonly Pt[],
  m: Mat,
): void {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!
    const x = m[0] * p[0] + m[2] * p[1] + m[4]
    const y = m[1] * p[0] + m[3] * p[1] + m[5]
    if (i === 0) g.moveTo(x, y)
    else g.lineTo(x, y)
  }
  g.closePath()
}

type DrawOpts = {
  color: number
  creases: readonly Crease[]
  dpr: number
  glow?: number
}

/** Draws facets in layer order. extra is applied after each facet's own position (used for the flap). */
function drawFacets(
  g: CanvasRenderingContext2D,
  cam: Camera,
  facets: readonly Facet[],
  o: DrawOpts,
  extra: Mat | null,
  flipped: boolean,
  shadow: {blur: number; dy: number; alpha: number},
  shade: number,
): void {
  const view = cam.mat()
  const world = extra ? mul(view, extra) : view
  const order = [...facets].sort((a, b) =>
    flipped ? b.layer - a.layer : a.layer - b.layer,
  )
  // group consecutive facets by layer so seams inside one layer never cast shadows
  const groups: Facet[][] = []
  for (const f of order) {
    const last = groups.at(-1)
    if (last && last[0]!.layer === f.layer) last.push(f)
    else groups.push([f])
  }
  const front = frontTexture(o.color)
  const back = backTexture()
  const paper = PAPERS[o.color % PAPERS.length]!
  for (const group of groups) {
    // shadow pass
    g.save()
    g.beginPath()
    for (const f of group) polyPath(g, f.pts, world)
    g.shadowColor = `rgba(8,22,16,${shadow.alpha})`
    g.shadowBlur = shadow.blur * o.dpr
    g.shadowOffsetY = shadow.dy * o.dpr
    g.fillStyle = '#000'
    g.fill()
    g.restore()
    for (const f of group) {
      const up = flipped ? !f.up : f.up
      g.save()
      g.beginPath()
      polyPath(g, f.pts, world)
      g.clip()
      // paint the sheet's texture through the facet's own transform so it moves with the paper
      const m = mul(world, f.m)
      g.setTransform(m[0], m[1], m[2], m[3], m[4], m[5])
      const tex = up ? front : back
      // the back is seen mirrored; textures are drawn in sheet space so this happens naturally
      g.drawImage(tex, -0.02, -0.02, SIZE + 0.04, SIZE + 0.04)
      // creases: valley line plus a soft highlight
      if (o.creases.length) {
        g.lineCap = 'round'
        const unit = 1 / cam.s
        g.beginPath()
        for (const c of o.creases) {
          g.moveTo(c.a[0], c.a[1])
          g.lineTo(c.b[0], c.b[1])
        }
        g.lineWidth = 1.6 * unit
        g.strokeStyle = up ? 'rgba(0,0,0,0.16)' : 'rgba(90,60,30,0.18)'
        g.stroke()
        g.translate(0.9 * unit, 0.9 * unit)
        g.lineWidth = 1 * unit
        g.strokeStyle = 'rgba(255,255,255,0.22)'
        g.stroke()
      }
      g.setTransform(1, 0, 0, 1, 0, 0)
      if (shade > 0) {
        g.fillStyle = `rgba(10,20,15,${shade})`
        g.fillRect(0, 0, g.canvas.width, g.canvas.height)
      }
      g.restore()
      // paper edge
      g.save()
      g.beginPath()
      polyPath(g, f.pts, world)
      g.lineJoin = 'round'
      g.lineWidth = 1 * o.dpr
      g.strokeStyle = up ? paper.edge : 'rgba(160,135,95,0.85)'
      g.stroke()
      g.restore()
    }
  }
  if (o.glow) {
    g.save()
    g.beginPath()
    for (const f of facets) polyPath(g, f.pts, world)
    g.fillStyle = `rgba(255,236,170,${0.22 * o.glow})`
    g.fill()
    g.restore()
  }
}

export function drawSheet(
  g: CanvasRenderingContext2D,
  cam: Camera,
  sheet: Sheet,
  o: DrawOpts,
): void {
  drawFacets(g, cam, sheet, o, null, false, {blur: 10, dy: 3, alpha: 0.38}, 0)
}

/** The staying part, then the flap lifted to theta. */
export function drawFolding(
  g: CanvasRenderingContext2D,
  cam: Camera,
  staying: readonly Facet[],
  flap: Flap,
  o: DrawOpts,
): void {
  drawFacets(g, cam, staying, o, null, false, {blur: 10, dy: 3, alpha: 0.38}, 0)
  const lift = Math.sin(flap.theta)
  const flipped = Math.cos(flap.theta) < 0
  drawFacets(
    g,
    cam,
    flap.facets,
    o,
    flapMat(flap.line, flap.theta),
    flipped,
    {blur: 10 + lift * 22, dy: 3 + lift * 10, alpha: 0.32 + lift * 0.1},
    lift * 0.16,
  )
}

export function drawFoldLine(
  g: CanvasRenderingContext2D,
  cam: Camera,
  seg: [Pt, Pt],
  dpr: number,
  t: number,
  color = 'rgba(255,248,226,0.95)',
): void {
  const a = cam.toScreen(seg[0])
  const b = cam.toScreen(seg[1])
  g.save()
  g.setLineDash([7 * dpr, 6 * dpr])
  g.lineDashOffset = -t * 0.03
  g.lineCap = 'round'
  g.lineWidth = 3 * dpr
  g.strokeStyle = 'rgba(10,25,18,0.35)'
  g.beginPath()
  g.moveTo(a[0], a[1])
  g.lineTo(b[0], b[1])
  g.stroke()
  g.lineWidth = (color === 'rgba(255,248,226,0.95)' ? 1.6 : 2.4) * dpr
  g.strokeStyle = color
  g.stroke()
  g.restore()
}

// ---------------------------------------------------------------- targets

export type Edge = {a: Pt; b: Pt; outline: boolean}

/** Boundary edges of a signature: outline (paper vs mat) and colour boundaries (front vs back). */
export function sigEdges(sig: string): Edge[] {
  const {x0, y0, n} = REGION
  const at = (i: number, j: number, t: number): string =>
    i < 0 || j < 0 || i >= n || j >= n ? '0' : (sig[(j * n + i) * 4 + t] ?? '0')
  const out: Edge[] = []
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = x0 + i
      const y = y0 + j
      const corners: Pt[] = [
        [x, y],
        [x + 1, y],
        [x + 1, y + 1],
        [x, y + 1],
      ]
      const c: Pt = [x + 0.5, y + 0.5]
      const across: [number, number, number][] = [
        [i, j - 1, 2],
        [i + 1, j, 3],
        [i, j + 1, 0],
        [i - 1, j, 1],
      ]
      for (let t = 0; t < 4; t++) {
        const me = at(i, j, t)
        const [ni, nj, nt] = across[t]!
        const other = at(ni, nj, nt)
        if (me !== other)
          out.push({
            a: corners[t]!,
            b: corners[(t + 1) % 4]!,
            outline: me === '0' || other === '0',
          })
        const nextT = at(i, j, (t + 1) % 4)
        if (me !== nextT)
          out.push({
            a: corners[(t + 1) % 4]!,
            b: c,
            outline: me === '0' || nextT === '0',
          })
      }
    }
  return dedupe(out)
}

function dedupe(edges: Edge[]): Edge[] {
  const seen = new Set<string>()
  const out: Edge[] = []
  for (const e of edges) {
    const k1 = `${e.a[0]},${e.a[1]},${e.b[0]},${e.b[1]}`
    const k2 = `${e.b[0]},${e.b[1]},${e.a[0]},${e.a[1]}`
    if (seen.has(k1) || seen.has(k2)) continue
    seen.add(k1)
    out.push(e)
  }
  return out
}

/** Dashed outline of the target drawn over everything. */
export function drawGhost(
  g: CanvasRenderingContext2D,
  cam: Camera,
  edges: readonly Edge[],
  dpr: number,
  alpha: number,
  gold = 0,
): void {
  if (alpha <= 0) return
  g.save()
  g.lineCap = 'round'
  const stroke = (
    outline: boolean,
    width: number,
    style: string,
    dash: number[],
  ) => {
    g.beginPath()
    for (const e of edges) {
      if (e.outline !== outline) continue
      const a = cam.toScreen(e.a)
      const b = cam.toScreen(e.b)
      g.moveTo(a[0], a[1])
      g.lineTo(b[0], b[1])
    }
    g.setLineDash(dash)
    g.lineWidth = width
    g.strokeStyle = style
    g.stroke()
  }
  const goldMix = (a: number) =>
    gold ? `rgba(255,214,102,${a})` : `rgba(255,250,235,${a})`
  stroke(true, 3.2 * dpr, `rgba(6,18,12,${0.35 * alpha})`, [6 * dpr, 5 * dpr])
  stroke(true, 1.6 * dpr, goldMix(0.92 * alpha), [6 * dpr, 5 * dpr])
  stroke(false, 1.2 * dpr, goldMix(0.5 * alpha), [2 * dpr, 4 * dpr])
  g.restore()
}

/** Flat drawing of a target pattern into a box (CSS px) — used by the target card and thumbnails. */
export function drawTarget(
  g: CanvasRenderingContext2D,
  sig: string,
  color: number,
  box: {x: number; y: number; w: number; h: number},
  frame: Box,
  o: {shadow?: boolean; outline?: string} = {},
): void {
  const [x0, y0, x1, y1] = frame
  const s = Math.min(box.w / (x1 - x0), box.h / (y1 - y0))
  const ox = box.x + box.w / 2 - s * ((x0 + x1) / 2)
  const oy = box.y + box.h / 2 - s * ((y0 + y1) / 2)
  const tri = sigTriangles(sig)
  const paper = PAPERS[color % PAPERS.length]!
  const path = (c: 1 | 2 | 0) => {
    g.beginPath()
    for (const t of tri) {
      if (c && t.color !== c) continue
      for (let i = 0; i < 3; i++) {
        const p = t.pts[i]!
        if (i === 0) g.moveTo(ox + p[0] * s, oy + p[1] * s)
        else g.lineTo(ox + p[0] * s, oy + p[1] * s)
      }
      g.closePath()
    }
  }
  if (o.shadow) {
    g.save()
    path(0)
    g.shadowColor = 'rgba(8,22,16,0.4)'
    g.shadowBlur = 8
    g.shadowOffsetY = 2
    g.fillStyle = '#000'
    g.fill()
    g.restore()
  }
  // fill each colour, then stroke the same path thinly to close hairline seams between triangles
  for (const c of [1, 2] as const) {
    path(c)
    g.fillStyle = c === 1 ? paper.front : BACK
    g.fill()
    g.lineWidth = 0.75
    g.strokeStyle = c === 1 ? paper.front : BACK
    g.stroke()
  }
  if (o.outline) {
    const edges = sigEdges(sig)
    g.beginPath()
    for (const e of edges) {
      g.moveTo(ox + e.a[0] * s, oy + e.a[1] * s)
      g.lineTo(ox + e.b[0] * s, oy + e.b[1] * s)
    }
    g.lineWidth = 1
    g.strokeStyle = o.outline
    g.stroke()
  }
}

export function foldSegment(f: Fold | Line, box: Box): [Pt, Pt] | null {
  // local copy to keep render independent of the import graph order
  const n = NORMAL[f.k]
  const [x0, y0, x1, y1] = box
  const pts: Pt[] = []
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
    add([x0, (f.c - n[0] * x0) / n[1]])
    add([x1, (f.c - n[0] * x1) / n[1]])
  }
  if (n[0] !== 0) {
    add([(f.c - n[1] * y0) / n[0], y0])
    add([(f.c - n[1] * y1) / n[0], y1])
  }
  let best: [Pt, Pt] | null = null
  let bd = 1e-9
  for (const a of pts)
    for (const b of pts) {
      const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
      if (d > bd) {
        bd = d
        best = [a, b]
      }
    }
  return best
}

/** An ink seal stamped on the mat when a sheet is solved. t runs 0 → 1 over the stamp animation. */
export function drawStamp(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  t: number,
  label: string,
  stars: number,
): void {
  if (t <= 0) return
  const k = Math.min(1, t)
  const scale = 1 + (1 - k) ** 2 * 0.9
  g.save()
  g.translate(x, y)
  g.rotate(-0.21)
  g.scale(scale, scale)
  g.globalAlpha = Math.min(1, k * 1.6) * 0.92
  const ink = '#c8372d'
  g.strokeStyle = ink
  g.fillStyle = ink
  g.lineWidth = r * 0.07
  g.beginPath()
  g.arc(0, 0, r, 0, Math.PI * 2)
  g.stroke()
  g.lineWidth = r * 0.025
  g.beginPath()
  g.arc(0, 0, r * 0.82, 0, Math.PI * 2)
  g.stroke()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `600 ${r * 0.3}px Fraunces, Georgia, serif`
  g.fillText('CREASED', 0, -r * 0.18)
  g.font = `700 ${r * 0.24}px ui-sans-serif, system-ui, sans-serif`
  g.fillText('★'.repeat(stars) + '☆'.repeat(3 - stars), 0, r * 0.2)
  g.font = `700 ${r * 0.14}px ui-sans-serif, system-ui, sans-serif`
  g.fillText(label, 0, r * 0.5)
  // worn ink: knock out a few specks
  g.globalCompositeOperation = 'destination-out'
  let seed = 7
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  for (let i = 0; i < 40; i++) {
    g.beginPath()
    g.arc(
      (rnd() - 0.5) * r * 2,
      (rnd() - 0.5) * r * 2,
      rnd() * r * 0.05,
      0,
      Math.PI * 2,
    )
    g.fill()
  }
  g.restore()
}
