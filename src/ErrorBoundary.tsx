import { Component, type ReactNode } from 'react'

/** Mostra uma mensagem em vez de tela vazia se algo quebrar. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="center" style={{ padding: 24, textAlign: 'center', flexDirection: 'column', gap: 12, display: 'flex' }}>
        <h2>Ops, algo deu errado.</h2>
        <p className="hint">{this.state.error.message}</p>
        <button className="primary" onClick={() => location.reload()}>Recarregar</button>
      </div>
    )
  }
}
