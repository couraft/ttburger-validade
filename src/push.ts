import { api, VAPID_PUBLIC_KEY, DEMO, SUPABASE_URL } from './api'

function b64ToUint8(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export async function enablePush(): Promise<string> {
  if (!('Notification' in window)) return 'Este navegador não suporta notificações. No iPhone, adicione o app à Tela de Início primeiro.'
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return 'Permissão negada. Libere as notificações nas configurações do navegador.'
  if (DEMO || !pushSupported()) return 'Notificações locais ativadas (avisam enquanto o app estiver aberto).'
  const key = VAPID_PUBLIC_KEY || (await fetch(`${SUPABASE_URL}/functions/v1/notify-expiring?vapid=1`).then((r) => r.json())).publicKey
  if (!key) throw new Error('Servidor de notificações indisponível.')
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(key) }))
  await api.savePushSubscription(sub.toJSON())
  return 'Notificações ativadas neste aparelho.'
}

/** Aviso local enquanto o app está aberto (complementa o push do servidor). */
export async function localNotify(title: string, body: string, tag: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
  if (reg) reg.showNotification(title, { body, tag, icon: '/icon-192.png', badge: '/icon-192.png' })
  else new Notification(title, { body, tag })
}
