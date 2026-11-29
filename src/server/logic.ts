// Game rules on the server: which puzzle a post shows, verifying solves by replaying them, stats,
// leaderboards, streaks, hints and community puzzles. Storage and Reddit calls come in through small
// interfaces so the same code runs on Devvit and in the local dev server.
import {
  type ActionRsp,
  type ArchiveRsp,
  DAY_MS,
  dayDate,
  dayNumber,
  EPOCH,
  type HintRsp,
  type InitRsp,
  type Leader,
  type Me,
  PAPERS,
  type PuzzleView,
  type Result,
  type SolveReq,
  type SolveRsp,
  type Stats,
  starsFor,
} from '../shared/api.ts'
import {
  coverage,
  decodeFolds,
  encodeFolds,
  fold,
  newSheet,
  replay,
  shortest,
  signature,
} from '../shared/fold.ts'
import {DAILY} from './puzzles.ts'

export type Store = {
  get(key: string): Promise<string | undefined | null>
  set(key: string, value: string): Promise<unknown>
  incrBy(key: string, n: number): Promise<number>
  hGet(key: string, field: string): Promise<string | undefined | null>
  hGetAll(key: string): Promise<Record<string, string>>
  hSet(key: string, values: Record<string, string>): Promise<unknown>
  hSetNX(key: string, field: string, value: string): Promise<number>
  hIncrBy(key: string, field: string, n: number): Promise<number>
  zAdd(
    key: string,
    ...members: {member: string; score: number}[]
  ): Promise<unknown>
  zRange(
    key: string,
    start: number,
    stop: number,
    opts: {by: 'rank'; reverse?: boolean},
  ): Promise<{member: string; score: number}[]>
  zRank(key: string, member: string): Promise<number | undefined | null>
  zCard(key: string): Promise<number>
}

export type Platform = {
  now(): number
  user(): Promise<string | undefined>
  postId: string | undefined
  subreddit: string | undefined
  avatar(user: string): Promise<string | undefined>
  /** Comment on the current post as the user. Returns the comment URL. */
  comment(text: string): Promise<string | undefined>
  /** Create a puzzle post. asUser posts on the player's behalf (community puzzles). */
  createPost(title: string, asUser: boolean): Promise<{id: string; url: string}>
  subscribe(): Promise<void>
}

const MAX_MS = 9_999_999

export type Puzzle = PuzzleView & {folds: string}

// ---------------------------------------------------------------- puzzles

export function dailyPuzzle(n: number): Puzzle {
  const p = DAILY[(((n - 1) % DAILY.length) + DAILY.length) % DAILY.length]!
  const sheet = replay(decodeFolds(p.folds)!)!
  return {
    id: `d${n}`,
    kind: 'daily',
    n,
    date: dayDate(n),
    name: p.name,
    par: p.par,
    sig: signature(sheet),
    color: (((n - 1) % 7) + 7) % 7,
    folds: p.folds,
  }
}

export async function puzzleById(
  db: Store,
  id: string,
  now: number,
): Promise<Puzzle | undefined> {
  if (id === 'today') return dailyPuzzle(dayNumber(now))
  const d = /^d(\d{1,5})$/.exec(id)
  if (d) {
    const n = Number(d[1])
    return n >= 1 && n <= dayNumber(now) ? dailyPuzzle(n) : undefined
  }
  if (/^u\d{1,9}$/.test(id)) {
    const u = await db.hGetAll(`ugc:${id}`)
    if (!u.folds) return undefined
    return {
      id,
      kind: 'ugc',
      name: u.name ?? 'Untitled fold',
      par: Number(u.par),
      sig: u.sig ?? signature(replay(decodeFolds(u.folds)!)!),
      color: Number(u.color ?? 0),
      author: u.author,
      folds: u.folds,
    }
  }
  return undefined
}

async function puzzleForPost(db: Store, p: Platform): Promise<Puzzle> {
  const now = p.now()
  const id = p.postId ? await db.get(`post:${p.postId}`) : undefined
  return (id && (await puzzleById(db, id, now))) || dailyPuzzle(dayNumber(now))
}

const view = ({folds: _, ...v}: Puzzle): PuzzleView => v

// ---------------------------------------------------------------- reads

async function stats(db: Store, id: string): Promise<Stats> {
  const h = await db.hGetAll(`st:${id}`)
  const hist: Record<string, number> = {}
  for (const [k, v] of Object.entries(h))
    if (k.startsWith('f')) hist[k.slice(1)] = Number(v)
  return {
    plays: Number(h.plays ?? 0),
    solves: Number(h.solves ?? 0),
    clean: Number(h.clean ?? 0),
    hist,
  }
}

