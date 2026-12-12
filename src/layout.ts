export interface LabelLayout {
  storeName: string
  paperWidthMm: 80 | 58 // largura da bobina
  widthMm: number // largura da etiqueta
  heightMm: number // altura da etiqueta
  gapMm: number // espaço entre etiquetas
  offsetXMm: number // ajuste fino horizontal
  offsetYMm: number // ajuste fino vertical (topo)
  fontScale: number // 0.7 a 1.5
  showStorage: boolean
  showResponsible: boolean
  showQuantity: boolean
  showCode: boolean
  showWeekday: boolean
  cut: boolean // acionar guilhotina no fim
}

export const DEFAULT_LAYOUT: LabelLayout = {
  storeName: 'TTBURGER',
  paperWidthMm: 80,
  widthMm: 60,
  heightMm: 40,
  gapMm: 3,
  offsetXMm: 0,
  offsetYMm: 0,
  fontScale: 1,
  showStorage: true,
  showResponsible: true,
  showQuantity: true,
  showCode: true,
  showWeekday: true,
  cut: false,
}

/** 203 dpi = 8 pontos por mm */
export const DOTS_PER_MM = 8
/** Área imprimível: 72 mm (576 pts) na bobina de 80, 48 mm (384 pts) na de 58 */
export const printableDots = (paper: 80 | 58) => (paper === 80 ? 576 : 384)
