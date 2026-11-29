// Checks that no daily can be solved in fewer folds than its par (depth-limited search).
import {DAILY} from '../src/server/puzzles.ts'
import {decodeFolds, replay, shortest, signature} from '../src/shared/fold.ts'

for (const [i, d] of DAILY.entries()) {
  const sig = signature(replay(decodeFolds(d.folds)!)!)
  const t = Date.now()
  const r = shortest(sig, d.par - 1, Number(process.env.BUDGET ?? 3_000_000))
  console.log(
    `#${i + 1} ${d.name} par ${d.par}: ${r === null ? 'proven' : r === -1 ? 'budget' : `SHORTER ${r}`} (${Date.now() - t}ms)`,
  )
}