async function top(
  db: Store,
  p: Platform,
  id: string,
  count = 10,
): Promise<Leader[]> {
  const rows = await db.zRange(`lb:${id}`, 0, count - 1, {
    by: 'rank',
    reverse: true,
  })
  const out: Leader[] = []
  for (const r of rows) {
    const raw = await db.hGet(`res:${id}`, r.member)
    if (!raw) continue
    const res = JSON.parse(raw) as Result
    const leader: Leader = {
      user: r.member,
      stars: res.stars,
      folds: res.folds,
      creases: res.creases,
      ms: res.ms,
      clean: res.clean,
    }
    const avatar =
      out.length < 5 ? await cachedAvatar(db, p, r.member) : undefined
    if (avatar) leader.avatar = avatar
    out.push(leader)
  }
  return out
}

async function cachedAvatar(
  db: Store,
  p: Platform,
  user: string,
): Promise<string | undefined> {
  const k = `av:${user}`
  const hit = await db.get(k)
  if (hit !== undefined && hit !== null) return hit || undefined
  let url: string | undefined
  try {
    url = await p.avatar(user)
  } catch {
    url = undefined
  }
  await db.set(k, url ?? '')
  return url
}

async function me(
  db: Store,
  user: string | undefined,
  id: string,
): Promise<Me> {
  if (!user) return {streak: 0, best: 0, solved: 0}
  const u = await db.hGetAll(`u:${user}`)
  const raw = await db.hGet(`res:${id}`, user)
  const out: Me = {
    name: user,
    streak: Number(u.streak ?? 0),
    best: Number(u.best ?? 0),
    solved: Number(u.solved ?? 0),
  }
  if (raw) out.result = JSON.parse(raw) as Result
  return out
}

/** A streak counts only if the last solve was today or yesterday. */
function liveStreak(m: Me, last: number, today: number): Me {
  return last >= today - 1 ? m : {...m, streak: 0}
}

export async function init(
  db: Store,
  p: Platform,
  id?: string,
): Promise<InitRsp> {
  const now = p.now()
  const today = dayNumber(now)
  const puzzle =
    (id && (await puzzleById(db, id, now))) || (await puzzleForPost(db, p))
  const user = await p.user()
  let m = await me(db, user, puzzle.id)
  if (user)
    m = liveStreak(m, Number((await db.hGet(`u:${user}`, 'last')) ?? 0), today)
  const rsp: InitRsp = {
    puzzle: view(puzzle),
    me: m,
    stats: await stats(db, puzzle.id),
    top: await top(db, p, puzzle.id),
    today,
    nextAt: EPOCH + today * DAY_MS,
  }
  if (p.subreddit) rsp.subreddit = p.subreddit
  return rsp
}

// ---------------------------------------------------------------- writes

export async function start(
  db: Store,
  p: Platform,
  id: string,
): Promise<{ok: boolean}> {
  const puzzle = await puzzleById(db, id, p.now())
  if (!puzzle) return {ok: false}
  const user = await p.user()
  if (user && !(await db.hSetNX(`pl:${id}`, user, '1'))) return {ok: true}
  await db.hIncrBy(`st:${id}`, 'plays', 1)
  return {ok: true}
}

export function score(r: Result): number {
  return (
    r.stars * 1e10 +
    (r.clean ? 1e9 : 0) +
    (99 - Math.min(r.creases, 99)) * 1e7 +
    (MAX_MS - Math.min(r.ms, MAX_MS))
  )
}

