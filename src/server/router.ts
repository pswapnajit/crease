// Maps /api and /internal routes to game logic. Shared by the Devvit server and the local dev server.
import * as L from './logic.ts'

export type Reply = {status: number; json: unknown}
const ok = (json: unknown): Reply => ({status: 200, json})

export async function route(
  method: string,
  path: string,
  query: URLSearchParams,
  body: () => Promise<Record<string, unknown>>,
  db: L.Store,
  p: L.Platform,
): Promise<Reply> {
  switch (`${method} ${path}`) {
    case 'GET /api/init': {
      const id = query.get('id')
      if (id) {
        const puzzle = await L.puzzleById(db, id, p.now())
        if (!puzzle)
          return {status: 404, json: {error: 'unknown puzzle', status: 404}}
        return ok(await L.init(db, p, puzzle.id))
      }
      return ok(await L.init(db, p))
    }
    case 'POST /api/start':
      return ok(await L.start(db, p, String((await body()).id)))
    case 'POST /api/solve': {
      const b = await body()
      return ok(
        await L.solve(db, p, {
          id: String(b.id ?? ''),
          folds: String(b.folds ?? ''),
          creases: Number(b.creases) || 0,
          ms: Number(b.ms) || 0,
          hints: Number(b.hints) || 0,
        }),
      )
    }
    case 'POST /api/hint': {
      const b = await body()
      return ok(await L.hint(db, p, String(b.id), String(b.folds ?? '')))
    }
    case 'GET /api/archive':
      return ok(await L.archive(db, p))
    case 'POST /api/comment':
      return ok(await L.comment(db, p, String((await body()).id)))
    case 'POST /api/subscribe':
      return ok(await L.subscribe(p))
    case 'POST /api/publish': {
      const b = await body()
      return ok(
        await L.publish(db, p, String(b.folds ?? ''), String(b.name ?? '')),
      )
    }
    // ---- Devvit hooks
    case 'POST /internal/on/app/install':
    case 'POST /internal/scheduler/daily': {
      await L.ensureDailyPost(db, p)
      return ok({status: 'ok'})
    }
    case 'POST /internal/menu/daily': {
      const r = await L.ensureDailyPost(db, p)
      return ok({
        showToast: {
          text: r.created
            ? 'Today’s Crease is posted.'
            : 'Today’s Crease was already posted.',
          appearance: 'success',
        },
        navigateTo: r.url,
      })
    }
    default:
      return {status: 404, json: {error: 'not found', status: 404}}
  }
}
