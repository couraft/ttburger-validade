import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, DEMO, type PrintJob } from './api'
import type { Item, Product, Profile, Status, Storage } from './types'
import { STORAGE_LABEL } from './types'
import { DEFAULT_LAYOUT, type LabelLayout } from './layout'
import { renderLabel } from './labelRender'
import { printItems } from './print'
import { enablePush, localNotify } from './push'
import { fmtDate, fromLocalInput, getSettings, levelOf, remaining, saveSettings, shelfLifeText, toLocalInput, type Settings } from './util'

type Tab = 'lista' | 'novo' | 'produtos' | 'ajustes'

export default function App() {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('lista')
  const [items, setItems] = useState<Item[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [layout, setLayout] = useState<LabelLayout>(DEFAULT_LAYOUT)
  const [showClosed, setShowClosed] = useState(false)
  const [toast, setToast] = useState('')
  const [now, setNow] = useState(Date.now())

  const notify = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3500)
  }, [])

  const reload = useCallback(async () => {
    const p = await api.currentProfile()
    setProfile(p)
    if (!p) return
    const [it, pr, lay] = await Promise.all([api.listItems(showClosed), api.listProducts(), api.getLayout()])
    setItems(it)
    setProducts(pr)
    setLayout(lay)
  }, [showClosed])

  useEffect(() => {
    reload().catch((e) => notify(String(e.message ?? e)))
    return api.onChange(() => reload().catch(() => {}))
  }, [reload, notify])

  // Relógio + aviso local enquanto o app está aberto
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    const seen = new Set<string>(JSON.parse(localStorage.getItem('avisados') ?? '[]'))
    for (const i of items) {
      const lv = levelOf(i, now)
      const key = `${i.id}:${lv}`
      if ((lv === 'vencido' || lv === 'atencao') && !seen.has(key)) {
        seen.add(key)
        localNotify(lv === 'vencido' ? `⛔ VENCIDO: ${i.product_name}` : `⚠️ Perto de vencer: ${i.product_name}`, `Validade ${fmtDate(i.expires_at)} (${remaining(i.expires_at, now)})`, key)
      }
    }
    localStorage.setItem('avisados', JSON.stringify([...seen].slice(-500)))
  }, [items, now])

  if (profile === undefined) return <div className="center">Carregando…</div>
  if (!profile) return <Login onDone={reload} />

  const counts = { vencido: 0, atencao: 0, ok: 0 }
  items.forEach((i) => {
    const l = levelOf(i, now)
    if (l !== 'fechado') counts[l]++
  })

  return (
    <div className="app">
      <header>
        <div className="brand">
          🍔 <b>TTBurger</b> Validade
        </div>
        <div className="user">
          {profile.name}
          <button className="link" onClick={() => api.signOut().then(reload)}>Sair</button>
        </div>
      </header>
      {DEMO && <div className="demo">Modo demonstração: os dados ficam só neste aparelho.</div>}

      <main>
        {tab === 'lista' && (
          <ItemList items={items} now={now} counts={counts} showClosed={showClosed} setShowClosed={setShowClosed}
            onPrint={(i) => printItems([i], layout).then(notify).catch((e) => notify('Erro: ' + e.message))}
            onStatus={(i, s) => api.setItemStatus(i.id, s).then(() => notify(s === 'ativo' ? 'Item reativado.' : `Marcado como ${s}.`))}
            onNew={() => setTab('novo')} />
        )}
        {tab === 'novo' && (
          <NewItemForm products={products.filter((p) => p.active)} profile={profile} layout={layout}
            onSaved={(msg) => { notify(msg); setTab('lista') }} onError={(m) => notify(m)} />
        )}
        {tab === 'produtos' && <Products products={products} isAdmin={profile.role === 'admin'} notify={notify} />}
        {tab === 'ajustes' && <SettingsPage layout={layout} isAdmin={profile.role === 'admin'} notify={notify} onLayout={setLayout} />}
      </main>

      <nav>
        <button className={tab === 'lista' ? 'on' : ''} onClick={() => setTab('lista')}>
          <span>📋</span>Validades{counts.vencido + counts.atencao > 0 && <i className="badge">{counts.vencido + counts.atencao}</i>}
        </button>
        <button className={tab === 'novo' ? 'on' : ''} onClick={() => setTab('novo')}><span>➕</span>Etiquetar</button>
        <button className={tab === 'produtos' ? 'on' : ''} onClick={() => setTab('produtos')}><span>🥫</span>Produtos</button>
        <button className={tab === 'ajustes' ? 'on' : ''} onClick={() => setTab('ajustes')}><span>⚙️</span>Ajustes</button>
      </nav>
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ Login
function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'entrar' | 'criar'>('entrar')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      if (mode === 'entrar') await api.signIn(email, pw)
      else await api.signUp(name, email, pw)
      onDone()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="login">
      <form onSubmit={submit} className="card">
        <h1>🍔 TTBurger <small>Validade</small></h1>
        {DEMO && <p className="hint">Modo demonstração: use qualquer e-mail e senha.</p>}
        {mode === 'criar' && <label>Seu nome<input value={name} onChange={(e) => setName(e.target.value)} required /></label>}
        <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" /></label>
        <label>Senha<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required={!DEMO} autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'} /></label>
        {err && <p className="err">{err}</p>}
        <button className="primary" disabled={busy}>{mode === 'entrar' ? 'Entrar' : 'Criar conta'}</button>
        <button type="button" className="link" onClick={() => setMode(mode === 'entrar' ? 'criar' : 'entrar')}>
          {mode === 'entrar' ? 'Primeiro acesso? Criar conta' : 'Já tenho conta'}
        </button>
      </form>
    </div>
  )
}

