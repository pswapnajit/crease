// Generates candidate daily puzzles: random natural fold sequences (always fold the smaller side,
// stay inside the original square), scored for variety, with an exact par from breadth-first search.
import fs from 'node:fs'
import {
  area,
  coverage,
  encodeFolds,
  type Fold,
  legalFolds,
  newSheet,
  type Sheet,
  shortest,
  signature,
  split,
} from '../src/shared/fold.ts'

let seed = Number(process.argv[3] ?? 7)
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 2 ** 32
}
const want = Number(process.argv[2] ?? 300)

const inSquare = (s: Sheet) =>
  s.every(f =>
    f.pts.every(p => p[0] >= 0 && p[0] <= 4 && p[1] >= 0 && p[1] <= 4),
  )
const areaOf = (fs: readonly {pts: readonly (readonly [number, number])[]}[]) =>
  fs.reduce((a, f) => a + area(f.pts), 0)

function regions(sig: string): number {
  // connected components of same-colour triangles (4-neighbour across shared edges)
  const n = 12
  const seen = new Uint8Array(sig.length)
  let count = 0
  const nb = (i: number): number[] => {
    const cell = i >> 2,
      t = i & 3,
      cx = cell % n,
      cy = (cell / n) | 0
    const out = [cell * 4 + ((t + 1) & 3), cell * 4 + ((t + 3) & 3)]
    const d = [
      [0, -1, 2],
      [1, 0, 3],
      [0, 1, 0],
      [-1, 0, 1],
    ][t]!
    const x = cx + d[0]!,
      y = cy + d[1]!
    if (x >= 0 && y >= 0 && x < n && y < n) out.push((y * n + x) * 4 + d[2]!)
    return out
  }
  for (let i = 0; i < sig.length; i++) {
    if (sig[i] === '0' || seen[i]) continue
    count++
    const stack = [i]
    seen[i] = 1
    while (stack.length) {
      const j = stack.pop()!
      for (const k of nb(j))
        if (!seen[k] && sig[k] === sig[j]) {
          seen[k] = 1
          stack.push(k)
        }
    }
  }
  return count
}

const out: unknown[] = []
const sigs = new Set<string>()
let tries = 0
while (out.length < want && tries < want * 200) {
  tries++
  const ks = (process.env.KS ?? '2,3,4').split(',').map(Number)
  const k = ks[Math.floor(rnd() * ks.length)]!
  let s: Sheet = newSheet()
  const folds: Fold[] = []
  for (let i = 0; i < k; i++) {
    const opts = legalFolds(s).filter(({f, next}) => {
      if (!inSquare(next)) return false
      const sp = split(s, f)
      return areaOf(sp.moving) <= areaOf(sp.staying)
    })
    if (!opts.length) break
    const pick = opts[Math.floor(rnd() * opts.length)]!
    folds.push(pick.f)
    s = pick.next
  }
  if (folds.length !== k) continue
  const sig = signature(s)
  if (sigs.has(sig)) continue
  const cov = coverage(sig)
  if (cov.front < 1 || cov.back < 1 || cov.front + cov.back < 3) continue
  const reg = regions(sig)
  if (reg < 3) continue
  // prove par up to depth 4; deeper puzzles keep their fold count as par (players may find shortcuts)
  const depth = Math.min(k - 1, Number(process.env.DEPTH ?? 3))
  const found = shortest(sig, depth, Number(process.env.BUDGET ?? 900_000))
  if (found === -1) continue
  const par = found ?? k
  if (par < 2) continue
  const proven = found !== null || depth === k - 1
  sigs.add(sig)
  out.push({
    folds: encodeFolds(folds),
    par,
    k,
    proven,
    front: cov.front,
    back: cov.back,
    regions: reg,
    sig,
  })
  if (out.length % 20 === 0) console.error(out.length, 'after', tries)
}
fs.writeFileSync(
  process.argv[4] ?? 'tools/candidates.json',
  JSON.stringify(out),
)
console.log(
  'wrote',
  out.length,
  'from',
  tries,
  'tries; par counts',
  JSON.stringify(
    out.reduce((a: Record<number, number>, p: {par: number}) => {
      a[p.par] = (a[p.par] ?? 0) + 1
      return a
    }, {}),
  ),
)
