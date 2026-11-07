import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref, type PropType } from 'vue'
import { ADAPTER_DEFAULTS, type AdapterTable } from '../adapter/types.js'
import type { AdapterEngine } from '../engine/engine.js'
import type { Activity, AgentState, WebViewInfo } from '../engine/types.js'
import { safeUrl, urlSignedOut } from '../engine/urls.js'
import { stringsFor, type ShellStrings } from './strings.js'
import type { WebClient } from './webClient.js'

/**
 * View shell: title bar (site, URL, signed-in, idle/busy/in-conversation),
 * the embedded site (web.create + web.attach after the user clicks Open),
 * agent hand-off controls, Google/Cloudflare hints and "Sign out and clear".
 */
export const CloudAgentShell = defineComponent({
  name: 'CloudAgentShell',
  props: {
    adapter: { type: Object as PropType<AdapterTable>, required: true },
    engine: { type: Object as PropType<AdapterEngine>, required: true },
    web: { type: Object as PropType<WebClient>, required: true },
    host: { type: Object as PropType<{ set(v: WebViewInfo | null): void }>, required: true },
    space: { type: String, default: 'main' },
    pluginId: { type: String, required: true },
    disclosure: { type: String, default: '' },
    locale: { type: String, default: undefined },
    /** false = display-only: no agent hand-off controls, no probing. */
    tools: { type: Boolean, default: true },
  },
  setup(props) {
    const t: ShellStrings = stringsFor(props.locale)
    const view = ref<WebViewInfo | null>(null)
    const activity = ref<Activity>({ phase: 'idle' })
    const probed = ref<AgentState | null>(null)
    const cdpMissing = ref(false)
    const confirming = ref(false)
    const error = ref('')
    const tick = ref(0)
    const slot = ref<HTMLElement | null>(null)
    const disposers: Array<() => void> = []

    const setView = (v: WebViewInfo | null) => {
      view.value = v
      props.host.set(v)
    }

    const agentInControl = computed(() => view.value?.owner === 'agent' && view.value?.control === 'agent')
    const signedOut = computed(() => {
      if (!view.value) return false
      if (urlSignedOut(view.value.url, props.adapter.signedOut.urlPatterns)) return true
      return probed.value === 'signed-out'
    })
    const challenge = computed(() => {
      const title = view.value?.title ?? ''
      const pats = props.adapter.challenge?.titlePatterns ?? ADAPTER_DEFAULTS.challengeTitlePatterns
      return probed.value === 'challenge' || pats.some((p) => new RegExp(p, 'i').test(title))
    })
    const onGoogle = computed(() => {
      try {
        return view.value ? new URL(view.value.url).hostname === 'accounts.google.com' : false
      } catch {
        return false
      }
    })
    const busy = computed(() => activity.value.phase !== 'idle' || probed.value === 'busy')

    async function run(fn: () => Promise<void>) {
      error.value = ''
      try {
        await fn()
      } catch (e) {
        const code = (e as { code?: string }).code
        error.value = code === 'USER_CANCELLED' ? '' : `${code ?? 'ERROR'}: ${(e as Error).message ?? ''}`.slice(0, 200)
      }
    }

    function rect() {
      const r = slot.value?.getBoundingClientRect()
      if (!r) return null
      return {
        x: Math.max(0, Math.round(r.left)),
        y: Math.max(0, Math.round(r.top)),
        width: Math.max(1, Math.round(r.width)),
        height: Math.max(1, Math.round(r.height)),
      }
    }

    async function attach() {
      const r = rect()
      if (view.value && r) await props.web.attach(view.value.viewId, r)
    }

    async function refreshProbe() {
      if (!props.tools || !view.value || !agentInControl.value || activity.value.phase !== 'idle') {
        probed.value = null
        return
      }
      const s = await props.engine.status()
      cdpMissing.value = s.detail === 'cdp-unavailable'
      probed.value = s.state
    }

    onMounted(async () => {
      await run(async () => {
        const existing = (await props.web.list()).find((v) => v.space === props.space) ?? null
        setView(existing)
        if (existing) await attach()
      })
      disposers.push(
        props.web.onChanged((views) => {
          setView(views.find((v) => v.space === props.space) ?? null)
        }).dispose,
      )
      disposers.push(props.engine.onActivity((a) => (activity.value = a)))
      if (typeof ResizeObserver !== 'undefined' && slot.value) {
        const ro = new ResizeObserver(() => void run(attach))
        ro.observe(slot.value)
        disposers.push(() => ro.disconnect())
      }
      const poll = setInterval(() => {
        tick.value++
        if (tick.value % 4 === 0) void refreshProbe().catch(() => undefined)
      }, 1000)
      disposers.push(() => clearInterval(poll))
    })
    onBeforeUnmount(() => disposers.forEach((d) => d()))

    // User gestures: each handler runs straight from a click so the Host sees the gesture.
    const open = () =>
      run(async () => {
        const id = await props.web.create(props.space, props.adapter.site.home)
        setView((await props.web.list()).find((v) => v.viewId === id) ?? null)
        await attach()
      })
    const allowAgents = () => run(async () => { if (view.value) await props.web.setOwner(view.value.viewId, 'agent') })
    const stopAgents = () => run(async () => { if (view.value) await props.web.setOwner(view.value.viewId, 'user') })
    const takeOver = () => run(async () => { if (view.value) await props.web.takeControl(view.value.viewId) })
    const giveBack = () => run(async () => { if (view.value) await props.web.returnControl(view.value.viewId) })
    const reload = () => run(async () => { if (view.value) await props.web.navigate(view.value.viewId, { action: 'reload' }) })
    const clear = () =>
      run(async () => {
        confirming.value = false
        await props.web.clearData()
        if (view.value) await props.web.navigate(view.value.viewId, { url: props.adapter.site.home })
      })

    const badge = (text: string, kind: string) => h('span', { class: `nca-badge nca-${kind}` }, text)
    const button = (text: string, onClick: () => void, kind = '') => h('button', { class: `nca-btn ${kind}`, type: 'button', onClick }, text)

    return () => {
      const v = view.value
      const a = activity.value
      const titleBar = h('header', { class: 'nca-title' }, [
        h('strong', { class: 'nca-site' }, props.adapter.site.name),
        h('span', { class: 'nca-url', title: v ? safeUrl(v.url) : '' }, v ? safeUrl(v.url).replace(/^https:\/\//, '') : ''),
        v ? badge(signedOut.value ? t.signedOut : t.signedIn, signedOut.value ? 'warn' : 'ok') : null,
        props.tools && v ? badge(agentInControl.value ? (busy.value ? t.busy : t.idle) : t.userInControl, busy.value ? 'busy' : 'muted') : null,
        a.phase !== 'idle' ? badge(t.talking, 'busy') : null,
        h('span', { class: 'nca-spacer' }),
        props.tools && v && v.owner === 'user' ? button(t.allowAgents, allowAgents, 'primary') : null,
        props.tools && v && agentInControl.value ? button(t.takeOver, takeOver) : null,
        props.tools && v && v.owner === 'agent' && v.control === 'user' ? button(t.returnToAgents, giveBack, 'primary') : null,
        props.tools && v && v.owner === 'agent' ? button(t.stopAgents, stopAgents) : null,
        v ? button('↻', reload, 'icon') : null,
        v ? button(t.signOutClear, () => (confirming.value = true), 'danger') : null,
      ])

      const hints = [
        confirming.value
          ? h('div', { class: 'nca-hint nca-confirm' }, [h('span', t.confirmClear), button(t.signOutClear, clear, 'danger'), button(t.cancel, () => (confirming.value = false))])
          : null,
        v && onGoogle.value ? h('div', { class: 'nca-hint' }, t.googleHint) : null,
        v && challenge.value ? h('div', { class: 'nca-hint nca-warn' }, t.challengeHint) : null,
        v && signedOut.value && !onGoogle.value ? h('div', { class: 'nca-hint' }, t.signedOutHint) : null,
        props.tools && v && v.owner === 'user' ? h('div', { class: 'nca-hint nca-muted' }, t.agentsOffHint) : null,
        cdpMissing.value ? h('div', { class: 'nca-hint nca-warn' }, t.cdpMissing) : null,
        error.value ? h('div', { class: 'nca-hint nca-warn' }, error.value) : null,
      ]

      const body = h('div', { class: 'nca-slot', ref: slot }, v ? [] : [
        h('div', { class: 'nca-empty' }, [
          h('p', t.openHint),
          button(t.open, open, 'primary'),
          props.disclosure ? h('p', { class: 'nca-disclosure' }, props.disclosure) : null,
        ]),
      ])

      void tick.value // re-render every second while a tool runs
      const footer = h('footer', { class: 'nca-footer' }, [
        h('span', `${props.pluginId}`),
        h('span', { class: 'nca-spacer' }),
        h(
          'span',
          a.phase !== 'idle'
            ? t.toolRunning(a.tool, Math.round((Date.now() - a.startedAt) / 1000))
            : a.lastReplyAt
              ? `${t.lastReply(new Date(a.lastReplyAt).toLocaleTimeString())} · ${t.waitingForCalls}`
              : t.waitingForCalls,
        ),
      ])

      return h('div', { class: 'nca-shell' }, [titleBar, ...hints, body, footer])
    }
  },
})
