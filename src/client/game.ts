// Crease, expanded view: fold the sheet to match today's shape.
import {
  type ActionRsp,
  type ArchiveRsp,
  dayDate,
  formatMs,
  type HintRsp,
  type InitRsp,
  type Leader,
  PAPERS,
  type PuzzleView,
  type Result,
  type SolveRsp,
  type Stats,
} from '../shared/api.ts'
import {
  apply,
  bbox,
  candidateLines,
  decodeFolds,
  encodeFolds,
  type Facet,
  type Fold,
  fold,
  inRegion,
  invert,
  lineValue,
  newSheet,
  type Pt,
  reflect,
  replay,
  type Sheet,
  SIZE,
  type Split,
  sigBox,
  signature,
  split,
} from '../shared/fold.ts'
import * as sfx from './audio.ts'
import {forget, getJson, postJson, store} from './net.ts'
import {go, login, share, toast} from './platform.ts'
import {
  type Box,
  Camera,
  type Crease,
  drawFolding,
  drawFoldLine,
  drawGhost,
  drawMat,
  drawSheet,
  drawStamp,
  drawTarget,
  type Edge,
  foldSegment,
  sigEdges,
} from './render.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('board')
const g = canvas.getContext('2d')!
const cam = new Camera()

type Mode = 'play' | 'studio'
type Candidate = {f: Fold; land: Pt; next: Sheet; split: Split}
type Drag = {
  id: number
  p: Pt
  q: Pt
  cands: Candidate[]
  cur: Candidate | null
  theta: number
  moved: boolean
}
type Anim =
  | {kind: 'commit'; c: Candidate; from: number; t0: number}
  | {
      kind: 'undo'
      prev: Sheet
      f: Fold
      split: Split
      t0: number
      then?: () => void
    }
  | {kind: 'cancel'; c: Candidate; from: number; t0: number}

const S = {
  mode: 'play' as Mode,
  init: null as InitRsp | null,
  puzzle: null as PuzzleView | null,
  edges: [] as Edge[],
  sheet: newSheet() as Sheet,
  history: [] as {prev: Sheet; f: Fold}[],
  creases: [] as Crease[],
  creaseCount: 0,
  hints: 0,
  hintFold: null as Fold | null,
  elapsed: 0,
  runningSince: 0,
  solved: false,
  won: 0,
  stamp: 0,
  stars: 0,
  drag: null as Drag | null,
  anim: null as Anim | null,
  dpr: 1,
  w: 0,
  h: 0,
  dirty: true,
  ghost: true,
}

// ---------------------------------------------------------------- layout

function boardRect(): {x: number; y: number; w: number; h: number} {
  const top = ($('hud').getBoundingClientRect().bottom || 64) + 10
  const bottom = S.h - ($('bar').getBoundingClientRect().top || S.h - 80) + 12
  const side = S.w < 520 ? 14 : 28
  return {
    x: side,
    y: top,
    w: S.w - side * 2,
    h: Math.max(120, S.h - top - bottom),
  }
}

function boardBottom(): number {
  const r = boardRect()
  return r.y + r.h
}

function frame(instant = false): void {
  let box: Box = [-0.35, -0.35, SIZE + 0.35, SIZE + 0.35]
  const grow = (b: Box | null, pad: number) => {
    if (!b) return
    box = [
      Math.min(box[0], b[0] - pad),
      Math.min(box[1], b[1] - pad),
      Math.max(box[2], b[2] + pad),
      Math.max(box[3], b[3] + pad),
    ]
  }
  grow(bbox(S.sheet), 0.35)
  if (S.puzzle && S.mode === 'play') grow(sigBox(S.puzzle.sig), 0.35)
  cam.fit(box, boardRect(), instant)
}

function resize(): void {
  S.dpr = Math.min(2, window.devicePixelRatio || 1)
  S.w = window.innerWidth
  S.h = window.innerHeight
  canvas.width = Math.round(S.w * S.dpr)
  canvas.height = Math.round(S.h * S.dpr)
  canvas.style.width = `${S.w}px`
  canvas.style.height = `${S.h}px`
  frame(true)
  drawCard()
  S.dirty = true
}

// ---------------------------------------------------------------- drawing

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3

