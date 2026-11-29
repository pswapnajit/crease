// Tiny JSON fetch helpers for the app's /api routes.
export async function getJson<T>(path: string): Promise<T> {
  const rsp = await fetch(path, {headers: {Accept: 'application/json'}})
  if (!rsp.ok)
    throw Error(
      `${path}: HTTP ${rsp.status} ${await rsp.text().catch(() => '')}`,
    )
  return (await rsp.json()) as T
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const rsp = await fetch(path, {
    method: 'POST',
    headers: {Accept: 'application/json', 'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  })
  if (!rsp.ok)
    throw Error(
      `${path}: HTTP ${rsp.status} ${await rsp.text().catch(() => '')}`,
    )
  return (await rsp.json()) as T
}

export function store<T>(key: string, value?: T): T | undefined {
  try {
    if (value === undefined) {
      const raw = localStorage.getItem(`crease:${key}`)
      return raw ? (JSON.parse(raw) as T) : undefined
    }
    localStorage.setItem(`crease:${key}`, JSON.stringify(value))
    return value
  } catch {
    return undefined
  }
}

export function forget(key: string): void {
  try {
    localStorage.removeItem(`crease:${key}`)
  } catch {
    /* ignore */
  }
}
