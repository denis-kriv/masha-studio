import { useState } from 'react'
import { Smartphone, X } from 'lucide-react'
type Pair = { url: string; qr: string; fingerprint: string }
export function Phone({ enabled, project }: { enabled: boolean; project?: string }) {
  const [on, set] = useState(enabled),
    [visible, show] = useState(false),
    [data, setData] = useState<Pair>(),
    [err, error] = useState(''),
    [busy, wait] = useState(false)
  if (location.protocol !== 'http:') return null
  async function access(open: boolean) {
    wait(true)
    error('')
    try {
      const r = await fetch('/api/phone' + (project ? '?project=' + encodeURIComponent(project) : ''), {
        method: open ? 'POST' : 'DELETE',
        headers: { 'X-Studio': 'local' },
      })
      const result = await r.json()
      if (!r.ok) throw Error(result.detail || 'Не удалось изменить доступ')
      set(open)
      setData(open ? result : undefined)
      if (!open) show(false)
    } catch (e: any) {
      error(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button className={on ? 'on' : ''} title="Подключить iPhone" onClick={() => show(true)}>
        <Smartphone />
      </button>
      {visible && (
        <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && show(false)}>
          <div role="dialog" className="modal phone">
            <h3>
              Подключение iPhone
              <button onClick={() => show(false)} title="Закрыть">
                <X />
              </button>
            </h3>
            {data ? (
              <>
                <img src={data.qr} alt="Код подключения" />
                <p>
                  Откройте QR-код камерой iPhone в той же сети Wi-Fi. Ссылка даёт доступ ко всем проектам. Не
                  пересылайте её.
                </p>
                <p>Адрес Mac · {data.url}</p>
                <p>
                  Сертификат локальный. Если Safari покажет предупреждение, проверьте адрес и отпечаток
                  сертификата перед подключением.
                </p>
                <small>SHA-256 · {data.fingerprint}</small>
                <p>Доступ останется включён до отключения или перезапуска студии.</p>
              </>
            ) : (
              <>
                <p>
                  Используйте только домашний Wi-Fi. Студия откроет доступ по HTTPS в локальной сети для
                  устройств со ссылкой из QR-кода.
                </p>
                <button className="primary" disabled={busy} onClick={() => access(true)}>
                  {on ? 'Показать QR-код' : 'Включить и показать QR-код'}
                </button>
              </>
            )}
            {err && <p className="danger">{err}</p>}
            {on && (
              <button className="sub" disabled={busy} onClick={() => access(false)}>
                Отключить доступ
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
