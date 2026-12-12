import type { Item } from './types'
import { STORAGE_LABEL } from './types'
import { type LabelLayout, DOTS_PER_MM } from './layout'
import { fmtDate, WEEKDAY } from './util'

const FONT = 'Arial, Helvetica, sans-serif'

function fitLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, minSize: number, maxLines: number, weight = 900) {
  for (let s = size; s >= minSize; s -= 1) {
    ctx.font = `${weight} ${s}px ${FONT}`
    const words = text.split(/\s+/)
    const lines: string[] = []
    let cur = ''
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w
      if (ctx.measureText(t).width <= maxW) cur = t
      else {
        if (cur) lines.push(cur)
        cur = w
      }
    }
    if (cur) lines.push(cur)
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size: s }
  }
  ctx.font = `${weight} ${minSize}px ${FONT}`
  return { lines: [text], size: minSize }
}

/** Desenha a etiqueta em um canvas na resolução da impressora (8 pts/mm). */
export function renderLabel(item: Item, L: LabelLayout): HTMLCanvasElement {
  const W = Math.round(L.widthMm * DOTS_PER_MM)
  const H = Math.round(L.heightMm * DOTS_PER_MM)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#000'
  ctx.textBaseline = 'top'

  const k = L.fontScale * (H / (40 * DOTS_PER_MM)) ** 0.5 * (W / (60 * DOTS_PER_MM)) ** 0.3
  const pad = Math.round(1.5 * DOTS_PER_MM)
  const innerW = W - pad * 2
  let y = pad

  // Loja
  const storeSize = Math.round(20 * k)
  ctx.font = `700 ${storeSize}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.fillText(L.storeName.toUpperCase(), W / 2, y)
  y += storeSize + 3
  ctx.fillRect(pad, y, innerW, 2)
  y += 6
  ctx.textAlign = 'left'

  // Produto (até 2 linhas, encolhe se precisar)
  const prod = fitLines(ctx, item.product_name.toUpperCase(), innerW, Math.round(34 * k), Math.round(18 * k), 2)
  ctx.font = `900 ${prod.size}px ${FONT}`
  for (const l of prod.lines) {
    ctx.fillText(l, pad, y)
    y += prod.size + 2
  }
  y += 4

  const small = Math.round(17 * k)
  const value = Math.round(21 * k)
  const row = (label: string, val: string, x = pad) => {
    ctx.font = `400 ${small}px ${FONT}`
    ctx.fillText(label, x, y + (value - small))
    const lw = ctx.measureText(label + ' ').width
    ctx.font = `700 ${value}px ${FONT}`
    ctx.fillText(val, x + lw, y)
    return x + lw + ctx.measureText(val).width
  }

  row('MANIP.', fmtDate(item.prepared_at))
  y += value + 6

  // Validade em faixa preta
  const exp = new Date(item.expires_at)
  const vSize = Math.round(30 * k)
  const boxH = vSize + 12
  ctx.fillRect(pad - 4, y, innerW + 8, boxH)
  ctx.fillStyle = '#fff'
  ctx.font = `400 ${small}px ${FONT}`
  ctx.fillText('VAL.', pad + 2, y + (boxH - small) / 2)
  const vtxt = (L.showWeekday ? WEEKDAY[exp.getDay()] + ' ' : '') + fmtDate(item.expires_at)
  const fit = fitLines(ctx, vtxt, innerW - ctx.measureText('VAL. ').width - 4, vSize, 14, 1)
  ctx.font = `900 ${fit.size}px ${FONT}`
  ctx.textAlign = 'right'
  ctx.fillText(vtxt, pad + innerW - 2, y + (boxH - fit.size) / 2)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#000'
  y += boxH + 6

  if (L.showStorage) {
    row('CONS.', STORAGE_LABEL[item.storage])
    y += value + 4
  }
  if (L.showResponsible || (L.showQuantity && item.quantity)) {
    let x = pad
    if (L.showResponsible) x = row('RESP.', item.responsible || '-') + 14
    if (L.showQuantity && item.quantity) row('QTD', item.quantity, x)
    y += value + 4
  }
  if (L.showCode) {
    ctx.font = `400 ${small}px ${FONT}`
    ctx.textAlign = 'right'
    ctx.fillText('#' + item.code, W - pad, H - pad - small)
    ctx.textAlign = 'left'
  }
  return c
}

/** Converte para 1 bit (preto/branco) com limiar. */
export function toMono(c: HTMLCanvasElement, threshold = 160) {
  const { width: w, height: h } = c
  const data = c.getContext('2d')!.getImageData(0, 0, w, h).data
  const bits = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3]
    const lum = a < 128 ? 255 : 0.299 * r + 0.587 * g + 0.114 * b
    bits[i] = lum < threshold ? 1 : 0
  }
  return { w, h, bits }
}