export async function solve(
  db: Store,
  p: Platform,
  req: SolveReq,
): Promise<SolveRsp> {
  const now = p.now()
  const puzzle = await puzzleById(db, req.id, now)
  if (!puzzle) return {ok: false, error: 'Unknown puzzle.'}
  const folds = decodeFolds(req.folds)
  if (!folds || folds.length > 30)
    return {ok: false, error: 'Those folds could not be read.'}
  const sheet = replay(folds)
  if (!sheet || signature(sheet) !== puzzle.sig)
    return {ok: false, error: 'That does not match the target yet.'}

  const user = await p.user()
  const serverHints = user
    ? Number((await db.hGet(`hint:${puzzle.id}`, user)) ?? 0)
    : 0
  const hints = Math.max(serverHints, Math.max(0, Math.floor(req.hints || 0)))
  const creases = Math.max(
    folds.length,
    Math.min(999, Math.floor(req.creases || 0)),
  )
  const result: Result = {
    folds: folds.length,
    creases,
    ms: Math.max(0, Math.min(MAX_MS, Math.floor(req.ms || 0))),
    hints,
    stars: starsFor(folds.length, puzzle.par, hints),
    clean: creases === folds.length && hints === 0,
  }

  let first = true
  if (user) {
    first =
      (await db.hSetNX(`res:${puzzle.id}`, user, JSON.stringify(result))) === 1
    if (first) {
      await db.zAdd(`lb:${puzzle.id}`, {member: user, score: score(result)})
      await db.hIncrBy(`st:${puzzle.id}`, 'solves', 1)
      await db.hIncrBy(`st:${puzzle.id}`, `f${result.folds}`, 1)
      if (result.clean) await db.hIncrBy(`st:${puzzle.id}`, 'clean', 1)
      await db.hIncrBy(`u:${user}`, 'solved', 1)
      if (puzzle.kind === 'daily' && puzzle.n === dayNumber(now))
        await bumpStreak(db, user, puzzle.n)
    }
  } else {
    await db.hIncrBy(`st:${puzzle.id}`, 'solves', 1)
    await db.hIncrBy(`st:${puzzle.id}`, `f${result.folds}`, 1)
    if (result.clean) await db.hIncrBy(`st:${puzzle.id}`, 'clean', 1)
  }

  const mine = user
    ? await me(db, user, puzzle.id)
    : {streak: 0, best: 0, solved: 0, result}
  const saved = mine.result ?? result
  const of = await db.zCard(`lb:${puzzle.id}`)
  let rank = 0
  if (user) {
    const r = await db.zRank(`lb:${puzzle.id}`, user)
    rank = r === undefined || r === null ? 0 : of - r
  }
  return {
    ok: true,
    result: saved,
    first,
    rank,
    of,
    stats: await stats(db, puzzle.id),
    top: await top(db, p, puzzle.id),
    me: mine,
  }
}

async function bumpStreak(db: Store, user: string, n: number): Promise<void> {
  const u = await db.hGetAll(`u:${user}`)
  const last = Number(u.last ?? 0)
  if (last === n) return
  const streak = last === n - 1 ? Number(u.streak ?? 0) + 1 : 1
  const best = Math.max(streak, Number(u.best ?? 0))
  await db.hSet(`u:${user}`, {
    last: String(n),
    streak: String(streak),
    best: String(best),
  })
}

export async function hint(
  db: Store,
  p: Platform,
  id: string,
  current: string,
): Promise<HintRsp> {
  const puzzle = await puzzleById(db, id, p.now())
  if (!puzzle) return {fold: null, restart: false}
  const official = decodeFolds(puzzle.folds)!
  const user = await p.user()
  if (user) await db.hIncrBy(`hint:${id}`, user, 1)
  const mine = decodeFolds(current)
  const sheet = mine ? replay(mine) : null
  if (!sheet) return {fold: encodeFolds(official.slice(0, 1)), restart: true}
  const sig = signature(sheet)
  // Walk the official solution; if the player's paper looks like step i, suggest step i + 1.
  let s = newSheet()
  for (let i = 0; i < official.length; i++) {
    if (signature(s) === sig) {
      const next = fold(sheet, official[i]!)
      const want = fold(s, official[i]!)
      if (next && want && signature(next) === signature(want))
        return {fold: encodeFolds([official[i]!]), restart: false}
    }
    s = fold(s, official[i]!)!
  }
  return {fold: encodeFolds(official.slice(0, 1)), restart: true}
}

export async function archive(db: Store, p: Platform): Promise<ArchiveRsp> {
  const today = dayNumber(p.now())
  const user = await p.user()
  const days: ArchiveRsp['days'] = []
  for (let n = today; n >= Math.max(1, today - 59); n--) {
    const d = dailyPuzzle(n)
    const day: ArchiveRsp['days'][number] = {
      n,
      date: d.date!,
      name: d.name,
      par: d.par,
      sig: d.sig,
      color: d.color,
    }
    if (user) {
      const raw = await db.hGet(`res:${d.id}`, user)
      if (raw) day.result = JSON.parse(raw) as Result
    }
    days.push(day)
  }
  return {days}
}

