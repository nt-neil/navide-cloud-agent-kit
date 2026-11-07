import { createPluginCapabilityClient } from '@navide/plugin-sdk'
import type { CloudAgentHost, WebViewInfo } from '../engine/types.js'

/**
 * Typed wrapper over the view-side `web.*` capability methods. The SDK does not
 * type `web.*` yet (its PublicMethodParams lacks them), so calls go through a cast.
 * `web.cdp` is the C5 method added in Navide 0.2.39: {viewId, method, params?} → {result}.
 */
export interface WebClient {
  list(): Promise<WebViewInfo[]>
  create(space: string, url?: string): Promise<string>
  attach(viewId: string, rect: { x: number; y: number; width: number; height: number }): Promise<void>
  detach(viewId: string): Promise<void>
  navigate(viewId: string, to: { url: string } | { action: 'back' | 'forward' | 'reload' | 'stop' }): Promise<void>
  setOwner(viewId: string, owner: 'agent' | 'user'): Promise<void>
  takeControl(viewId: string): Promise<void>
  returnControl(viewId: string): Promise<void>
  close(viewId: string): Promise<void>
  clearData(): Promise<void>
  cdp(viewId: string, method: string, params?: Record<string, unknown>): Promise<unknown>
  onChanged(listener: (views: WebViewInfo[]) => void): { dispose(): void }
}

type Ctx = ReturnType<typeof createPluginCapabilityClient>

export function createWebClient(ctx: Ctx = createPluginCapabilityClient()): WebClient {
  const invoke = ctx.capabilities.invoke as unknown as (method: string, params: Record<string, unknown>) => Promise<any>
  const subscribe = ctx.events.subscribe as unknown as (event: string, l: (p: any) => void) => { dispose(): void }
  return {
    list: async () => ((await invoke('web.list', {})) as { views: WebViewInfo[] }).views,
    create: async (space, url) => ((await invoke('web.create', url ? { space, url } : { space })) as { viewId: string }).viewId,
    attach: async (viewId, rect) => void (await invoke('web.attach', { viewId, rect })),
    detach: async (viewId) => void (await invoke('web.detach', { viewId })),
    navigate: async (viewId, to) => void (await invoke('web.navigate', { viewId, ...to })),
    setOwner: async (viewId, owner) => void (await invoke('web.setOwner', { viewId, owner })),
    takeControl: async (viewId) => void (await invoke('web.takeControl', { viewId })),
    returnControl: async (viewId) => void (await invoke('web.returnControl', { viewId })),
    close: async (viewId) => void (await invoke('web.close', { viewId })),
    clearData: async () => void (await invoke('web.clearData', {})),
    cdp: async (viewId, method, params) => ((await invoke('web.cdp', params ? { viewId, method, params } : { viewId, method })) as { result: unknown }).result,
    onChanged: (listener) => subscribe('web.changed', (p: { views: WebViewInfo[] }) => listener(p.views)),
  }
}

/** Engine host bound to the single view (by space) this plugin drives. */
export function createEngineHost(web: WebClient, space: string): CloudAgentHost & { current: WebViewInfo | null; set(v: WebViewInfo | null): void } {
  return {
    current: null,
    set(v) {
      this.current = v
    },
    async view() {
      if (this.current) return this.current
      const v = (await web.list()).find((x) => x.space === space) ?? null
      this.current = v
      return v
    },
    cdp: (viewId, method, params) => web.cdp(viewId, method, params),
  }
}
