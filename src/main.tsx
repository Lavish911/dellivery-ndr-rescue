import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Clock3, Moon, Package, RefreshCw, Sun } from 'lucide-react'
import type { Conversation, Inbox } from '../shared/reasons'
import { Cases, Queue } from './Queue'
import { Detail } from './Detail'
import { Report } from './Report'
import { format, pollVisible } from './display'
import './styles.css'
import './desk.css'
import './views.css'
import '@fontsource-variable/inter'

const themeKey = 'ndr-theme'
function applyTheme(dark: boolean) {
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#151c23' : '#fafafa')
}

try {
  applyTheme(localStorage.getItem(themeKey) === 'dark')
} catch {
  // Keep the light default if the browser blocks storage.
}

function ThemeToggle() {
  const [dark, setDark] = useState(document.documentElement.style.colorScheme === 'dark')
  function toggle() {
    applyTheme(!dark)
    setDark(!dark)
    try {
      localStorage.setItem(themeKey, dark ? 'light' : 'dark')
    } catch {
      // The switch still works for this page.
    }
  }
  return (
    <button
      className="square"
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label="Dark mode"
      aria-pressed={dark}
      onClick={toggle}
    >
      {dark ? <Sun size={17} /> : <Moon size={16} />}
    </button>
  )
}

function App() {
  const [data, setData] = useState<Inbox>()
  const [selected, setSelected] = useState(location.hash.slice(1))
  const [mobile, setMobile] = useState(!!location.hash)
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const layout = matchMedia('(max-width: 760px)')
    const resize = () => setNarrow(layout.matches)
    layout.addEventListener('change', resize)
    return () => layout.removeEventListener('change', resize)
  }, [])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const revision = useRef('')
  const fetching = useRef(false)
  async function refresh(passive = false) {
    if (fetching.current) return
    fetching.current = true
    if (!passive) setBusy(true)
    try {
      const res = await fetch(
        '/api/inbox' + (passive ? '?rev=' + encodeURIComponent(revision.current) : ''),
        { signal: AbortSignal.timeout(20000) },
      )
      if (!res.ok) throw Error()
      if (res.status !== 204) {
        const result: Inbox = await res.json()
        revision.current = result.revision
        // Pin the initial chat. A live queue re-sort must never move a draft
        // to a different shipment or silently open the next report.
        if (!data && !location.hash) {
          const open = result.items.filter((c) => c.phase === 'collecting' && c.owner === 'agent')
          const fresh =
            open.find(
              (c) =>
                !c.contacted && c.reason === 'FUTURE_DELIVERY_REQUESTED' && c.language === 'en',
            ) ??
            open.find((c) => !c.contacted) ??
            open[0]
          if (fresh) setSelected((prev) => prev || fresh.id)
        }
        setData(result)
      }
      setError(false)
    } catch {
      setError(true)
    } finally {
      fetching.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    void refresh()
    return pollVisible(() => void refresh(true), 5000)
  }, [])
  const current = selected ? data?.items.find((c) => c.id === selected) : data?.items[0]
  function choose(c: Conversation) {
    setSelected(c.id)
    setMobile(true)
    history.replaceState(null, '', '#' + c.id)
  }
  return (
    <>
      <header>
        <img src="/mark.svg" width="36" height="36" alt="" />
        <strong className="logo">Dellivery</strong>
        <span className="product">NDR Rescue</span>
        <div className="right">
          {data && <Cases items={data.items} choose={choose} />}
          <span className="sync">
            {data?.lastSync && (
              <>
                <Clock3 size={14} />
                Synced {format(data.lastSync, true)} IST
              </>
            )}
          </span>
          <span className="environment">
            <i />
            TMS sandbox
          </span>
          <ThemeToggle />
          <button
            title="Reload saved inbox"
            aria-label="Refresh inbox"
            disabled={busy}
            onClick={() => void refresh()}
            className="square"
          >
            <RefreshCw size={16} className={busy ? 'spin' : ''} />
          </button>
        </div>
      </header>
      {data && (
        <div className={mobile && current ? 'metrics-host hide-small' : 'metrics-host'}>
          <Report reports={data.reports} />
        </div>
      )}
      {error && (
        <div role="alert">
          The inbox could not refresh. <button onClick={() => void refresh()}>Try again</button>
        </div>
      )}
      {data ? (
        <main className={mobile && current ? 'view-chat' : ''}>
          <Queue items={data.items} selected={current?.id} choose={choose} />
          {current ? (
            <Detail
              key={current.id}
              c={current}
              visible={mobile || !narrow}
              update={(id, phase) => {
                void refresh(true)
                setData(
                  (d) =>
                    d && {
                      ...d,
                      items: d.items.map((item) => (item.id === id ? { ...item, phase } : item)),
                    },
                )
              }}
              back={() => {
                setMobile(false)
                history.replaceState(null, '', location.pathname)
              }}
            />
          ) : (
            <div className="empty">
              <Package size={38} />
              <strong>
                {selected
                  ? 'This report is no longer open. Choose another shipment.'
                  : 'Waiting for the first import'}
              </strong>
            </div>
          )}
        </main>
      ) : busy ? (
        <div className="loading">
          <RefreshCw size={21} className="spin" />
          Loading delivery reports…
        </div>
      ) : null}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
