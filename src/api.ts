import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Item, NewItem, Product, Profile, Status } from './types'
import { DEFAULT_LAYOUT, type LabelLayout } from './layout'

export interface PrintJob {
  id: string
  description: string
  status: 'pendente' | 'imprimindo' | 'impresso' | 'erro'
  error: string | null
  created_at: string
  printed_at: string | null
}

import { SUPABASE } from './config'

// Variáveis de ambiente têm prioridade; senão usa o projeto definido em config.ts.
// VITE_DEMO=1 força o modo demonstração.
const FORCE_DEMO = import.meta.env.VITE_DEMO === '1'
const URL = FORCE_DEMO ? undefined : (import.meta.env.VITE_SUPABASE_URL as string | undefined) || SUPABASE.url || undefined
const KEY = FORCE_DEMO ? undefined : (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || SUPABASE.publishableKey || undefined
export const SUPABASE_URL = URL ?? ''
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export const DEMO = !URL || !KEY

export interface Api {
  currentProfile(): Promise<Profile | null>
  signIn(email: string, password: string): Promise<void>
  signUp(name: string, email: string, password: string): Promise<void>
  signOut(): Promise<void>
  listProducts(): Promise<Product[]>
  saveProduct(p: Partial<Product> & { name: string }): Promise<void>
  deleteProduct(id: string): Promise<void>
  listItems(includeClosed?: boolean): Promise<Item[]>
  createItem(i: NewItem): Promise<Item>
  setItemStatus(id: string, status: Status): Promise<void>
  savePushSubscription(sub: PushSubscriptionJSON): Promise<void>
  getLayout(): Promise<LabelLayout>
  saveLayout(l: LabelLayout): Promise<void>
  enqueuePrint(description: string, payloadB64: string): Promise<PrintJob>
  listPrintJobs(): Promise<PrintJob[]>
  onChange(cb: () => void): () => void
}

// ------------------------------------------------------------------ Supabase
class SupabaseApi implements Api {
  sb: SupabaseClient
  constructor(url: string, key: string) {
    this.sb = createClient(url, key)
  }
  async currentProfile() {
    const { data } = await this.sb.auth.getUser()
    if (!data.user) return null
    const { data: p } = await this.sb.from('profiles').select('*').eq('id', data.user.id).single()
    return p ? { ...(p as Profile), email: data.user.email } : { id: data.user.id, name: data.user.email ?? '', role: 'funcionario' as const }
  }
  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password })
    if (error) throw new Error(traduzErro(error.message))
  }
  async signUp(name: string, email: string, password: string) {
    const { error } = await this.sb.auth.signUp({ email, password, options: { data: { name } } })
    if (error) throw new Error(traduzErro(error.message))
  }
  async signOut() {
    await this.sb.auth.signOut()
  }
  async listProducts() {
    const { data, error } = await this.sb.from('products').select('*').order('name')
    if (error) throw error
    return data as Product[]
  }
  async saveProduct(p: Partial<Product> & { name: string }) {
    const { error } = p.id
      ? await this.sb.from('products').update(p).eq('id', p.id)
      : await this.sb.from('products').insert(p)
    if (error) throw new Error(error.message.includes('row-level') ? 'Só administradores podem alterar produtos.' : error.message)
  }
  async deleteProduct(id: string) {
    const { error } = await this.sb.from('products').update({ active: false }).eq('id', id)
    if (error) throw error
  }
  async listItems(includeClosed = false) {
    let q = this.sb.from('items').select('*').order('expires_at')
    if (includeClosed) q = q.gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString())
    else q = q.eq('status', 'ativo')
    const { data, error } = await q
    if (error) throw error
    return data as Item[]
  }
  async createItem(i: NewItem) {
    const { data, error } = await this.sb.from('items').insert(i).select().single()
    if (error) throw error
    return data as Item
  }
  async setItemStatus(id: string, status: Status) {
    const { error } = await this.sb
      .from('items')
      .update({ status, closed_at: status === 'ativo' ? null : new Date().toISOString() })
      .eq('id', id)
    if (error) throw error
  }
  async savePushSubscription(sub: PushSubscriptionJSON) {
    const { error } = await this.sb.from('push_subscriptions').upsert(
      { endpoint: sub.endpoint, p256dh: sub.keys?.p256dh, auth: sub.keys?.auth },
      { onConflict: 'endpoint' },
    )
    if (error) throw error
  }
  async getLayout() {
    const { data } = await this.sb.from('app_settings').select('value').eq('key', 'label').maybeSingle()
    return { ...DEFAULT_LAYOUT, ...((data?.value as Partial<LabelLayout>) ?? {}) }
  }
  async saveLayout(l: LabelLayout) {
    const { error } = await this.sb.from('app_settings').upsert({ key: 'label', value: l, updated_at: new Date().toISOString() })
    if (error) throw new Error(error.message.includes('row-level') ? 'Só administradores podem alterar a etiqueta.' : error.message)
  }
  async enqueuePrint(description: string, payload: string) {
    const { data, error } = await this.sb.from('print_jobs').insert({ description, payload }).select('id, description, status, error, created_at, printed_at').single()
    if (error) throw error
    return data as PrintJob
  }
  async listPrintJobs() {
    const { data, error } = await this.sb.from('print_jobs').select('id, description, status, error, created_at, printed_at').order('created_at', { ascending: false }).limit(15)
    if (error) throw error
    return data as PrintJob[]
  }
  onChange(cb: () => void) {
    const ch = this.sb
      .channel('mudancas-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, cb)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, cb)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'print_jobs' }, cb)
      .subscribe()
    const auth = this.sb.auth.onAuthStateChange(() => cb())
    return () => {
      this.sb.removeChannel(ch)
      auth.data.subscription.unsubscribe()
    }
  }
}

