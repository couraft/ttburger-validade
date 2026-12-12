import { api, DEMO } from './api'
import type { Item } from './types'
import type { LabelLayout } from './layout'
import { renderLabel } from './labelRender'
import { buildEscPos, toBase64 } from './escpos'
import { getSettings } from './util'

export type PrintMode = 'agente' | 'navegador'

/**
 * Imprime etiquetas.
 * - agente: envia bytes ESC/POS para a fila; o agente da loja manda para a MP-4200 HS (rede).
 * - navegador: abre a janela de impressão do sistema (útil com a impressora via USB/driver).
 */
export async function printItems(items: Item[], layout: LabelLayout, copies?: number): Promise<string> {
  const s = getSettings()
  const n = Math.max(1, Math.min(50, copies ?? s.copies))
  const canvases = items.flatMap((i) => Array.from({ length: n }, () => renderLabel(i, layout)))
  const mode: PrintMode = DEMO ? 'navegador' : s.printMode
  if (mode === 'navegador') {
    browserPrint(canvases, layout)
    return 'Janela de impressão aberta.'
  }
  const bytes = buildEscPos(canvases, layout)
  const desc = items.map((i) => i.product_name).join(', ') + (n > 1 ? ` (x${n})` : '')
  await api.enqueuePrint(desc, toBase64(bytes))
  return `Enviado para a impressora: ${desc}`
}

function browserPrint(canvases: HTMLCanvasElement[], L: LabelLayout) {
  const imgs = canvases.map((c) => `<div class="p"><img src="${c.toDataURL('image/png')}"></div>`).join('')
  const css = `@page { size: ${L.widthMm}mm ${L.heightMm}mm; margin: 0 }
    * { margin: 0; padding: 0 } .p { width: ${L.widthMm}mm; height: ${L.heightMm}mm; page-break-after: always; break-after: page }
    img { width: 100%; height: 100%; display: block; image-rendering: pixelated }`
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open()
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>Etiquetas</title><style>${css}</style></head><body>${imgs}</body></html>`)
  doc.close()
  setTimeout(() => {
    frame.contentWindow!.focus()
    frame.contentWindow!.print()
    setTimeout(() => frame.remove(), 60_000)
  }, 300)
}
