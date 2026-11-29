import fs from 'node:fs'
import {sigTriangles} from '../src/shared/fold.ts'

const all: any[] = JSON.parse(fs.readFileSync('tools/out/all.json', 'utf8'))
const by = new Map(all.map(p => [p.id, p]))
const picks = fs
  .readFileSync('tools/pick.txt', 'utf8')
  .trim()
  .split('\n')
  .map(l => {
    const [id, ...n] = l.split(' ')
    return {id, name: n.join(' ')}
  })
const svg = (sig: string) => {
  const tri = sigTriangles(sig)
  const poly = (c: number, f: string) =>
    tri
      .filter(t => t.color === c)
      .map(
        t =>
          `<polygon points="${t.pts.map(p => p.join(',')).join(' ')}" fill="${f}" stroke="${f}" stroke-width="0.02"/>`,
      )
      .join('')
  return `<svg viewBox="-0.2 -0.2 4.4 4.4" width="118" height="118">${poly(1, '#2f4f9b')}${poly(2, '#f3ead6')}</svg>`
}
const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
fs.writeFileSync(
  'public/dev-contact.html',
  `<!doctype html><meta charset=utf-8><style>body{background:#26453a;color:#f7f0e1;font:11px system-ui;margin:4px}div{display:inline-block;margin:3px;text-align:center;width:124px}</style>` +
    picks
      .map((p, i) => {
        const c = by.get(p.id)
        if (!c) return `<div>MISSING ${p.id}</div>`
        return `<div>${svg(c.sig)}<br>#${i + 1} ${days[i % 7]} · ${p.name} · ${c.par}</div>`
      })
      .join(''),
)
console.log(
  picks.map((p, i) => `${i + 1}:${days[i % 7]}:${by.get(p.id)?.par}`).join(' '),
)
