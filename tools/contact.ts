// Renders candidate puzzles as a contact sheet of SVG thumbnails for hand curation.
import fs from 'node:fs'
import {sigTriangles} from '../src/shared/fold.ts'

const files = process.argv.slice(3)
const all: any[] = files.flatMap(f =>
  JSON.parse(fs.readFileSync(f, 'utf8')).map((p: any, i: number) => ({
    ...p,
    id: `${f.split('/').pop()!.replace('.json', '')}${i}`,
  })),
)
const svg = (sig: string) => {
  const tri = sigTriangles(sig)
  const poly = (c: number, fill: string) =>
    tri
      .filter(t => t.color === c)
      .map(
        t =>
          `<polygon points="${t.pts.map(p => p.join(',')).join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="0.02"/>`,
      )
      .join('')
  return `<svg viewBox="-0.2 -0.2 4.4 4.4" width="66" height="66"><rect x="0" y="0" width="4" height="4" fill="none" stroke="#5b7a6c" stroke-width="0.02" stroke-dasharray="0.08"/>${poly(1, '#d8452b')}${poly(2, '#f3ead6')}</svg>`
}
const html = `<!doctype html><meta charset=utf-8><style>body{background:#26453a;color:#f7f0e1;font:10px system-ui;margin:4px}div{display:inline-block;margin:2px;text-align:center;width:70px}</style>${all
  .sort((a, b) => a.par - b.par)
  .map(
    p =>
      `<div>${svg(p.sig)}<br>${p.id} · par ${p.par}${p.proven ? '' : '?'}</div>`,
  )
  .join('')}`
fs.writeFileSync(process.argv[2]!, html)
fs.writeFileSync('tools/out/all.json', JSON.stringify(all))
console.log(all.length)