function render(now: number): void {
  const moving = cam.step()
  if (!S.dirty && !moving && !S.anim && !S.drag && !S.won && !S.hintFold) return
  S.dirty = false
  const dpr = S.dpr
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawMat(g, cam, S.w, S.h)
  g.setTransform(1, 0, 0, 1, 0, 0)
  // world → device pixels
  const view = new Camera()
  view.s = cam.s * dpr
  view.ox = cam.ox * dpr
  view.oy = cam.oy * dpr
  const color = S.puzzle?.color ?? 0
  const glow = S.won ? Math.max(0, 1 - (now - S.won) / 900) : 0
  const opts = {color, creases: S.creases, dpr, glow}
  const a = S.anim
  if (a?.kind === 'commit' || a?.kind === 'cancel') {
    const t = ease((now - a.t0) / (a.kind === 'commit' ? 150 : 180))
    const theta =
      a.kind === 'commit' ? a.from + (Math.PI - a.from) * t : a.from * (1 - t)
    drawFolding(
      g,
      view,
      a.c.split.staying,
      {facets: a.c.split.moving, line: a.c.f, theta},
      opts,
    )
    if (t >= 1) finishAnim()
  } else if (a?.kind === 'undo') {
    const t = ease((now - a.t0) / 200)
    drawFolding(
      g,
      view,
      a.split.staying,
      {facets: a.split.moving, line: a.f, theta: Math.PI * (1 - t)},
      opts,
    )
    if (t >= 1) finishAnim()
  } else if (S.drag?.cur) {
    const d = S.drag
    const want = Math.PI * 0.9
    d.theta += (want - d.theta) * 0.28
    drawFolding(
      g,
      view,
      d.cur!.split.staying,
      {facets: d.cur!.split.moving, line: d.cur!.f, theta: d.theta},
      opts,
    )
    const seg = foldSegment(d.cur!.f, bbox(S.sheet))
    if (seg) drawFoldLine(g, view, seg, dpr, now)
  } else {
    const hs = S.hintFold ? split(S.sheet, S.hintFold) : null
    if (S.hintFold && hs?.moving.length && hs.staying.length) {
      // the hinted flap breathes: it lifts a little way along its crease and settles again
      const theta = Math.PI * 0.45 * (0.5 - 0.5 * Math.cos(now / 420))
      drawFolding(
        g,
        view,
        hs.staying,
        {facets: hs.moving, line: S.hintFold, theta},
        opts,
      )
    } else {
      drawSheet(g, view, S.sheet, opts)
    }
  }
  if (S.mode === 'play' && S.puzzle && S.ghost)
    drawGhost(g, view, S.edges, dpr, S.solved && !glow ? 0 : 1, S.won ? 1 : 0)
  if (S.hintFold && !a && !S.drag?.cur) {
    const seg = foldSegment(S.hintFold, bbox(S.sheet))
    if (seg) drawFoldLine(g, view, seg, dpr, now, '#f2c14e')
  }
  if (S.solved && S.stamp && S.mode === 'play') {
    const b = bbox(S.sheet)
    const r = Math.max(34, Math.min(64, cam.s * 0.75)) * dpr
    const corner = view.toScreen([b[2], b[3]])
    const x = Math.min(corner[0] - r * 0.35, (S.w - 12) * dpr - r)
    const y = Math.min(corner[1] - r * 0.25, boardBottom() * dpr - r)
    const label = S.puzzle?.kind === 'daily' ? `No. ${S.puzzle.n}` : 'COMMUNITY'
    drawStamp(g, x, y, r, (now - S.stamp) / 320, label, S.stars)
    if (now - S.stamp < 400) S.dirty = true
  }
  if (S.won && now - S.won > 900) S.won = 0
}

function loop(now: number): void {
  render(now)
  tickClock()
  requestAnimationFrame(loop)
}

function drawCard(): void {
  const c = $<HTMLCanvasElement>('cardc')
  const r = c.getBoundingClientRect()
  const dpr = S.dpr
  c.width = Math.round(r.width * dpr)
  c.height = Math.round(r.height * dpr)
  const cg = c.getContext('2d')!
  cg.setTransform(dpr, 0, 0, dpr, 0, 0)
  cg.clearRect(0, 0, r.width, r.height)
  const sig = S.mode === 'studio' ? signature(S.sheet) : S.puzzle?.sig
  if (!sig) return
  const pad = 8
  drawTarget(
    cg,
    sig,
    S.puzzle?.color ?? 0,
    {x: pad, y: pad, w: r.width - pad * 2, h: r.height - pad * 2},
    [0, 0, SIZE, SIZE],
    {
      shadow: true,
    },
  )
  // faint home square
  const s = Math.min((r.width - pad * 2) / SIZE, (r.height - pad * 2) / SIZE)
  const ox = r.width / 2 - (s * SIZE) / 2
  const oy = r.height / 2 - (s * SIZE) / 2
  cg.setLineDash([2, 3])
  cg.strokeStyle = 'rgba(247,240,225,0.35)'
  cg.strokeRect(ox + 0.5, oy + 0.5, s * SIZE - 1, s * SIZE - 1)
}

