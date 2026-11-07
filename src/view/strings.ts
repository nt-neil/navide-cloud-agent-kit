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
  webhookSaved: (host: string) => string
  webhookReplace: string
  webhookRemove: string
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
  webhookIntro: 'Paste the webhook URL and key from the service. They stay in this plugin\'s Navide storage, are never shown again and are never returned to agents. Anyone with the key can start runs on your account.',
  webhookUrl: 'Webhook URL',
  webhookKey: 'Key',
  webhookCallback: 'Callback URL for replies (optional)',
  webhookSave: 'Save',
  webhookSaved: (host) => `Webhook saved (${host}). The key is stored and hidden.`,
  webhookReplace: 'Replace',
  webhookRemove: 'Remove key',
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
  webhookIntro: '貼上服務提供的 webhook 網址與金鑰。它們只存在這個外掛的 Navide 儲存區，之後不會再顯示，也不會回傳給任何 agent。拿到金鑰的人都能用你的帳號啟動任務。',
  webhookUrl: 'Webhook 網址',
  webhookKey: '金鑰',
  webhookCallback: '回覆的回呼網址（選填）',
  webhookSave: '儲存',
  webhookSaved: (host) => `已儲存 webhook（${host}），金鑰已隱藏。`,
  webhookReplace: '更換',
  webhookRemove: '移除金鑰',
}

export function stringsFor(locale?: string): ShellStrings {
  const l = locale ?? (typeof navigator !== 'undefined' ? navigator.language : 'en')
  return /^zh/i.test(l) ? zhTW : en
}
