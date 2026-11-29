// Small synthesized paper sounds. Nothing plays until the player has touched the game, the mute
// choice is remembered, and everything goes quiet when the tab is hidden.
let ctx: AudioContext | undefined
let muted = readMuted()

function readMuted(): boolean {
  try {
    return localStorage.getItem('crease:muted') === '1'
  } catch {
    return false
  }
}

export function isMuted(): boolean {
  return muted
}

export function setMuted(m: boolean): void {
  muted = m
  try {
    localStorage.setItem('crease:muted', m ? '1' : '0')
  } catch {
    /* storage may be unavailable */
  }
  if (m) void ctx?.suspend()
  else void ctx?.resume()
}

/** Call from a user gesture. */
export function unlock(): void {
  if (!ctx) {
    try {
      ctx = new AudioContext()
    } catch {
      return
    }
  }
  if (!muted) void ctx.resume()
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) void ctx?.suspend()
  else if (!muted) void ctx?.resume()
})

let noiseBuf: AudioBuffer | undefined
function noise(c: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  return noiseBuf
}

function burst(
  freq: number,
  q: number,
  dur: number,
  gain: number,
  delay = 0,
): void {
  if (!ctx || muted || ctx.state !== 'running') return
  const t = ctx.currentTime + delay
  const src = ctx.createBufferSource()
  src.buffer = noise(ctx)
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = freq
  f.Q.value = q
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(ctx.destination)
  src.start(t, Math.random() * 0.3)
  src.stop(t + dur + 0.02)
}

function tone(freq: number, dur: number, gain: number, delay = 0): void {
  if (!ctx || muted || ctx.state !== 'running') return
  const t = ctx.currentTime + delay
  const o = ctx.createOscillator()
  o.type = 'sine'
  o.frequency.value = freq
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + dur + 0.02)
}

/** Soft rustle when a fold line snaps to a new crease. */
export function tick(): void {
  burst(5200, 1.2, 0.045, 0.05)
}

/** The fold pressed flat: a crisp crackle and a low thump. */
export function crease(): void {
  burst(3200, 0.9, 0.11, 0.22)
  burst(1400, 0.7, 0.16, 0.12, 0.015)
  burst(260, 0.8, 0.12, 0.18, 0.01)
}

export function unfold(): void {
  burst(2400, 0.8, 0.14, 0.1)
}

export function win(): void {
  tone(659.25, 0.5, 0.08)
  tone(987.77, 0.7, 0.07, 0.11)
  tone(1318.5, 0.9, 0.05, 0.22)
}

export function buzz(): void {
  navigator.vibrate?.(6)
}
