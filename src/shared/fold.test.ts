import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  area,
  coverage,
  decodeFolds,
  encodeFolds,
  fold,
  legalFolds,
  newSheet,
  replay,
  shortest,
  signature,
} from './fold.ts'

const total = (s: ReturnType<typeof newSheet>) =>
  s.reduce((a, f) => a + area(f.pts), 0)

test('folding conserves paper area', () => {
  const s = replay(decodeFolds('x2+ d3- y3-')!)!
  assert.ok(s)
  assert.equal(total(s), 16)
})

test('a half fold shows the back on the folded half', () => {
  const s = fold(newSheet(), {k: 'x', c: 2, s: 1})!
  const cov = coverage(signature(s))
  assert.deepEqual(cov, {front: 0, back: 8})
})

test('folding a corner over shows a back-coloured triangle on the front', () => {
  const s = fold(newSheet(), {k: 'd', c: 1, s: -1})!
  const cov = coverage(signature(s))
  assert.equal(cov.back, 0.5)
  assert.equal(cov.front, 15)
})

test('fold that misses the sheet is rejected', () => {
  assert.equal(fold(newSheet(), {k: 'x', c: 5, s: 1}), null)
  assert.equal(fold(newSheet(), {k: 'x', c: 0, s: 1}), null)
})

test('encode and decode round trip', () => {
  const f = decodeFolds('x2+ d-3- e1+')!
  assert.equal(encodeFolds(f), 'x2+ d-3- e1+')
  assert.equal(decodeFolds('nope'), null)
})

test('the same shape reached two ways has the same signature', () => {
  // folding the left half right, or the right half left, then flipping order of two halvings
  const a = signature(replay(decodeFolds('x2- y2-')!)!)
  const b = signature(replay(decodeFolds('y2- x2-')!)!)
  assert.equal(a, b)
})

test('shortest finds the par of a two-fold shape', () => {
  const target = signature(replay(decodeFolds('d1- d7+')!)!)
  assert.equal(shortest(target, 3), 2)
})

test('a 4x4 sheet has 40 first folds', () => {
  assert.equal(legalFolds(newSheet()).length, 40)
})
