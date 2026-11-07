export interface ShellStrings {
  open: string
  openHint: string
  signedIn: string
  signedOut: string
  idle: string
  busy: string
  talking: string
  userInControl: string
  allowAgents: string
  stopAgents: string
  takeOver: string
  returnToAgents: string
  reload: string
  signOutClear: string
  confirmClear: string
  cancel: string
  googleHint: string
  challengeHint: string
  signedOutHint: string
  cdpMissing: string
  toolRunning: (tool: string, seconds: number) => string
  lastReply: (time: string) => string
  waitingForCalls: string
  agentsOffHint: string
  webhookMissing: string
  runsPending: (n: number) => string
  webhookIntro: string
  webhookUrl: string
  webhookKey: string
  webhookCallback: string
  webhookSave: string
  webhookSaved: (host: string, encrypted: boolean) => string
  webhookReplace: string
  webhookRemove: string
  kindPending: (kind: string) => string
}

const en: ShellStrings = {
  open: 'Open',
  openHint: 'Click Open to load the site here. Nothing is loaded until you do.',
  signedIn: 'Signed in',
  signedOut: 'Signed out',
  idle: 'Idle',
  busy: 'Busy',
  talking: 'In conversation',
  userInControl: 'You are in control',
  allowAgents: 'Let agents use this',
  stopAgents: 'Stop agent access',
  takeOver: 'Take over',
  returnToAgents: 'Return to agents',
  reload: 'Reload',
  signOutClear: 'Sign out and clear',
  confirmClear: 'Clear all cookies and site data for this plugin?',
  cancel: 'Cancel',
  googleHint: 'Google may refuse sign-in inside embedded browsers. If it does, sign in with email/password, or use the site in your system browser.',
  challengeHint: 'The site is showing a bot check. Solve it yourself here; agent tools return "challenge" until it is gone.',
  signedOutHint: 'Sign in here yourself. Agent tools return "signed-out" until you do.',
  cdpMissing: 'This Navide build has no web.cdp, so agent tools cannot drive the page (needs Navide 0.2.39 or later).',
  toolRunning: (tool, s) => `Tool ${tool} running ${s}s`,
  lastReply: (t) => `Last reply ${t}`,
  waitingForCalls: 'Waiting for tool calls',
  agentsOffHint: 'Agent tools return "user-in-control" until you click "Let agents use this".',
  webhookMissing: 'Webhook not set',
  runsPending: (n) => `${n} run(s) awaiting reply`,
  webhookIntro: 'Paste the webhook URL and key from the service. Navide stores them encrypted on this machine (never synced, never returned to agents); if this machine has no secure storage they are kept in memory for this session only. Anyone with the key can start runs on your account.',
  webhookUrl: 'Webhook URL',
  webhookKey: 'Key',
  webhookCallback: 'Callback URL for replies (optional)',
  webhookSave: 'Save',
  webhookSaved: (host, enc) =>
    enc
      ? `Webhook saved (${host}); the key is stored encrypted on this machine and hidden.`
      : `Webhook set for this session only (${host}): this machine has no secure storage, so the key is kept in memory and must be pasted again after a reload.`,
  webhookReplace: 'Replace',
  webhookRemove: 'Remove key',
  kindPending: (k) => `This plugin's ${k} adapter is not enabled in this kit version; the site is shown for you to use by hand.`,
}

const zhTW: ShellStrings = {
  open: '開啟',
  openHint: '按「開啟」才會在這裡載入網站；在那之前不會載入任何東西。',
  signedIn: '已登入',
  signedOut: '未登入',
  idle: '閒置',
  busy: '忙碌',
  talking: '對話中',
  userInControl: '你正在操作',
  allowAgents: '交給 agent 使用',
  stopAgents: '停止 agent 使用',
  takeOver: '我來接手',
  returnToAgents: '交還 agent',
  reload: '重新整理',
  signOutClear: '登出並清除',
  confirmClear: '確定清除這個外掛的所有 cookie 與網站資料？',
  cancel: '取消',
  googleHint: 'Google 可能拒絕在嵌入式瀏覽器登入；若被擋，請改用 email／密碼登入，或在系統瀏覽器使用該站。',
  challengeHint: '網站正在做人機驗證，請在這裡親手完成；完成前 agent 工具一律回 challenge。',
  signedOutHint: '請在這裡親手登入；登入前 agent 工具一律回 signed-out。',
  cdpMissing: '這版 Navide 沒有 web.cdp，agent 工具無法操作頁面（需要 Navide 0.2.39 以上）。',
  toolRunning: (tool, s) => `工具 ${tool} 進行中 ${s} 秒`,
  lastReply: (t) => `上次回覆 ${t}`,
  waitingForCalls: '等待工具呼叫',
  agentsOffHint: '按「交給 agent 使用」之前，agent 工具一律回 user-in-control。',
  webhookMissing: '尚未設定 webhook',
  runsPending: (n) => `${n} 個任務等待回覆`,
  webhookIntro: '貼上服務提供的 webhook 網址與金鑰。Navide 會把它們加密存在這台電腦（不同步、不回傳給任何 agent）；這台電腦若沒有安全儲存，就只存在本次工作階段的記憶體。拿到金鑰的人都能用你的帳號啟動任務。',
  webhookUrl: 'Webhook 網址',
  webhookKey: '金鑰',
  webhookCallback: '回覆的回呼網址（選填）',
  webhookSave: '儲存',
  webhookSaved: (host, enc) =>
    enc
      ? `已儲存 webhook（${host}），金鑰已加密存在這台電腦並隱藏。`
      : `本次工作階段已設定 webhook（${host}）：這台電腦沒有安全儲存，金鑰只存在記憶體，重新載入後要重貼。`,
  webhookReplace: '更換',
  webhookRemove: '移除金鑰',
  kindPending: (k) => `這個外掛的 ${k} 型適配器在這版 kit 尚未啟用；網站只供你親手操作。`,
}

export function stringsFor(locale?: string): ShellStrings {
  const l = locale ?? (typeof navigator !== 'undefined' ? navigator.language : 'en')
  return /^zh/i.test(l) ? zhTW : en
}
