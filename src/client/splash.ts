// Inline launch screen shown in the feed: today's target, the community's numbers, and one button.
import {type InitRsp, PAPERS} from '../shared/api.ts'
import {SIZE} from '../shared/fold.ts'
import {getJson} from './net.ts'
import {expand} from './platform.ts'
import {drawTarget} from './render.ts'

const $ = (id: string) => document.getElementById(id)!
const art = $('art') as HTMLCanvasElement
let data: InitRsp | undefined

function draw(): void {
  const r = art.getBoundingClientRect()
  const dpr = Math.min(2, devicePixelRatio || 1)
  art.width = Math.round(r.width * dpr)
  art.height = Math.round(r.height * dpr)
  const g = art.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  // mat grid
  g.clearRect(0, 0, r.width, r.height)
  const cell = Math.min(r.width, r.height) / 6
  const ox = r.width / 2 - cell * 3
  const oy = r.height / 2 - cell * 3
  g.strokeStyle = 'rgba(214,236,222,0.13)'
  g.beginPath()
  for (let i = -6; i <= 12; i++) {
    g.moveTo(ox + i * cell, 0)
    g.lineTo(ox + i * cell, r.height)
    g.moveTo(0, oy + i * cell)
    g.lineTo(r.width, oy + i * cell)
  }
  g.stroke()
  if (!data) return
  const pad = cell * 0.55
  g.save()
  g.translate(r.width / 2, r.height / 2)
  g.rotate(-0.06)
  g.translate(-r.width / 2, -r.height / 2)
  // the folded sheet waiting on the mat
  drawTarget(
    g,
    data.puzzle.sig,
    data.puzzle.color,
    {x: pad, y: pad, w: r.width - pad * 2, h: r.height - pad * 2},
    [0, 0, SIZE, SIZE],
    {
      shadow: true,
    },
  )
  g.restore()
}

async function boot(): Promise<void> {
  try {
    data = await getJson<InitRsp>('api/init')
  } catch (err) {
    console.error(err)
    $('s-meta').textContent = 'Tap to open the sheet'
    return
  }
  const p = data.puzzle
  document.documentElement.style.setProperty(
    '--paper',
    PAPERS[p.color % PAPERS.length]!.front,
  )
  if (p.kind === 'daily') {
    $('s-title').textContent = `#${p.n} · ${p.name}`
    const d = new Date(`${p.date}T00:00:00Z`).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })
    $('s-meta').textContent = `${d} · par ${p.par}`
  } else {
    $('s-title').textContent = `“${p.name}”`
    $('s-meta').textContent = `A fold by u/${p.author} · par ${p.par}`
  }
  const s = data.stats
  const atPar = Object.entries(s.hist).reduce(
    (a, [k, v]) => a + (Number(k) <= p.par ? v : 0),
    0,
  )
  $('s-stats').textContent = s.solves
    ? `${s.solves.toLocaleString()} folded · ${Math.round((atPar / s.solves) * 100)}% at par`
    : 'Be the first to fold it'
  const me = data.me
  if (me.result) {
    $('play').textContent = 'See results'
    $('s-me').textContent =
      `You solved it ${'★'.repeat(me.result.stars)}${'☆'.repeat(3 - me.result.stars)} in ${me.result.folds} folds`
  } else if (me.streak > 0 && p.kind === 'daily') {
    $('s-me').textContent = `${me.streak}-day streak. Keep it going.`
  } else {
    $('s-me').textContent = 'Drag the paper to fold it. Takes about a minute.'
  }
  draw()
}

$('play').addEventListener('click', ev => expand(ev, 'game'))
art.addEventListener('click', ev => expand(ev, 'game'))
addEventListener('resize', draw)
draw()
void boot()
