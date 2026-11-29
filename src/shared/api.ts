/** Wire types shared by the client and the server. */

export type PuzzleKind = 'daily' | 'ugc'

export type PuzzleView = {
  id: string
  kind: PuzzleKind
  /** Daily number (#1 is 29 Nov 2026). */
  n?: number
  /** ISO date for dailies. */
  date?: string
  name: string
  par: number
  /** Target pattern (see fold.ts signature). */
  sig: string
  /** Index into the paper palette. */
  color: number
  /** Puzzle author for community folds. */
  author?: string
}

export type Result = {
  folds: number
  creases: number
  ms: number
  hints: number
  stars: number
  clean: boolean
}

export type Stats = {
  plays: number
  solves: number
  clean: number
  /** folds used → number of solvers */
  hist: Record<string, number>
}

export type Leader = {
  user: string
  stars: number
  folds: number
  creases: number
  ms: number
  clean: boolean
  avatar?: string
}

export type Me = {
  name?: string
  streak: number
  best: number
  solved: number
  result?: Result
}

export type InitRsp = {
  puzzle: PuzzleView
  me: Me
  stats: Stats
  top: Leader[]
  /** Today's daily number and when the next one starts (epoch ms). */
  today: number
  nextAt: number
  subreddit?: string
}

export type StartReq = {id: string}
export type SolveReq = {
  id: string
  folds: string
  creases: number
  ms: number
  hints: number
}
export type SolveRsp =
  | {
      ok: true
      result: Result
      first: boolean
      rank: number
      of: number
      stats: Stats
      top: Leader[]
      me: Me
    }
  | {ok: false; error: string}
export type HintReq = {id: string; folds: string}
export type HintRsp = {fold: string | null; restart: boolean}
export type CommentReq = {id: string}
export type PublishReq = {folds: string; name: string}
export type ActionRsp = {ok: boolean; message: string; url?: string}

export type ArchiveDay = {
  n: number
  date: string
  name: string
  par: number
  sig: string
  color: number
  result?: Result
}
export type ArchiveRsp = {days: ArchiveDay[]}

export type ErrorRsp = {error: string; status: number}

export const PAPERS = [
  {name: 'Indigo', front: '#2f4f9b', edge: '#213a75'},
  {name: 'Vermilion', front: '#d8452b', edge: '#a8311d'},
  {name: 'Teal', front: '#18806f', edge: '#0f5f52'},
  {name: 'Ochre', front: '#d99a1e', edge: '#a87410'},
  {name: 'Plum', front: '#7e3a6d', edge: '#5c2950'},
  {name: 'Moss', front: '#4a7a35', edge: '#355a25'},
  {name: 'Coral', front: '#e2617c', edge: '#b4465e'},
] as const

export const BACK = '#f3ead6'

/** Daily #1 is Sunday 29 November 2026 (UTC). */
export const EPOCH = Date.UTC(2026, 10, 29)
export const DAY_MS = 86_400_000

export const dayNumber = (now: number): number =>
  Math.floor((now - EPOCH) / DAY_MS) + 1
export const dayDate = (n: number): string =>
  new Date(EPOCH + (n - 1) * DAY_MS).toISOString().slice(0, 10)

export function starsFor(folds: number, par: number, hints: number): number {
  if (hints > 0) return 1
  if (folds <= par) return 3
  if (folds <= par + 1) return 2
  return 1
}

export function formatMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(s / 60)
  return m >= 60
    ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    : `${m}:${String(s % 60).padStart(2, '0')}`
}
