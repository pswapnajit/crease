import {once} from 'node:events'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {context, reddit, redis} from '@devvit/web/server'
import type {Platform, Store} from './logic.ts'
import {route} from './router.ts'

const db = redis as unknown as Store

function platform(): Platform {
  return {
    now: () => Date.now(),
    postId: context.postId,
    subreddit: context.subredditName,
    async user() {
      if (!context.userId) return undefined
      return context.username ?? (await reddit.getCurrentUsername())
    },
    avatar: user => reddit.getSnoovatarUrl(user),
    async comment(text) {
      if (!context.postId) return undefined
      const c = await reddit.submitComment({
        id: context.postId,
        text,
        runAs: 'USER',
      })
      return c.permalink ? `https://www.reddit.com${c.permalink}` : undefined
    },
    async createPost(title, asUser) {
      const post = await reddit.submitCustomPost(
        asUser
          ? {
              subredditName: context.subredditName!,
              title,
              entry: 'default',
              runAs: 'USER',
              userGeneratedContent: {text: title},
            }
          : {subredditName: context.subredditName!, title, entry: 'default'},
      )
      return {id: post.id, url: post.url}
    },
    async subscribe() {
      await reddit.subscribeToCurrentSubreddit()
    },
  }
}

export async function onReq(
  req: IncomingMessage,
  rsp: ServerResponse,
): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', 'http://x')
    const r = await route(
      req.method ?? 'GET',
      url.pathname,
      url.searchParams,
      () => readJson(req),
      db,
      platform(),
    )
    writeJson(r.status, r.json, rsp)
  } catch (err) {
    const msg = `server error; ${err instanceof Error ? err.stack : err}`
    console.error(msg)
    writeJson(500, {error: 'server error', status: 500}, rsp)
  }
}

async function readJson(
  req: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = []
  req.on('data', chunk => chunks.push(chunk))
  await once(req, 'end')
  const text = `${Buffer.concat(chunks)}`
  const v: unknown = text ? JSON.parse(text) : {}
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
}

function writeJson(status: number, json: unknown, rsp: ServerResponse): void {
  const body = JSON.stringify(json)
  rsp.writeHead(status, {
    'Content-Length': Buffer.byteLength(body),
    'Content-Type': 'application/json',
  })
  rsp.end(body)
}
