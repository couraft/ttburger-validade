import { type LabelLayout, DOTS_PER_MM, printableDots } from './layout'
import { toMono } from './labelRender'

/**
 * Monta os bytes ESC/POS para uma ou mais etiquetas.
 * Cada etiqueta vira uma imagem raster (GS v 0) com a largura útil da bobina,
 * seguida de espaço em branco até o início da próxima etiqueta (altura + espaçamento).
 */
export function buildEscPos(labels: HTMLCanvasElement[], L: LabelLayout): Uint8Array {
  const out: number[] = []
  const push = (...b: number[]) => out.push(...b)
  push(0x1b, 0x40) // ESC @  inicializa
  push(0x1b, 0x33, 0) // ESC 3 0  espaçamento de linha zero

  const pw = printableDots(L.paperWidthMm)
  const bytesPerRow = pw / 8
  const pitch = Math.round((L.heightMm + L.gapMm) * DOTS_PER_MM)
  const offX = Math.round(((pw - L.widthMm * DOTS_PER_MM) / 2) + L.offsetXMm * DOTS_PER_MM)
  const offY = Math.round(L.offsetYMm * DOTS_PER_MM)

  labels.forEach((canvas, idx) => {
    const { w, h, bits } = toMono(canvas)
    // altura total do bloco = passo da etiqueta (primeira recebe o ajuste vertical)
    const top = idx === 0 ? Math.max(0, offY) : 0
    const total = Math.max(1, pitch + (idx === 0 ? offY : 0))
    const rows = new Uint8Array(bytesPerRow * total)
    for (let y = 0; y < h; y++) {
      const ty = y + top
      if (ty < 0 || ty >= total) continue
      for (let x = 0; x < w; x++) {
        if (!bits[y * w + x]) continue
        const tx = x + offX
        if (tx < 0 || tx >= pw) continue
        rows[ty * bytesPerRow + (tx >> 3)] |= 0x80 >> (tx & 7)
      }
    }
    // envia em faixas de até 128 linhas (evita estourar o buffer)
    for (let start = 0; start < total; start += 128) {
      const n = Math.min(128, total - start)
      push(0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, n & 0xff, n >> 8)
      for (let i = start * bytesPerRow; i < (start + n) * bytesPerRow; i++) out.push(rows[i])
    }
  })

  if (L.cut) push(0x1d, 0x56, 0x42, 0x00) // GS V B 0  corte parcial com avanço
  return new Uint8Array(out)
}

export function toBase64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