export function resultText(
  puzzle: PuzzleView,
  r: Result,
  streak: number,
): string {
  const stars = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars)
  const head =
    puzzle.kind === 'daily'
      ? `Crease #${puzzle.n} · ${puzzle.name}`
      : `Crease · “${puzzle.name}” by u/${puzzle.author}`
  const secs = Math.round(r.ms / 1000)
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  const bits = [
    `${stars} ${r.folds} fold${r.folds === 1 ? '' : 's'} (par ${puzzle.par})`,
    time,
  ]
  if (r.clean) bits.push('clean sheet')
  if (streak > 1) bits.push(`🔥 ${streak}-day streak`)
  return `${head}\n\n${bits.join(' · ')}`
}

export async function comment(
  db: Store,
  p: Platform,
  id: string,
): Promise<ActionRsp> {
  const user = await p.user()
  if (!user) return {ok: false, message: 'Log in to comment your result.'}
  const puzzle = await puzzleById(db, id, p.now())
  if (!puzzle) return {ok: false, message: 'Unknown puzzle.'}
  const raw = await db.hGet(`res:${id}`, user)
  if (!raw) return {ok: false, message: 'Solve it first.'}
  if (await db.hGet(`cm:${id}`, user))
    return {ok: false, message: 'You already shared this one.'}
  const u = await db.hGetAll(`u:${user}`)
  const url = await p.comment(
    resultText(view(puzzle), JSON.parse(raw) as Result, Number(u.streak ?? 0)),
  )
  await db.hSet(`cm:${id}`, {[user]: '1'})
  const rsp: ActionRsp = {ok: true, message: 'Result posted.'}
  if (url) rsp.url = url
  return rsp
}

export function cleanName(name: string): string {
  return name
    .replace(/[<>]/g, '')
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
}

export async function publish(
  db: Store,
  p: Platform,
  folds: string,
  rawName: string,
): Promise<ActionRsp> {
  const user = await p.user()
  if (!user) return {ok: false, message: 'Log in to post a puzzle.'}
  const name = cleanName(rawName)
  if (name.length < 2) return {ok: false, message: 'Give your fold a name.'}
  const seq = decodeFolds(folds)
  if (!seq || seq.length < 2 || seq.length > 8)
    return {ok: false, message: 'Use between 2 and 8 folds.'}
  const sheet = replay(seq)
  if (!sheet) return {ok: false, message: 'Those folds could not be replayed.'}
  const sig = signature(sheet)
  const cov = coverage(sig)
  if (cov.front + cov.back < 1)
    return {ok: false, message: 'That shape is too small.'}
  const today = dayNumber(p.now())
  const day = `pub:${user}:${today}`
  if (Number((await db.get(day)) ?? 0) >= 5)
    return {ok: false, message: 'You can post 5 puzzles a day.'}
  const quick = shortest(sig, Math.min(seq.length - 1, 3), 150_000)
  const par = quick !== null && quick > 0 ? quick : seq.length
  const id = `u${await db.incrBy('ugc:next', 1)}`
  const color = (await db.incrBy('ugc:color', 1)) % PAPERS.length
  await db.hSet(`ugc:${id}`, {
    folds: encodeFolds(seq),
    name,
    author: user,
    par: String(par),
    sig,
    color: String(color),
    at: String(p.now()),
  })
  const post = await p.createPost(
    `Fold this: “${name}” by u/${user} · par ${par}`,
    true,
  )
  await db.set(`post:${post.id}`, id)
  await db.hSet(`ugc:${id}`, {post: post.id})
  await db.incrBy(day, 1)
  return {ok: true, message: 'Your puzzle is posted.', url: post.url}
}

export async function ensureDailyPost(
  db: Store,
  p: Platform,
  n = dayNumber(p.now()),
): Promise<{id: string; url: string; created: boolean}> {
  const existing = await db.get(`dpost:${n}`)
  if (existing)
    return {
      id: existing,
      url: (await db.get(`dpost:${n}:url`)) ?? '',
      created: false,
    }
  const d = dailyPuzzle(n)
  const when = new Date(EPOCH + (n - 1) * DAY_MS).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
  const post = await p.createPost(`Crease #${n} · ${d.name} · ${when}`, false)
  await db.set(`dpost:${n}`, post.id)
  await db.set(`dpost:${n}:url`, post.url)
  await db.set(`post:${post.id}`, d.id)
  return {...post, created: true}
}

export async function subscribe(p: Platform): Promise<ActionRsp> {
  if (!(await p.user())) return {ok: false, message: 'Log in to join.'}
  await p.subscribe()
  return {ok: true, message: `Joined r/${p.subreddit}. See you tomorrow.`}
}
