import fs from 'node:fs'
import {shortest} from '../src/shared/fold.ts'

const all: any[] = JSON.parse(fs.readFileSync('tools/out/all.json', 'utf8'))
for (const id of process.argv.slice(2)) {
  const c = all.find(p => p.id === id)
  const r = shortest(c.sig, c.k - 1, 3_000_000)
  console.log(id, c.k, r === null ? 'proven' : r)
}