// ------------------------------------------------------------------ Lista
function ItemList(props: {
  items: Item[]; now: number; counts: Record<'vencido' | 'atencao' | 'ok', number>
  showClosed: boolean; setShowClosed: (b: boolean) => void
  onPrint: (i: Item) => void; onStatus: (i: Item, s: Status) => void; onNew: () => void
}) {
  const { items, now, counts } = props
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'todos' | 'vencido' | 'atencao' | 'ok'>('todos')
  const shown = items.filter((i) => {
    if (q && !`${i.product_name} ${i.responsible} ${i.code}`.toLowerCase().includes(q.toLowerCase())) return false
    return filter === 'todos' || levelOf(i, now) === filter
  })
  return (
    <section>
      <div className="stats">
        <button className={`stat vencido ${filter === 'vencido' ? 'on' : ''}`} onClick={() => setFilter(filter === 'vencido' ? 'todos' : 'vencido')}><b>{counts.vencido}</b>Vencidos</button>
        <button className={`stat atencao ${filter === 'atencao' ? 'on' : ''}`} onClick={() => setFilter(filter === 'atencao' ? 'todos' : 'atencao')}><b>{counts.atencao}</b>Vencendo</button>
        <button className={`stat ok ${filter === 'ok' ? 'on' : ''}`} onClick={() => setFilter(filter === 'ok' ? 'todos' : 'ok')}><b>{counts.ok}</b>No prazo</button>
      </div>
      <div className="toolbar">
        <input placeholder="Buscar produto, responsável ou código" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="check"><input type="checkbox" checked={props.showClosed} onChange={(e) => props.setShowClosed(e.target.checked)} /> Mostrar finalizados</label>
      </div>
      {shown.length === 0 && (
        <div className="empty">
          Nenhum item {filter !== 'todos' ? 'nesta categoria' : 'cadastrado'}.
          <button className="primary" onClick={props.onNew}>Etiquetar produto</button>
        </div>
      )}
      <ul className="items">
        {shown.map((i) => {
          const lv = levelOf(i, now)
          return (
            <li key={i.id} className={`item ${lv}`}>
              <div className="item-main">
                <div className="item-name">{i.product_name}{i.quantity && <span className="qty"> · {i.quantity}</span>}</div>
                <div className="item-meta">
                  Validade <b>{fmtDate(i.expires_at)}</b>
                  {lv !== 'fechado' ? <span className="rem">{remaining(i.expires_at, now)}</span> : <span className="rem">{i.status}</span>}
                </div>
                <div className="item-sub">Manip. {fmtDate(i.prepared_at)} · {i.responsible || 'sem responsável'} · #{i.code}</div>
              </div>
              <div className="item-actions">
                <button title="Reimprimir etiqueta" onClick={() => props.onPrint(i)}>🖨️</button>
                {i.status === 'ativo' ? (
                  <>
                    <button title="Usado / consumido" onClick={() => props.onStatus(i, 'usado')}>✅</button>
                    <button title="Descartado" onClick={() => props.onStatus(i, 'descartado')}>🗑️</button>
                  </>
                ) : (
                  <button title="Reativar" onClick={() => props.onStatus(i, 'ativo')}>↩️</button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// ------------------------------------------------------------------ Novo item
function NewItemForm({ products, profile, layout, onSaved, onError }: {
  products: Product[]; profile: Profile; layout: LabelLayout; onSaved: (m: string) => void; onError: (m: string) => void
}) {
  const settings = getSettings()
  const [q, setQ] = useState('')
  const [product, setProduct] = useState<Product | null>(null)
  const [custom, setCustom] = useState(false)
  const [name, setName] = useState('')
  const [storage, setStorage] = useState<Storage>('refrigerado')
  const [quantity, setQuantity] = useState('')
  const [notes, setNotes] = useState('')
  const [responsible, setResponsible] = useState(settings.responsible || profile.name)
  const [prepared, setPrepared] = useState(toLocalInput(new Date()))
  const [expires, setExpires] = useState('')
  const [alertH, setAlertH] = useState(12)
  const [copies, setCopies] = useState(settings.copies)
  const [busy, setBusy] = useState(false)
  const preview = useRef<HTMLDivElement>(null)

  const pick = (p: Product) => {
    setProduct(p)
    setCustom(false)
    setName(p.name)
    setStorage(p.storage)
    setAlertH(p.alert_before_hours)
    const prep = new Date(prepared)
    setExpires(toLocalInput(new Date(prep.getTime() + p.shelf_life_hours * 3600_000)))
  }
  const changePrepared = (v: string) => {
    setPrepared(v)
    if (product && v) setExpires(toLocalInput(new Date(new Date(v).getTime() + product.shelf_life_hours * 3600_000)))
  }

  const draft: Item | null = name && expires && prepared ? {
    id: 'x', code: 'PREVIA', product_id: product?.id ?? null, product_name: name, storage, quantity, notes, responsible,
    prepared_at: fromLocalInput(prepared), expires_at: fromLocalInput(expires), alert_before_hours: alertH,
    status: 'ativo', closed_at: null, created_at: '',
  } : null

  useEffect(() => {
    if (!preview.current) return
    preview.current.innerHTML = ''
    if (draft) preview.current.appendChild(renderLabel(draft, layout))
  })

  const save = async (print: boolean) => {
    if (!draft) return onError('Escolha o produto e a validade.')
    if (new Date(expires) <= new Date(prepared)) return onError('A validade precisa ser depois da manipulação.')
    setBusy(true)
    try {
      saveSettings({ ...getSettings(), responsible, copies })
      const { id: _i, code: _c, status: _s, closed_at: _cl, created_at: _cr, ...rest } = draft
      const item = await api.createItem(rest)
      let msg = 'Item cadastrado.'
      if (print) msg = await printItems([item], layout, copies)
      onSaved(msg)
    } catch (e) {
      onError('Erro: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const groups = useMemo(() => {
    const g = new Map<string, Product[]>()
    products.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase())).forEach((p) => {
      const k = p.category || 'Outros'
      g.set(k, [...(g.get(k) ?? []), p])
    })
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [products, q])

  if (!product && !custom) {
    return (
      <section>
        <h2>O que você vai etiquetar?</h2>
        <input className="search" autoFocus placeholder="Buscar produto…" value={q} onChange={(e) => setQ(e.target.value)} />
        {groups.map(([cat, ps]) => (
          <div key={cat}>
            <h3>{cat}</h3>
            <div className="grid">
              {ps.map((p) => (
                <button key={p.id} className="pick" onClick={() => pick(p)}>
                  <b>{p.name}</b>
                  <small>{shelfLifeText(p.shelf_life_hours)} · {p.storage}</small>
                </button>
              ))}
            </div>
          </div>
        ))}
        <button className="link" onClick={() => { setCustom(true); setName(q); setExpires(toLocalInput(new Date(Date.now() + 24 * 3600_000))) }}>
          + Produto avulso (fora da lista)
        </button>
      </section>
    )
  }

  return (
    <section>
      <button className="link" onClick={() => { setProduct(null); setCustom(false) }}>← trocar produto</button>
      <div className="form">
        <label>Produto<input value={name} onChange={(e) => setName(e.target.value)} readOnly={!custom} /></label>
        <div className="row2">
          <label>Manipulação / abertura<input type="datetime-local" value={prepared} onChange={(e) => changePrepared(e.target.value)} /></label>
          <label>Validade<input type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} /></label>
        </div>
        <div className="row2">
          <label>Quantidade<input value={quantity} placeholder="ex.: 20 un, 2 kg" onChange={(e) => setQuantity(e.target.value)} /></label>
          <label>Responsável<input value={responsible} onChange={(e) => setResponsible(e.target.value)} /></label>
        </div>
        <div className="preview-wrap"><div className="preview" ref={preview} /></div>
        <div className="buttons">
          <button className="primary" disabled={busy} onClick={() => save(true)}>🖨️ Salvar e imprimir</button>
          <button disabled={busy} onClick={() => save(false)}>Só salvar</button>
        <details className="more">
          <summary>Mais opções (conservação, aviso, observação, cópias)</summary>
        <div className="row2">
          <label>Conservação
            <select value={storage} onChange={(e) => setStorage(e.target.value as Storage)}>
              {Object.entries(STORAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Avisar antes (horas)<input type="number" min={0} value={alertH} onChange={(e) => setAlertH(+e.target.value)} /></label>
        </div>
        <label>Observação<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <label className="inline">Cópias da etiqueta
          <input type="number" min={1} max={50} value={copies} onChange={(e) => setCopies(Math.max(1, +e.target.value))} />
        </label>
        </details>
        </div>
      </div>
    </section>
  )
}

// ------------------------------------------------------------------ Produtos
function Products({ products, isAdmin, notify }: { products: Product[]; isAdmin: boolean; notify: (m: string) => void }) {
  const empty = { name: '', category: '', storage: 'refrigerado' as Storage, shelf_life_hours: 24, alert_before_hours: 12 }
  const [edit, setEdit] = useState<(Partial<Product> & typeof empty) | null>(null)
  const [unit, setUnit] = useState<'h' | 'd'>('d')
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!edit) return
    try {
      await api.saveProduct({ ...edit, active: true })
      notify('Produto salvo.')
      setEdit(null)
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const active = products.filter((p) => p.active)
  return (
    <section>
      <div className="title-row">
        <h2>Produtos e validade padrão</h2>
        {isAdmin && <button className="primary" onClick={() => { setUnit('d'); setEdit({ ...empty }) }}>+ Novo</button>}
      </div>
      {!isAdmin && <p className="hint">Só administradores alteram o catálogo.</p>}
      {edit && (
        <form className="form card" onSubmit={save}>
          <label>Nome<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></label>
          <div className="row2">
            <label>Categoria<input value={edit.category} list="cats" onChange={(e) => setEdit({ ...edit, category: e.target.value })} /></label>
            <label>Conservação
              <select value={edit.storage} onChange={(e) => setEdit({ ...edit, storage: e.target.value as Storage })}>
                {Object.entries(STORAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <datalist id="cats">{[...new Set(products.map((p) => p.category))].map((c) => <option key={c} value={c} />)}</datalist>
          <div className="row2">
            <label>Validade após manipular
              <span className="with-unit">
                <input type="number" min={1} value={unit === 'd' ? edit.shelf_life_hours / 24 : edit.shelf_life_hours}
                  onChange={(e) => setEdit({ ...edit, shelf_life_hours: Math.max(1, Math.round(+e.target.value * (unit === 'd' ? 24 : 1))) })} />
                <select value={unit} onChange={(e) => setUnit(e.target.value as 'h' | 'd')}><option value="d">dias</option><option value="h">horas</option></select>
              </span>
            </label>
            <label>Avisar quantas horas antes<input type="number" min={0} value={edit.alert_before_hours} onChange={(e) => setEdit({ ...edit, alert_before_hours: +e.target.value })} /></label>
          </div>
          <div className="buttons">
            <button className="primary">Salvar</button>
            <button type="button" onClick={() => setEdit(null)}>Cancelar</button>
            {edit.id && <button type="button" className="danger" onClick={() => api.deleteProduct(edit.id!).then(() => { setEdit(null); notify('Produto removido.') })}>Remover</button>}
          </div>
        </form>
      )}
      <ul className="plist">
        {active.map((p) => (
          <li key={p.id} onClick={() => { if (isAdmin) { setUnit(p.shelf_life_hours % 24 === 0 ? 'd' : 'h'); setEdit({ ...p }) } }}>
            <b>{p.name}</b>
            <span>{p.category || 'Outros'} · {STORAGE_LABEL[p.storage]} · validade {shelfLifeText(p.shelf_life_hours)} · aviso {p.alert_before_hours}h antes</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ------------------------------------------------------------------ Ajustes
function SettingsPage({ layout, isAdmin, notify, onLayout }: { layout: LabelLayout; isAdmin: boolean; notify: (m: string) => void; onLayout: (l: LabelLayout) => void }) {
  const [s, setS] = useState<Settings>(getSettings())
  const [L, setL] = useState<LabelLayout>(layout)
  const [jobs, setJobs] = useState<PrintJob[]>([])
  const preview = useRef<HTMLDivElement>(null)
  const sample: Item = useMemo(() => ({
    id: 'x', code: 'A1B2C3', product_id: null, product_name: 'Blend bovino 160g (cru)', storage: 'refrigerado', quantity: '20 un',
    notes: '', responsible: 'Ana', prepared_at: new Date().toISOString(), expires_at: new Date(Date.now() + 48 * 3600_000).toISOString(),
    alert_before_hours: 12, status: 'ativo', closed_at: null, created_at: '',
  }), [])

  useEffect(() => setL(layout), [layout])
  useEffect(() => {
    if (!preview.current) return
    preview.current.innerHTML = ''
    preview.current.appendChild(renderLabel(sample, L))
  }, [L, sample])
  useEffect(() => {
    const load = () => api.listPrintJobs().then(setJobs).catch(() => {})
    load()
    return api.onChange(load)
  }, [])

  const upd = (p: Partial<Settings>) => {
    const n = { ...s, ...p }
    setS(n)
    saveSettings(n)
  }
  const num = (k: keyof LabelLayout, label: string, step = 1) => (
    <label>{label}<input type="number" step={step} value={L[k] as number} disabled={!isAdmin} onChange={(e) => setL({ ...L, [k]: +e.target.value })} /></label>
  )
  const chk = (k: keyof LabelLayout, label: string) => (
    <label className="check"><input type="checkbox" checked={L[k] as boolean} disabled={!isAdmin} onChange={(e) => setL({ ...L, [k]: e.target.checked })} /> {label}</label>
  )

  return (
    <section>
      <h2>Notificações</h2>
      <div className="card">
        <p>Receba um aviso neste aparelho quando um item estiver perto de vencer ou vencido.</p>
        <button className="primary" onClick={() => enablePush().then(notify).catch((e) => notify('Erro: ' + e.message))}>🔔 Ativar notificações</button>
        <p className="hint">No iPhone: abra no Safari, toque em Compartilhar → "Adicionar à Tela de Início", abra o app por lá e então ative.</p>
      </div>

      <h2>Impressão neste aparelho</h2>
      <div className="card form">
        <label>Como imprimir
          <select value={s.printMode} onChange={(e) => upd({ printMode: e.target.value as Settings['printMode'] })} disabled={DEMO}>
            <option value="agente">Impressora da loja (rede, via agente) — recomendado</option>
            <option value="navegador">Janela de impressão do navegador</option>
          </select>
        </label>
        <div className="row2">
          <label>Cópias padrão<input type="number" min={1} value={s.copies} onChange={(e) => upd({ copies: Math.max(1, +e.target.value) })} /></label>
        </div>
        {jobs.length > 0 && (
          <>
            <h3>Últimas impressões</h3>
            <ul className="jobs">
              {jobs.map((j) => (
                <li key={j.id} className={j.status}>
                  <span>{fmtDate(j.created_at, false)}</span> {j.description} <b>{j.status}</b>{j.error && <small> — {j.error}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <h2>Etiqueta {!isAdmin && <small>(só administradores alteram)</small>}</h2>
      <div className="card form">
        <div className="preview-wrap"><div className="preview" ref={preview} /></div>
        <label>Nome no topo<input value={L.storeName} disabled={!isAdmin} onChange={(e) => setL({ ...L, storeName: e.target.value })} /></label>
        <div className="row3">
          <label>Bobina
            <select value={L.paperWidthMm} disabled={!isAdmin} onChange={(e) => setL({ ...L, paperWidthMm: +e.target.value as 80 | 58 })}>
              <option value={80}>80 mm</option><option value={58}>58 mm</option>
            </select>
          </label>
          {num('widthMm', 'Largura etiqueta (mm)')}
          {num('heightMm', 'Altura etiqueta (mm)')}
        </div>
        <div className="row3">
          {num('gapMm', 'Espaço entre etiquetas (mm)', 0.5)}
          {num('offsetXMm', 'Ajuste horizontal (mm)', 0.5)}
          {num('offsetYMm', 'Ajuste vertical (mm)', 0.5)}
        </div>
        <label>Tamanho da fonte: {Math.round(L.fontScale * 100)}%
          <input type="range" min={0.6} max={1.6} step={0.05} value={L.fontScale} disabled={!isAdmin} onChange={(e) => setL({ ...L, fontScale: +e.target.value })} />
        </label>
        <div className="checks">
          {chk('showWeekday', 'Dia da semana na validade')}
          {chk('showStorage', 'Conservação')}
          {chk('showResponsible', 'Responsável')}
          {chk('showQuantity', 'Quantidade')}
          {chk('showCode', 'Código')}
          {chk('cut', 'Acionar guilhotina no fim')}
        </div>
        <div className="buttons">
          {isAdmin && <button className="primary" onClick={() => api.saveLayout(L).then(() => { onLayout(L); notify('Etiqueta salva para todos os aparelhos.') }).catch((e) => notify(e.message))}>Salvar etiqueta</button>}
          <button onClick={() => printItems([sample], L, 1).then(notify).catch((e) => notify('Erro: ' + e.message))}>🖨️ Imprimir teste</button>
        </div>
      </div>
    </section>
  )
}
