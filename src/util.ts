import type { Item } from './types'

export type Level = 'vencido' | 'atencao' | 'ok' | 'fechado'

export function levelOf(i: Item, now = Date.now()): Level {
  if (i.status !== 'ativo') return 'fechado'
  const exp = new Date(i.expires_at).getTime()
  if (exp <= now) return 'vencido'
  if (exp - i.alert_before_hours * 3600_000 <= now) return 'atencao'
  return 'ok'
}

export function remaining(iso: string, now = Date.now()) {
  const diff = new Date(iso).getTime() - now
  const abs = Math.abs(diff)
  const m = Math.round(abs / 60000)
  let txt: string
  if (m < 60) txt = `${m} min`
  else if (m < 48 * 60) txt = `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`
  else txt = `${Math.floor(m / 1440)} dias`
  return diff >= 0 ? `vence em ${txt}` : `venceu há ${txt}`
}

const two = (n: number) => String(n).padStart(2, '0')
export function fmtDate(iso: string, withYear = true) {
  const d = new Date(iso)
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}${withYear ? '/' + String(d.getFullYear()).slice(2) : ''} ${two(d.getHours())}:${two(d.getMinutes())}`
}
export const WEEKDAY = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']

export function toLocalInput(d: Date) {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}
export function fromLocalInput(s: string) {
  return new Date(s).toISOString()
}

export function shelfLifeText(h: number) {
  if (h % 24 === 0) return `${h / 24} ${h === 24 ? 'dia' : 'dias'}`
  return `${h} h`
}

// ---------------------------------------------------------------- Ajustes locais
export interface Settings {
  printMode: 'agente' | 'navegador'
  copies: number
  autoPrint: boolean
  responsible: string
}
const DEFAULTS: Settings = { printMode: 'agente', copies: 1, autoPrint: true, responsible: '' }
export function getSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('settings') ?? '{}') }
  } catch {
    return DEFAULTS
  }
}
export function saveSettings(s: Settings) {
  localStorage.setItem('settings', JSON.stringify(s))
}
