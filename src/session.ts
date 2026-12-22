import { useEffect, useRef, useState } from 'react'
import { api, arrange, fields, first, Project, Library, Asset, Summary } from './core'

export function useSession(initial: Project, notify: (s: string) => void) {
  const [p, show] = useState(initial),
    live = useRef(p),
    revision = useRef(p.version)
  const [lib, setLib] = useState<Library>({}),
    [selection, select] = useState<string | undefined>(first(initial)?.id)
  const [status, setStatus] = useState('Сохранено'),
    [conflict, setConflict] = useState(false)
  const history = useRef<Project[]>([]),
    future = useRef<Project[]>([])
  const dirty = useRef(false),
    saving = useRef<Promise<void> | null>(null),
    timer = useRef(0),
    last = useRef({ key: '', at: 0 })
  const path = '/projects/' + p.id
  const draft = 'masha:' + p.id
  const cache = () => {
    try {
      localStorage.setItem(draft, JSON.stringify({ ...fields(live.current), version: revision.current }))
    } catch {}
  }
  function flush(): Promise<void> {
    window.clearTimeout(timer.current)
    if (saving.current) return saving.current
    if (!dirty.current) return Promise.resolve()
    const save = async () => {
      try {
        while (dirty.current) {
          const snapshot = live.current
          setStatus('Сохранение…')
          const next = await api<Project>(path, 'PUT', { ...fields(snapshot), version: revision.current })
          revision.current = next.version
          if (live.current === snapshot) {
            dirty.current = false
            localStorage.removeItem(draft)
            live.current = next
            show(next)
          } else cache()
        }
        setStatus('Сохранено')
      } catch (e: any) {
        setStatus('Не сохранено')
        if (e.status === 409) setConflict(true)
        else notify(e.message)
        throw e
      } finally {
        saving.current = null
      }
    }
    return (saving.current = save())
  }
  function paint(next: Project) {
    live.current = next
    show(next)
  }
  function change(next: Project, key = '', undoable = true) {
    if (undoable) {
      if (
        !key ||
        key !== last.current.key ||
        (!key.startsWith('gesture') && performance.now() - last.current.at > 700)
      )
        history.current = [...history.current.slice(-79), live.current]
      future.current = []
    }
    last.current = { key, at: performance.now() }
    paint(arrange({ ...next, version: revision.current }))
    dirty.current = true
    setStatus('Сохранение…')
    cache()
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => flush().catch(() => {}), 450)
  }
  function undo(redo = false) {
    const [a, b] = redo ? [future.current, history.current] : [history.current, future.current]
    const next = a.pop()
    if (next) {
      b.push(live.current)
      change(next, '', false)
    }
  }
  function replace(project: Project) {
    dirty.current = false
    localStorage.removeItem(draft)
    revision.current = project.version
    history.current = []
    future.current = []
    setConflict(false)
    setStatus('Сохранено')
    paint(project)
    select(first(project)?.id)
  }
  useEffect(() => {
    const saved = localStorage.getItem(draft)
    if (saved) {
      const prev = JSON.parse(saved)
      if (prev.version === initial.version) change({ ...initial, ...prev })
      else {
        paint(arrange({ ...initial, ...prev }))
        setConflict(true)
      }
    }
    function hide() {
      if (document.hidden) flush().catch(() => {})
    }
    function warn(e: BeforeUnloadEvent) {
      if (dirty.current) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const id = setInterval(async () => {
      if (dirty.current || saving.current || document.hidden || localStorage.getItem(draft)) return
      try {
        const rows = await api<Summary[]>('/projects')
        const row = rows.find((x) => x.id === p.id)
        if (row && row.version > revision.current) {
          const project = await api<Project>(path)
          if (!dirty.current && project.version > revision.current) {
            replace(project)
            notify('Загружены изменения · ' + project.author)
          }
        }
      } catch {}
    }, 3000)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('beforeunload', warn)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('beforeunload', warn)
    }
  }, [])
  useEffect(() => {
    const missing = p.assets.filter((id) => !lib[id])
    if (missing.length)
      Promise.all(missing.map((id) => api<Asset>('/assets/' + id)))
        .then((arr) => setLib((old) => ({ ...old, ...Object.fromEntries(arr.map((a) => [a.id, a])) })))
        .catch((e) => notify(e.message))
  }, [p.assets.join()])
  return {
    p,
    lib,
    setLib,
    live,
    revision,
    selection,
    select,
    change,
    flush,
    undo,
    replace,
    canUndo: !!history.current.length,
    canRedo: !!future.current.length,
    status,
    conflict,
  }
}
