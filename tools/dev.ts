// Local dev server: serves public/ and the game API backed by an in-memory store.
// node --experimental-strip-types tools/dev.ts [port]  — add ?user=name to act as a logged-in player.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import type {Platform, Store} from '../src/server/logic.ts'
import {route} from '../src/server/router.ts'

const kv = new Map<string, string>()
const hashes = new Map<string, Map<string, string>>()
const zsets = new Map<string, Map<string, number>>()
function H(k: string): Map<string, string> {
  if (!hashes.has(k)) hashes.set(k, new Map())
  return hashes.get(k)!
}
function Z(k: string): Map<string, number> {
  if (!zsets.has(k)) zsets.set(k, new Map())
  return zsets.get(k)!
}
const sorted = (k: string) =>
  [...Z(k)]
    .map(([member, score]) => ({member, score}))
    .sort((a, b) => a.score - b.score)
const db: Store = {
  async get(k) {
    return kv.get(k)
  },
  async set(k, v) {
    kv.set(k, v)
  },
  async incrBy(k, n) {
    const v = Number(kv.get(k) ?? 0) + n
    kv.set(k, String(v))
    return v
  },
  async hGet(k, f) {
    return H(k).get(f)
  },
  async hGetAll(k) {
    return Object.fromEntries(H(k))
  },
  async hSet(k, vals) {
    for (const [f, v] of Object.entries(vals)) H(k).set(f, v)
  },
  async hSetNX(k, f, v) {
    if (H(k).has(f)) return 0
    H(k).set(f, v)
    return 1
  },
  async hIncrBy(k, f, n) {
    const v = Number(H(k).get(f) ?? 0) + n
    H(k).set(f, String(v))
    return v
  },
  async zAdd(k, ...ms) {
    for (const m of ms) Z(k).set(m.member, m.score)
  },
  async zRange(k, a, b, o) {
    const s = sorted(k)
    if (o.reverse) s.reverse()
    return s.slice(a, b + 1)
  },
  async zRank(k, m) {
    const i = sorted(k).findIndex(x => x.member === m)
    return i < 0 ? undefined : i
  },
  async zCard(k) {
    return Z(k).size
  },
}

// a few fake players so the leaderboard and histogram have something in them
const seedPlayers = async () => {
  const {solve} = await import('../src/server/logic.ts')
  const {dailyPuzzle} = await import('../src/server/logic.ts')
  const {dayNumber} = await import('../src/shared/api.ts')
  const d = dailyPuzzle(dayNumber(Date.now()))
  const names = [
    'paperwren',
    'origamist_42',
    'kami_ko',
    'valleyfold',
    'sqbase',
    'tsuru_daily',
    'creaselord',
    'fold_n_hold',
  ]
  for (const [i, n] of names.entries()) {
    const p = platformFor(n)
    await solve(db, p, {
      id: d.id,
      folds: d.folds,
      creases: d.par + (i % 3),
      ms: 25_000 + i * 9_000,
      hints: i === 7 ? 1 : 0,
    })
  }
}

let posts = 0
function platformFor(user: string | undefined, postId?: string): Platform {
  return {
    now: () => Date.now() + Number(process.env.SHIFT_DAYS ?? 0) * 86_400_000,
    postId,
    subreddit: 'crease_dev',
    async user() {
      return user
    },
    async avatar() {
      return undefined
    },
    async comment(text) {
      console.log('[comment]', text)
      return 'https://example.com/comment'
    },
    async createPost(title) {
      posts++
      console.log('[post]', title)
      return {
        id: `t3_dev${posts}`,
        url: `http://localhost:${port}/game.html?post=t3_dev${posts}`,
      }
    },
    async subscribe() {
      console.log('[subscribe]', user)
    },
  }
}

const port = Number(process.env.PORT ?? process.argv[2] ?? 5190)
const root = path.resolve('public')
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const ref = new URL(req.headers.referer ?? 'http://x/')
    if (
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/internal/')
    ) {
      const user = ref.searchParams.get('user') ?? undefined
      const post = ref.searchParams.get('post') ?? undefined
      const body = async () => {
        let s = ''
        for await (const c of req) s += c
        return s ? JSON.parse(s) : {}
      }
      try {
        const r = await route(
          req.method ?? 'GET',
          url.pathname,
          url.searchParams,
          body,
          db,
          platformFor(user, post),
        )
        res.writeHead(r.status, {'Content-Type': 'application/json'})
        res.end(JSON.stringify(r.json))
      } catch (err) {
        console.error(err)
        res.writeHead(500)
        res.end('{"error":"server"}')
      }
      return
    }
    const file = path.join(
      root,
      url.pathname === '/' ? 'game.html' : url.pathname,
    )
    if (!file.startsWith(root) || !fs.existsSync(file)) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    fs.createReadStream(file).pipe(res)
  })
  .listen(port, () => console.log(`crease dev on http://localhost:${port}`))

void seedPlayers()
