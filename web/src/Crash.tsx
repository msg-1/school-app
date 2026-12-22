import { Component, type ReactNode } from 'react'
import { api, ApiError } from './api'

let sent = 0
/** Tells us that a page broke, without asking the person anything. The server keeps no quoted values from it. */
export async function tell(e: unknown) {
  const error = e as Error | undefined
  // Expected answers of the server are not failures, and add-ons of the browser are not ours. A page that fails again and again counts once.
  if (e instanceof ApiError || !error?.message || /^(ResizeObserver|Script error)/.test(error.message) || /-extension:/.test(error.stack ?? '') || ++sent > 5) return false
  return api('POST', '/problems/screen', { page: location.pathname, what: `${error.name}: ${error.message}`.slice(0, 2000), detail: (error.stack ?? '').slice(0, 4000) }).then(() => true, () => false)
}
export function watch() {
  window.addEventListener('error', (e) => void tell(e.error))
  window.addEventListener('unhandledrejection', (e) => void tell(e.reason))
}

/** Shows a way on instead of a white page when a screen breaks. */
export class Crash extends Component<{ children: ReactNode; /** Another page gets another chance. */ at?: string }, { broken: boolean; told: boolean }> {
  override state = { broken: false, told: false }
  static getDerivedStateFromError = () => ({ broken: true })
  override componentDidCatch(e: unknown) {
    void tell(e).then((told) => this.setState({ told }))
  }
  override componentDidUpdate(before: { at?: string }) {
    if (this.state.broken && before.at !== this.props.at) this.setState({ broken: false, told: false })
  }
  override render() {
    if (!this.state.broken) return this.props.children
    return (
      <section className="alone" role="alert">
        <h1>This page stopped working</h1>
        <p>What you saved before is safe.{this.state.told && ' We have been told, so you do not need to report it.'}</p>
        <p className="after"><button className="main" onClick={() => location.reload()}>Open it again</button></p>
      </section>
    )
  }
}
