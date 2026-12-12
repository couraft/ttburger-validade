export type Storage = 'refrigerado' | 'congelado' | 'ambiente'
export type Status = 'ativo' | 'usado' | 'descartado'

export interface Product {
  id: string
  name: string
  category: string
  storage: Storage
  shelf_life_hours: number
  alert_before_hours: number
  active: boolean
}

export interface Item {
  id: string
  code: string
  product_id: string | null
  product_name: string
  storage: Storage
  quantity: string
  notes: string
  responsible: string
  prepared_at: string
  expires_at: string
  alert_before_hours: number
  status: Status
  closed_at: string | null
  created_at: string
}

export interface Profile {
  id: string
  name: string
  role: 'admin' | 'funcionario'
  email?: string
}

export type NewItem = Omit<Item, 'id' | 'code' | 'status' | 'closed_at' | 'created_at'>

export const STORAGE_LABEL: Record<Storage, string> = {
  refrigerado: 'Refrigerado (0 a 5 °C)',
  congelado: 'Congelado (-18 °C)',
  ambiente: 'Temperatura ambiente',
}