function traduzErro(msg: string) {
  if (/Invalid login/i.test(msg)) return 'E-mail ou senha incorretos.'
  if (/Email not confirmed/i.test(msg)) return 'Confirme seu e-mail antes de entrar.'
  if (/already registered/i.test(msg)) return 'Este e-mail já está cadastrado.'
  if (/at least 6/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.'
  return msg
}

// ------------------------------------------------------------------ Demo (localStorage)
const uid = () => crypto.randomUUID()
const H = 3600_000
class DemoApi implements Api {
  listeners = new Set<() => void>()
  load<T>(k: string, def: T): T {
    try {
      return JSON.parse(localStorage.getItem('demo_' + k) ?? '') as T
    } catch {
      return def
    }
  }
  store(k: string, v: unknown) {
    localStorage.setItem('demo_' + k, JSON.stringify(v))
    this.listeners.forEach((l) => l())
  }
  constructor() {
    if (!localStorage.getItem('demo_products')) {
      const p = (name: string, category: string, storage: Product['storage'], h: number, a: number): Product => ({
        id: uid(), name, category, storage, shelf_life_hours: h, alert_before_hours: a, active: true,
      })
      const products = [
        p('Blend bovino 160g (cru)', 'Carnes', 'refrigerado', 48, 12),
        p('Blend bovino 160g (congelado)', 'Carnes', 'congelado', 24 * 30, 48),
        p('Bacon fatiado (aberto)', 'Carnes', 'refrigerado', 24 * 5, 24),
        p('Queijo cheddar fatiado', 'Laticínios', 'refrigerado', 24 * 5, 24),
        p('Maionese da casa', 'Molhos', 'refrigerado', 24 * 3, 12),
        p('Alface higienizada', 'Hortifruti', 'refrigerado', 48, 12),
        p('Tomate fatiado', 'Hortifruti', 'refrigerado', 24, 6),
        p('Cebola caramelizada', 'Preparos', 'refrigerado', 24 * 4, 24),
        p('Pão brioche', 'Panificação', 'ambiente', 24 * 3, 12),
      ]
      const now = Date.now()
      const mk = (pr: Product, preparedAgoH: number, resp: string, qty: string): Item => ({
        id: uid(), code: Math.random().toString(36).slice(2, 8).toUpperCase(), product_id: pr.id,
        product_name: pr.name, storage: pr.storage, quantity: qty, notes: '', responsible: resp,
        prepared_at: new Date(now - preparedAgoH * H).toISOString(),
        expires_at: new Date(now - preparedAgoH * H + pr.shelf_life_hours * H).toISOString(),
        alert_before_hours: pr.alert_before_hours, status: 'ativo', closed_at: null,
        created_at: new Date(now - preparedAgoH * H).toISOString(),
      })
      localStorage.setItem('demo_products', JSON.stringify(products))
      localStorage.setItem('demo_items', JSON.stringify([
        mk(products[6], 26, 'Ana', '1 cuba'),
        mk(products[0], 40, 'Bruno', '20 un'),
        mk(products[4], 30, 'Ana', '2 L'),
        mk(products[3], 10, 'Carlos', '1 pct'),
        mk(products[8], 2, 'Bruno', '30 un'),
      ]))
    }
  }
  async currentProfile() {
    return this.load<Profile | null>('profile', null)
  }
  async signIn(email: string) {
    this.store('profile', { id: 'demo', name: email.split('@')[0] || 'Demo', role: 'admin', email })
  }
  async signUp(name: string, email: string) {
    this.store('profile', { id: 'demo', name, role: 'admin', email })
  }
  async signOut() {
    localStorage.removeItem('demo_profile')
    this.listeners.forEach((l) => l())
  }
  async listProducts() {
    return this.load<Product[]>('products', []).sort((a, b) => a.name.localeCompare(b.name))
  }
  async saveProduct(p: Partial<Product> & { name: string }) {
    const all = await this.listProducts()
    if (p.id) this.store('products', all.map((x) => (x.id === p.id ? { ...x, ...p } : x)))
    else this.store('products', [...all, { id: uid(), category: '', storage: 'refrigerado', shelf_life_hours: 24, alert_before_hours: 12, active: true, ...p }])
  }
  async deleteProduct(id: string) {
    const all = await this.listProducts()
    this.store('products', all.map((x) => (x.id === id ? { ...x, active: false } : x)))
  }
  async listItems(includeClosed = false) {
    return this.load<Item[]>('items', [])
      .filter((i) => includeClosed || i.status === 'ativo')
      .sort((a, b) => a.expires_at.localeCompare(b.expires_at))
  }
  async createItem(i: NewItem) {
    const item: Item = { ...i, id: uid(), code: Math.random().toString(36).slice(2, 8).toUpperCase(), status: 'ativo', closed_at: null, created_at: new Date().toISOString() }
    this.store('items', [...this.load<Item[]>('items', []), item])
    return item
  }
  async setItemStatus(id: string, status: Status) {
    this.store('items', this.load<Item[]>('items', []).map((x) => (x.id === id ? { ...x, status, closed_at: status === 'ativo' ? null : new Date().toISOString() } : x)))
  }
  async savePushSubscription() {}
  async getLayout() {
    return { ...DEFAULT_LAYOUT, ...this.load<Partial<LabelLayout>>('layout', {}) }
  }
  async saveLayout(l: LabelLayout) {
    this.store('layout', l)
  }
  async enqueuePrint(description: string): Promise<PrintJob> {
    const job: PrintJob = { id: uid(), description, status: 'erro', error: 'Modo demonstração: sem agente de impressão', created_at: new Date().toISOString(), printed_at: null }
    this.store('jobs', [job, ...this.load<PrintJob[]>('jobs', [])].slice(0, 15))
    return job
  }
  async listPrintJobs() {
    return this.load<PrintJob[]>('jobs', [])
  }
  onChange(cb: () => void) {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }
}

export const api: Api = DEMO ? new DemoApi() : new SupabaseApi(URL!, KEY!)
