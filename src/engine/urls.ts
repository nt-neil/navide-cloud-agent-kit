/** Strips query string and fragment so tokens in URLs never leave the plugin. */
export function safeUrl(raw: string): string {
  try {
    const u = new URL(raw)
    return `${u.protocol}//${u.host}${u.pathname}`
  } catch {
    return ''
  }
}

export function hostMatches(host: string, patterns: readonly string[]): boolean {
  const h = host.toLowerCase()
  return patterns.some((p) => (p.startsWith('*.') ? h === p.slice(2) || h.endsWith(p.slice(1)) : h === p || h.endsWith(`.${p}`)))
}

export function isOnSite(raw: string, hosts: readonly string[]): boolean {
  try {
    return hostMatches(new URL(raw).hostname, hosts)
  } catch {
    return false
  }
}

export function urlSignedOut(raw: string, patterns: readonly string[] | undefined): boolean {
  if (!patterns?.length) return false
  return patterns.some((p) => new RegExp(p, 'i').test(raw))
}