// ---------------------------------------------------------------- folding

function worldAt(ev: PointerEvent): Pt {
  const r = canvas.getBoundingClientRect()
  return cam.toWorld(ev.clientX - r.left, ev.clientY - r.top)
}

function onPaper(p: Pt): boolean {
  const near = 0.18
  for (const [dx, dy] of [
    [0, 0],
    [near, 0],
    [-near, 0],
    [0, near],
    [0, -near],
  ] as const)
    for (const f of S.sheet) if (pointIn(f, [p[0] + dx, p[1] + dy])) return true
  return false
}

function pointIn(f: Facet, p: Pt): boolean {
  let inside = false
  const pts = f.pts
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

function candidates(p: Pt): Candidate[] {
  const out: Candidate[] = []
  for (const l of candidateLines(S.sheet)) {
    const v = lineValue(l, p)
    if (Math.abs(v) < 1e-6) continue
    const f: Fold = {k: l.k, c: l.c, s: v > 0 ? 1 : -1}
    const next = fold(S.sheet, f)
    if (!next || !inRegion(next)) continue
    out.push({f, land: reflect(l, p), next, split: split(S.sheet, f)})
  }
  return out
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

function choose(d: Drag): Candidate | null {
  const q = d.q
  if (dist(q, d.p) * cam.s < 14) return null
  let best: Candidate | null = null
  let bd = Infinity
  for (const c of d.cands) {
    const e = dist(q, c.land)
    if (e < bd) {
      bd = e
      best = c
    }
  }
  if (!best || bd > dist(q, d.p) * 0.92) return null
  if (d.cur && d.cur !== best && dist(q, d.cur.land) < bd + 0.18) return d.cur
  return best
}

canvas.addEventListener('pointerdown', ev => {
  sfx.unlock()
  if (S.anim || S.solved || S.drag) return
  const p = worldAt(ev)
  if (!onPaper(p)) return
  canvas.setPointerCapture(ev.pointerId)
  startClock()
  S.drag = {
    id: ev.pointerId,
    p,
    q: p,
    cands: candidates(p),
    cur: null,
    theta: 0,
    moved: false,
  }
  canvas.classList.add('grabbing')
  if (
    S.mode === 'play' &&
    S.puzzle &&
    !store<boolean>(`started:${S.puzzle.id}`)
  ) {
    store(`started:${S.puzzle.id}`, true)
    void postJson('api/start', {id: S.puzzle.id}).catch(() => {})
  }
})

canvas.addEventListener('pointermove', ev => {
  const d = S.drag
  if (!d) {
    canvas.classList.toggle(
      'grab',
      !S.solved && !S.anim && onPaper(worldAt(ev)),
    )
    return
  }
  if (ev.pointerId !== d.id) return
  d.q = worldAt(ev)
  const next = choose(d)
  if (next !== d.cur) {
    if (next) {
      sfx.tick()
      d.theta = d.cur ? Math.PI * 0.72 : Math.PI * 0.45
    }
    d.cur = next
  }
  S.dirty = true
})

function endDrag(ev: PointerEvent): void {
  const d = S.drag
  if (!d || ev.pointerId !== d.id) return
  S.drag = null
  canvas.classList.remove('grabbing')
  if (d.cur)
    S.anim = {kind: 'commit', c: d.cur, from: d.theta, t0: performance.now()}
  S.dirty = true
}
canvas.addEventListener('pointerup', endDrag)
canvas.addEventListener('pointercancel', ev => {
  const d = S.drag
  if (!d || ev.pointerId !== d.id) return
  S.drag = null
  if (d.cur)
    S.anim = {kind: 'cancel', c: d.cur, from: d.theta, t0: performance.now()}
  S.dirty = true
})

function creasesFor(sheet: Sheet, f: Fold): Crease[] {
  const out: Crease[] = []
  const box = bbox(sheet)
  const seg = foldSegment(f, box)
  if (!seg) return out
  for (const fa of sheet) {
    // clip the line to this (convex) facet, then map back to the flat sheet
    const hits: Pt[] = []
    const pts = fa.pts
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!
      const b = pts[(i + 1) % pts.length]!
      const va = lineValue(f, a)
      const vb = lineValue(f, b)
      if (va === 0) hits.push(a)
      if ((va < 0 && vb > 0) || (va > 0 && vb < 0)) {
        const t = va / (va - vb)
        hits.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
      }
    }
    if (hits.length < 2) continue
    let p0 = hits[0]!
    let p1 = hits[1]!
    let best = 0
    for (const x of hits)
      for (const y of hits)
        if (dist(x, y) > best) {
          best = dist(x, y)
          p0 = x
          p1 = y
        }
    if (best < 1e-6) continue
    const inv = invert(fa.m)
    out.push({a: apply(inv, p0), b: apply(inv, p1)})
  }
  return out
}

function finishAnim(): void {
  const a = S.anim
  S.anim = null
  S.dirty = true
  if (!a) return
  if (a.kind === 'commit') {
    S.creases.push(...creasesFor(S.sheet, a.c.f))
    S.history.push({prev: S.sheet, f: a.c.f})
    S.sheet = a.c.next
    S.creaseCount++
    S.hintFold = null
    sfx.crease()
    sfx.buzz()
    afterChange()
    checkWin()
  } else if (a.kind === 'undo') {
    S.sheet = a.prev
    afterChange()
    a.then?.()
  }
}

function undo(then?: () => void): void {
  if (S.anim || S.drag || S.solved) return
  const h = S.history.pop()
  if (!h) {
    then?.()
    return
  }
  sfx.unfold()
  S.anim = {
    kind: 'undo',
    prev: h.prev,
    f: h.f,
    split: split(h.prev, h.f),
    t0: performance.now(),
    ...(then ? {then} : {}),
  }
  S.dirty = true
}

function restart(): void {
  if (!S.history.length) return
  const step = () => {
    if (S.history.length) undo(step)
  }
  step()
}

function afterChange(): void {
  frame()
  updateHud()
  if (S.mode === 'studio') drawCard()
  saveProgress()
}

function checkWin(): void {
  if (S.mode !== 'play' || !S.puzzle || S.solved) return
  if (signature(S.sheet) !== S.puzzle.sig) return
  S.solved = true
  stopClock()
  S.won = performance.now()
  const par = S.puzzle.par
  S.stars = S.hints
    ? 1
    : S.history.length <= par
      ? 3
      : S.history.length <= par + 1
        ? 2
        : 1
  setTimeout(() => {
    S.stamp = performance.now()
    S.dirty = true
    sfx.crease()
  }, 650)
  sfx.win()
  updateHud()
  const folds = encodeFolds(S.history.map(h => h.f))
  store(`solved:${S.puzzle.id}`, {
    folds,
    creases: S.creaseCount,
    ms: S.elapsed,
    hints: S.hints,
  })
  forget(`progress:${S.puzzle.id}`)
  const id = S.puzzle.id
  void postJson<SolveRsp>('api/solve', {
    id,
    folds,
    creases: S.creaseCount,
    ms: Math.round(S.elapsed),
    hints: S.hints,
  })
    .then(rsp => {
      if (!rsp.ok) throw Error(rsp.error)
      setTimeout(() => showResults(rsp.result, rsp), 1900)
    })
    .catch(err => {
      console.error(err)
      const par = S.puzzle!.par
      const f = S.history.length
      const r: Result = {
        folds: f,
        creases: S.creaseCount,
        ms: S.elapsed,
        hints: S.hints,
        stars: S.hints ? 1 : f <= par ? 3 : f <= par + 1 ? 2 : 1,
        clean: S.creaseCount === f && !S.hints,
      }
      setTimeout(() => showResults(r, null), 1900)
    })
}

// ---------------------------------------------------------------- clock and progress

function startClock(): void {
  if (S.mode !== 'play' || S.solved || S.runningSince) return
  S.runningSince = performance.now()
}

function stopClock(): void {
  if (!S.runningSince) return
  S.elapsed += performance.now() - S.runningSince
  S.runningSince = 0
}

function elapsed(): number {
  return S.elapsed + (S.runningSince ? performance.now() - S.runningSince : 0)
}

let lastClock = ''
function tickClock(): void {
  const t = formatMs(elapsed())
  if (t !== lastClock) {
    lastClock = t
    $('clock').textContent = S.mode === 'play' ? t : ''
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopClock()
  else if (S.history.length && !S.solved) startClock()
  saveProgress()
})

function saveProgress(): void {
  if (S.mode !== 'play' || !S.puzzle || S.solved) return
  store(`progress:${S.puzzle.id}`, {
    folds: encodeFolds(S.history.map(h => h.f)),
    creases: S.creaseCount,
    hints: S.hints,
    ms: elapsed(),
  })
}

function restoreProgress(id: string): void {
  const p = store<{folds: string; creases: number; hints: number; ms: number}>(
    `progress:${id}`,
  )
  if (!p) return
  const folds = decodeFolds(p.folds)
  if (!folds) return
  let s: Sheet = newSheet()
  for (const f of folds) {
    const n = fold(s, f)
    if (!n) return
    S.creases.push(...creasesFor(s, f))
    S.history.push({prev: s, f})
    s = n
  }
  S.sheet = s
  S.creaseCount = Math.max(p.creases, folds.length)
  S.hints = p.hints
  S.elapsed = p.ms
}

// ---------------------------------------------------------------- HUD

function updateHud(): void {
  const p = S.puzzle
  const f = S.history.length
  $('folds').textContent = String(f)
  $('foldword').textContent = f === 1 ? 'fold' : 'folds'
  $('undo').toggleAttribute('disabled', !f || S.solved)
  $('restart').toggleAttribute('disabled', !f || S.solved)
  if (S.mode === 'studio') {
    $('title').textContent = 'Studio'
    $('sub').textContent = 'Fold anything, then post it as a puzzle'
    $('par').textContent = ''
    $('dots').innerHTML = ''
    $('cardlabel').textContent = 'Your shape'
    $('hint').hidden = true
    $('post').hidden = false
    $('post').toggleAttribute('disabled', f < 2)
    return
  }
  $('hint').hidden = false
  $('post').hidden = true
  $('cardlabel').textContent = S.solved ? 'Solved' : 'Make this'
  if (!p) return
  $('title').textContent = p.kind === 'daily' ? `Crease #${p.n}` : `“${p.name}”`
  $('sub').textContent =
    p.kind === 'daily'
      ? `${p.name} · ${niceDate(p.date!)}`
      : `a fold by u/${p.author}`
  $('par').textContent = `par ${p.par}`
  const dots: string[] = []
  for (let i = 0; i < Math.max(p.par, f); i++)
    dots.push(`<i class="${i < f ? (i < p.par ? 'on' : 'over') : ''}"></i>`)
  $('dots').innerHTML = dots.join('')
  $('hint').toggleAttribute('disabled', S.solved)
}

function niceDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

// ---------------------------------------------------------------- loading

async function loadPuzzle(id?: string): Promise<void> {
  const rsp = await getJson<InitRsp>(
    id ? `api/init?id=${encodeURIComponent(id)}` : 'api/init',
  )
  S.init = rsp
  setPuzzle(rsp.puzzle)
  if (rsp.me.result) {
    // already solved: show the finished shape and the results
    const local = store<{folds: string}>(`solved:${rsp.puzzle.id}`)
    const sheet = local ? replay(decodeFolds(local.folds) ?? []) : null
    if (sheet && signature(sheet) === rsp.puzzle.sig) S.sheet = sheet
    S.solved = true
    S.stars = rsp.me.result.stars
    S.stamp = performance.now() - 1000
    updateHud()
    frame(true)
    showResults(rsp.me.result, null)
  } else {
    restoreProgress(rsp.puzzle.id)
    updateHud()
    frame(true)
    if (!store<boolean>('intro')) openSheet('intro')
  }
}

function setPuzzle(p: PuzzleView): void {
  S.mode = 'play'
  S.puzzle = p
  S.edges = sigEdges(p.sig)
  S.sheet = newSheet()
  S.history = []
  S.creases = []
  S.creaseCount = 0
  S.hints = 0
  S.hintFold = null
  S.elapsed = 0
  S.runningSince = 0
  S.solved = false
  S.won = 0
  S.stamp = 0
  document.documentElement.style.setProperty(
    '--paper',
    PAPERS[p.color % PAPERS.length]!.front,
  )
  drawCard()
  updateHud()
  frame(true)
  S.dirty = true
}

function enterStudio(): void {
  S.mode = 'studio'
  S.sheet = newSheet()
  S.history = []
  S.creases = []
  S.creaseCount = 0
  S.solved = false
  S.hintFold = null
  closeSheets()
  updateHud()
  drawCard()
  frame(true)
  S.dirty = true
}

// ---------------------------------------------------------------- sheets (overlays)

function openSheet(id: string): void {
  for (const el of document.querySelectorAll<HTMLElement>('.sheet'))
    el.classList.toggle('open', el.id === id)
  document.body.classList.add('overlay')
}

function closeSheets(): void {
  for (const el of document.querySelectorAll<HTMLElement>('.sheet'))
    el.classList.remove('open')
  document.body.classList.remove('overlay')
}

for (const el of document.querySelectorAll<HTMLElement>('[data-close]'))
  el.addEventListener('click', () => {
    if (el.closest('#intro')) store('intro', true)
    closeSheets()
  })

function starRow(n: number): string {
  return [1, 2, 3]
    .map(i => `<span class="star ${i <= n ? 'on' : ''}">★</span>`)
    .join('')
}

function showResults(
  r: Result,
  rsp: Extract<SolveRsp, {ok: true}> | null,
): void {
  const p = S.puzzle!
  const init = S.init
  const stats: Stats = rsp?.stats ??
    init?.stats ?? {plays: 0, solves: 0, clean: 0, hist: {}}
  const top: Leader[] = rsp?.top ?? init?.top ?? []
  const me = rsp?.me ?? init?.me
  $('r-stars').innerHTML = starRow(r.stars)
  $('r-line').textContent =
    `${r.folds} fold${r.folds === 1 ? '' : 's'} · par ${p.par} · ${formatMs(r.ms)}`
  const badges: string[] = []
  if (r.clean) badges.push('<span class="badge">Clean sheet · no undos</span>')
  if (r.folds < p.par) badges.push('<span class="badge gold">Under par!</span>')
  if (r.hints)
    badges.push(
      `<span class="badge muted">${r.hints} hint${r.hints > 1 ? 's' : ''}</span>`,
    )
  $('r-badges').innerHTML = badges.join('')
  // streak
  const streakEl = $('r-streak')
  if (me?.name && p.kind === 'daily') {
    streakEl.hidden = false
    streakEl.innerHTML = `<b>${me.streak}</b> day streak <span>best ${me.best}</span>`
  } else streakEl.hidden = true
  // distribution
  const keys = Object.keys(stats.hist)
    .map(Number)
    .sort((a, b) => a - b)
  const max = Math.max(1, ...keys.map(k => stats.hist[k] ?? 0))
  const rows = keys
    .map(k => {
      const v = stats.hist[k] ?? 0
      const mine = k === r.folds
      return `<div class="bar${mine ? ' mine' : ''}"><span>${k}</span><i style="width:${Math.max(6, (v / max) * 100)}%"><em>${v}</em></i></div>`
    })
    .join('')
  const atPar = keys
    .filter(k => k <= p.par)
    .reduce((a, k) => a + (stats.hist[k] ?? 0), 0)
  $('r-dist').innerHTML = stats.solves
    ? `<h4>${stats.solves.toLocaleString()} solved · ${Math.round((atPar / Math.max(1, stats.solves)) * 100)}% at par</h4>${rows}`
    : '<h4>You are the first to solve this one.</h4>'
  // leaderboard
  const rank = rsp?.rank
    ? `<p class="rank">You placed <b>#${rsp.rank}</b> of ${rsp.of.toLocaleString()}</p>`
    : ''
  $('r-top').innerHTML = top.length
    ? `<h4>Top folders</h4>${rank}<ol>${top
        .map(
          (l, i) =>
            `<li${l.user === me?.name ? ' class="me"' : ''}><span class="n">${i + 1}</span>${
              l.avatar
                ? `<img src="${esc(l.avatar)}" alt="">`
                : '<span class="av"></span>'
            }<span class="u">u/${esc(l.user)}</span><span class="s">${'★'.repeat(l.stars)}</span><span class="f">${l.folds}f · ${formatMs(l.ms)}</span></li>`,
        )
        .join('')}</ol>`
    : rank
  // actions
  const logged = Boolean(me?.name)
  $('a-comment').hidden = !logged
  $('a-login').hidden = logged
  $('a-join').hidden = !logged || Boolean(store<boolean>('joined'))
  if (init?.subreddit) $('a-join').textContent = `Join r/${init.subreddit}`
  $('r-next').dataset.at = String(init?.nextAt ?? 0)
  $('r-title').textContent =
    p.kind === 'daily'
      ? `Crease #${p.n} · ${p.name}`
      : `“${p.name}” by u/${p.author}`
  openSheet('results')
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

setInterval(() => {
  const at = Number($('r-next').dataset.at || 0)
  if (!at) return
  const left = at - Date.now()
  $('r-next').textContent =
    left > 0
      ? `Next sheet in ${formatMs(left)}`
      : 'A new sheet is ready — reopen today’s post'
}, 500)

function resultText(r: {
  stars: number
  folds: number
  ms: number
  clean: boolean
}): string {
  const p = S.puzzle!
  const stars = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars)
  const head =
    p.kind === 'daily' ? `Crease #${p.n} · ${p.name}` : `Crease · “${p.name}”`
  return `${head}\n${stars} ${r.folds} folds (par ${p.par}) · ${formatMs(r.ms)}${r.clean ? ' · clean sheet' : ''}`
}

// ---------------------------------------------------------------- archive

async function openArchive(): Promise<void> {
  openSheet('archive')
  const list = $('arch-list')
  list.innerHTML = '<p class="muted">Unfolding the drawer…</p>'
  try {
    const rsp = await getJson<ArchiveRsp>('api/archive')
    list.innerHTML = ''
    for (const d of rsp.days) {
      const b = document.createElement('button')
      b.className = 'day'
      b.innerHTML = `<canvas></canvas><b>#${d.n}</b><span>${esc(d.name)}</span><em>${d.result ? '★'.repeat(d.result.stars) : niceDate(d.date)}</em>`
      list.append(b)
      const c = b.querySelector('canvas')!
      c.width = 128
      c.height = 128
      drawTarget(
        c.getContext('2d')!,
        d.sig,
        d.color,
        {x: 10, y: 10, w: 108, h: 108},
        [0, 0, SIZE, SIZE],
        {shadow: true},
      )
      b.addEventListener('click', () => {
        closeSheets()
        void loadPuzzle(`d${d.n}`).catch(fail)
      })
    }
  } catch (err) {
    fail(err)
  }
}

// ---------------------------------------------------------------- buttons

function on(id: string, fn: (ev: MouseEvent) => void): void {
  $(id).addEventListener('click', ev => {
    sfx.unlock()
    fn(ev)
  })
}

on('undo', () => undo())
on('restart', () => restart())
on('hint', () => {
  if (!S.puzzle || S.solved) return
  if (S.hintFold) {
    toast('Fold along the gold line')
    return
  }
  if (!S.hints && !confirmHint()) return
  void postJson<HintRsp>('api/hint', {
    id: S.puzzle.id,
    folds: encodeFolds(S.history.map(h => h.f)),
  })
    .then(h => {
      S.hints++
      saveProgress()
      if (!h.fold) return
      const f = decodeFolds(h.fold)?.[0]
      if (!f) return
      if (h.restart) {
        toast('Start over — the dashed line is the first fold')
        restart()
      }
      S.hintFold = f
      S.dirty = true
    })
    .catch(fail)
})
function confirmHint(): boolean {
  // first hint per puzzle: a gentle confirm, since it caps the result at one star
  const el = $('hint')
  if (el.dataset.armed === '1') {
    el.dataset.armed = ''
    el.classList.remove('armed')
    return true
  }
  el.dataset.armed = '1'
  el.classList.add('armed')
  toast('A hint caps you at ★ — tap Hint again to use one')
  setTimeout(() => {
    el.dataset.armed = ''
    el.classList.remove('armed')
  }, 5000)
  return false
}
on('sound', () => {
  sfx.setMuted(!sfx.isMuted())
  soundIcon()
})
function soundIcon(): void {
  $('sound').classList.toggle('off', sfx.isMuted())
  $('sound').setAttribute(
    'aria-label',
    sfx.isMuted() ? 'Sound off' : 'Sound on',
  )
}
on('help', () => openSheet('intro'))
on('menu', () => openSheet('menu-sheet'))
on('m-today', () => {
  closeSheets()
  void loadPuzzle(S.init ? `d${S.init.today}` : undefined).catch(fail)
})
on('m-archive', () => void openArchive())
on('m-studio', () => enterStudio())
on('m-help', () => openSheet('intro'))
on('card', () => {
  S.ghost = !S.ghost
  S.dirty = true
  toast(S.ghost ? 'Outline on' : 'Outline off')
})
on('a-again', () => {
  if (!S.puzzle) return
  const p = S.puzzle
  closeSheets()
  setPuzzle(p)
  toast('Practice round — your first result stays on the board')
})
on('a-share', () => {
  const r = S.init?.me.result
  const local = store<{
    folds: string
    creases: number
    ms: number
    hints: number
  }>(`solved:${S.puzzle!.id}`)
  const folds = local
    ? (decodeFolds(local.folds)?.length ?? 0)
    : (r?.folds ?? 0)
  const res = r ?? {stars: 1, folds, ms: local?.ms ?? 0, clean: false}
  void share('Crease', resultText(res))
})
on('a-comment', () => {
  void postJson<ActionRsp>('api/comment', {id: S.puzzle!.id})
    .then(r => {
      toast(r.message)
      if (r.ok) $('a-comment').setAttribute('disabled', '')
    })
    .catch(fail)
})
on('a-join', () => {
  void postJson<ActionRsp>('api/subscribe', {})
    .then(r => {
      toast(r.message)
      if (r.ok) {
        store('joined', true)
        $('a-join').hidden = true
      }
    })
    .catch(fail)
})
on('a-login', () => login())
on('a-archive', () => void openArchive())
on('a-studio', () => enterStudio())
on('post', () => {
  if (S.history.length < 2) return
  const c = $<HTMLCanvasElement>('pub-prev')
  c.width = 220
  c.height = 220
  const cg = c.getContext('2d')!
  cg.clearRect(0, 0, 220, 220)
  drawTarget(
    cg,
    signature(S.sheet),
    S.puzzle?.color ?? 0,
    {x: 14, y: 14, w: 192, h: 192},
    [0, 0, SIZE, SIZE],
    {shadow: true},
  )
  $('pub-folds').textContent = `${S.history.length} folds`
  openSheet('publish')
  $<HTMLInputElement>('pub-name').focus()
})
on('pub-go', () => {
  const name = $<HTMLInputElement>('pub-name').value
  const btn = $('pub-go')
  btn.setAttribute('disabled', '')
  void postJson<ActionRsp>('api/publish', {
    folds: encodeFolds(S.history.map(h => h.f)),
    name,
  })
    .then(r => {
      toast(r.message)
      if (!r.ok) return
      closeSheets()
      if (r.url) setTimeout(() => go(r.url!), 700)
    })
    .catch(fail)
    .finally(() => btn.removeAttribute('disabled'))
})

window.addEventListener('keydown', ev => {
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
    ev.preventDefault()
    undo()
  }
  if (ev.key === 'Escape') closeSheets()
})

