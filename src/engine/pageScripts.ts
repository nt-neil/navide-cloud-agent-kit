/**
 * Functions evaluated inside the site's page through `Runtime.evaluate`.
 * Each one is serialised with Function.prototype.toString, so it must be
 * self-contained: no imports, no closures, plain ES2020 only.
 */

export interface ProbeArgs {
  composer: string[]
  busy: string[]
  reply: string
  textSelector?: string
  extract: 'innerText' | 'textContent'
  signedOutSelectors: string[]
  challengeSelectors: string[]
}

export interface ProbeResult {
  url: string
  title: string
  composerFound: boolean
  composerText: string
  busy: boolean
  signedOutHit: boolean
  challengeHit: boolean
  replyCount: number
  lastReply: string
  badSelectors: string[]
}

export function pageProbe(a: ProbeArgs): ProbeResult {
  const bad: string[] = []
  const find = (list: string[]): Element | null => {
    for (const s of list) {
      try {
        const el = document.querySelector(s)
        if (el) return el
      } catch (e) {
        bad.push(s)
      }
    }
    return null
  }
  const textOf = (el: Element | null, mode: string): string => {
    if (!el) return ''
    if ((el as HTMLTextAreaElement).value !== undefined && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT')) return (el as HTMLTextAreaElement).value
    const t = mode === 'textContent' ? el.textContent : (el as HTMLElement).innerText
    return (t == null ? el.textContent || '' : t).trim()
  }
  const composer = find(a.composer)
  let nodes: Element[] = []
  try {
    nodes = Array.prototype.slice.call(document.querySelectorAll(a.reply))
  } catch (e) {
    bad.push(a.reply)
  }
  let last: Element | null = nodes.length ? nodes[nodes.length - 1] : null
  if (last && a.textSelector) {
    try {
      last = last.querySelector(a.textSelector) || last
    } catch (e) {
      bad.push(a.textSelector)
    }
  }
  return {
    url: location.href,
    title: document.title,
    composerFound: !!composer,
    composerText: textOf(composer, 'textContent'),
    busy: !!find(a.busy),
    signedOutHit: !!find(a.signedOutSelectors),
    challengeHit: !!find(a.challengeSelectors),
    replyCount: nodes.length,
    lastReply: textOf(last, a.extract),
    badSelectors: bad,
  }
}

/** Focuses the composer and selects its current content so Input.insertText replaces it. */
export function pageFocusComposer(a: { composer: string[]; kind: string }): { found: boolean } {
  let el: HTMLElement | null = null
  for (const s of a.composer) {
    try {
      el = document.querySelector(s) as HTMLElement | null
    } catch (e) {
      el = null
    }
    if (el) break
  }
  if (!el) return { found: false }
  if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  el.focus()
  if (a.kind === 'textarea') {
    const ta = el as HTMLTextAreaElement
    if (typeof ta.select === 'function') ta.select()
  } else {
    const sel = window.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(el)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }
  return { found: true }
}

/** Clicks the first matching, enabled element. */
export function pageClick(a: { selectors: string[] }): { found: boolean; disabled: boolean } {
  for (const s of a.selectors) {
    let el: HTMLElement | null = null
    try {
      el = document.querySelector(s) as HTMLElement | null
    } catch (e) {
      el = null
    }
    if (!el) continue
    const disabled = (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true'
    if (disabled) return { found: true, disabled: true }
    el.click()
    return { found: true, disabled: false }
  }
  return { found: false, disabled: false }
}

/** Builds a `Runtime.evaluate` expression that calls `fn(args)`. */
export function expressionFor<A>(fn: (a: A) => unknown, args: A): string {
  return `(${fn.toString()})(${JSON.stringify(args)})`
}
