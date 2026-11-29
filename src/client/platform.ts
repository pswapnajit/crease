// Reddit client effects, with plain-browser fallbacks so the game also runs in local development.
import * as devvit from '@devvit/web/client'

/** Devvit web views always run in an iframe inside Reddit; local development runs top-level. */
export const inReddit: boolean = (() => {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
})()

export function toast(text: string): void {
  if (inReddit) {
    try {
      devvit.showToast(text)
      return
    } catch {
      /* fall through to the in-page toast */
    }
  }
  const el = document.getElementById('toast')
  if (!el) return
  el.textContent = text
  el.classList.add('on')
  clearTimeout(Number(el.dataset.t))
  el.dataset.t = String(setTimeout(() => el.classList.remove('on'), 2600))
}

export function go(url: string): void {
  if (!inReddit) {
    location.href = url
    return
  }
  try {
    devvit.navigateTo(url)
  } catch {
    window.open(url, '_blank')
  }
}

export async function share(title: string, text: string): Promise<void> {
  if (inReddit) {
    try {
      await devvit.showShareSheet({title, text})
      return
    } catch {
      /* fall back to the clipboard */
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    toast('Result copied')
  } catch {
    toast('Could not share from here')
  }
}

export function login(): void {
  try {
    if (!inReddit) throw new Error('local')
    devvit.showLoginPrompt()
  } catch {
    toast('Log in to Reddit to save your streak')
  }
}

export function expand(ev: MouseEvent, entry: string): void {
  try {
    if (!inReddit) throw new Error('local')
    devvit.requestExpandedMode(ev, entry)
  } catch {
    location.href = `${entry}.html${location.search}`
  }
}

export function exitExpanded(ev: MouseEvent): void {
  try {
    if (!inReddit) throw new Error('local')
    devvit.exitExpandedMode(ev)
  } catch {
    location.href = `splash.html${location.search}`
  }
}

export function isExpanded(): boolean {
  try {
    if (!inReddit) return true
    return devvit.getWebViewMode() === 'expanded'
  } catch {
    return true
  }
}