function fail(err: unknown): void {
  console.error(err)
  toast('Something tore. Try again in a moment.')
}

// ---------------------------------------------------------------- intro demo

function demo(): void {
  const c = $<HTMLCanvasElement>('demo')
  const dg = c.getContext('2d')!
  const dcam = new Camera()
  const f: Fold = {k: 'd', c: 2, s: -1}
  const sp = split(newSheet(), f)
  const run = (now: number) => {
    if (!$('intro').classList.contains('open')) {
      requestAnimationFrame(run)
      return
    }
    const r = c.getBoundingClientRect()
    const dpr = S.dpr
    if (c.width !== Math.round(r.width * dpr)) {
      c.width = Math.round(r.width * dpr)
      c.height = Math.round(r.height * dpr)
    }
    dcam.fit(
      [-0.8, -0.8, SIZE + 0.8, SIZE + 0.8],
      {x: 0, y: 0, w: r.width, h: r.height},
      true,
    )
    dg.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawMat(dg, dcam, r.width, r.height)
    dg.setTransform(1, 0, 0, 1, 0, 0)
    const v = new Camera()
    v.s = dcam.s * dpr
    v.ox = dcam.ox * dpr
    v.oy = dcam.oy * dpr
    const t = (now % 3200) / 3200
    const k =
      t < 0.15
        ? 0
        : t < 0.6
          ? ease((t - 0.15) / 0.45)
          : t < 0.85
            ? 1
            : 1 - ease((t - 0.85) / 0.15)
    const theta = Math.PI * k
    drawFolding(
      dg,
      v,
      sp.staying,
      {facets: sp.moving, line: f, theta},
      {color: S.puzzle?.color ?? 1, creases: [], dpr},
    )
    // finger
    const from: Pt = [0.25, 0.25]
    const to = reflect(f, from)
    const p = dcam.toScreen([
      from[0] + (to[0] - from[0]) * k,
      from[1] + (to[1] - from[1]) * k,
    ])
    dg.setTransform(dpr, 0, 0, dpr, 0, 0)
    dg.beginPath()
    dg.arc(p[0], p[1], 13, 0, Math.PI * 2)
    dg.fillStyle = `rgba(255,255,255,${t < 0.85 ? 0.75 : 0.3})`
    dg.fill()
    dg.lineWidth = 2
    dg.strokeStyle = 'rgba(20,40,30,0.5)'
    dg.stroke()
    requestAnimationFrame(run)
  }
  requestAnimationFrame(run)
}

// ---------------------------------------------------------------- boot

window.addEventListener('resize', resize)
soundIcon()
resize()
requestAnimationFrame(loop)
demo()
void loadPuzzle(
  new URLSearchParams(location.search).get('id') ?? undefined,
).catch(err => {
  fail(err)
  // offline fallback so the board is never empty
  setPuzzle({
    id: 'local',
    kind: 'daily',
    n: 0,
    date: dayDate(1),
    name: 'Practice',
    par: 2,
    sig: signature(replay(decodeFolds('d1- d7+')!)!),
    color: 1,
  })
})

// exposed for automated playtesting and the demo recorder
;(window as unknown as {crease: unknown}).crease = {
  S,
  cam,
  undo,
  restart,
  loadPuzzle,
  enterStudio,
}
