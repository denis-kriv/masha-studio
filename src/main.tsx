import { Phone } from './Phone'
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import {
  ArrowUpFromLine,
  Check,
  ChevronLeft,
  ChevronDown,
  CloudCheck,
  Copy,
  Download,
  Ellipsis,
  Film,
  History,
  Pencil,
  RefreshCw,
  Plus,
  Scissors,
  Settings2,
  Trash2,
  X,
  Undo2,
  SlidersHorizontal,
  Sun,
  Volume2,
  Gauge,
  Crop,
  Layers,
  AudioLines,
  Mic,
  Activity,
  MessageSquareText,
} from 'lucide-react'
import {
  api,
  Asset,
  arrange,
  clock,
  date,
  end,
  fields,
  frame,
  fromSrt,
  item,
  Item,
  Kind,
  Project,
  round,
  src,
  Summary,
  uid,
  upload,
  Job,
  Info,
  active,
  jobName,
} from './core'
import { Preview, usePlayer } from './Preview'
import { Timeline } from './Timeline'
import { Browser, Nav } from './Library'
import { Inspector } from './Inspector'
import { QuickEdit } from './QuickEdit'
import { Replacement } from './Replacement'
import { useSession } from './session'
import './style.css'

let toastTimer = 0
function notify(s: string) {
  const toast = document.querySelector<HTMLElement>('#toast')
  if (!toast) return
  toast.textContent = s
  toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.hidden = true), 4500)
}
function error(e: any) {
  notify(e.message || 'Ошибка соединения')
}
function Logo() {
  return (
    <div className="brand">
      <img src="/icon.svg" alt="" />
      Masha Studio
    </div>
  )
}
function Modal({ title, children, close }: { title: string; children: React.ReactNode; close?: () => void }) {
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && close?.()}>
      <div role="dialog" className="modal">
        <h3>
          {title}
          {close && (
            <button title="Закрыть" onClick={close}>
              <X />
            </button>
          )}
        </h3>
        {children}
      </div>
    </div>
  )
}
function Jobs({ jobs }: { jobs: Job[] }) {
  return (
    <>
      {jobs
        .filter((j) => ['export', 'preview'].includes(j.kind))
        .slice(0, 6)
        .map((j) => (
          <div className="job" key={j.id}>
            <div className="row">
              <span>
                {jobName(j)} · v{j.version} · {date(j.created)}
              </span>
              {active(j) ? (
                <b>{j.progress}%</b>
              ) : j.error ? (
                <b>Ошибка</b>
              ) : (
                <a href={j.result} download>
                  <Download size={15} />
                  Скачать
                </a>
              )}
            </div>
            {active(j) && <progress max="100" value={j.progress} />}
            {j.error && <p>{j.error}</p>}
          </div>
        ))}
    </>
  )
}
function Output({
  p,
  jobs,
  submit,
}: {
  p: Project
  jobs: Job[]
  submit: (k: string, body: any) => Promise<void>
}) {
  const [width, res] = useState(1080),
    [fps, rate] = useState(30),
    [bitrate, quality] = useState(24),
    [sending, set] = useState(false)
  return (
    <>
      <div className="options">
        <label>
          Разрешение
          <select
            value={width}
            onChange={(e) => {
              res(+e.target.value)
              quality(+e.target.value === 2160 ? 80 : 24)
            }}
          >
            <option value="1080">1080 × 1920</option>
            <option value="2160">2160 × 3840 · 4K</option>
          </select>
        </label>
        <label>
          Кадров в секунду
          <select value={fps} onChange={(e) => rate(+e.target.value)}>
            <option>30</option>
            <option>60</option>
          </select>
        </label>
        <label>
          Битрейт
          <select value={bitrate} onChange={(e) => quality(+e.target.value)}>
            {[12, 24, 40, 60, 80, 120, 160].map((n) => (
              <option key={n} value={n}>
                {n} Мбит/с
              </option>
            ))}
          </select>
        </label>
        <p>
          MP4 · H.264 · AAC · SDR · {clock(p.duration)}
          <br />
          Экспорт из оригиналов на Mac. HDR преобразуется в SDR.
        </p>
        <button
          className="primary"
          disabled={sending || !p.duration}
          onClick={() => {
            set(true)
            submit('export', { width, fps, bitrate }).finally(() => set(false))
          }}
        >
          <ArrowUpFromLine />
          Начать экспорт
        </button>
      </div>
      <Jobs jobs={jobs} />
    </>
  )
}
function Home({ open, jobs, info }: { open: (id: string) => void; jobs: Job[]; info: Info }) {
  const [list, set] = useState<Summary[]>([]),
    [menu, choose] = useState(''),
    [name, write] = useState(''),
    [form, mode] = useState('')
  const refresh = () => api<Summary[]>('/projects').then(set).catch(error)
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 3000)
    return () => clearInterval(id)
  }, [])
  const selected = list.find((p) => p.id === menu)
  async function accept() {
    try {
      if (form === 'Удалить проект' && selected)
        await api(`/projects/${menu}?version=${selected.version}`, 'DELETE')
      else if (form === 'Переименовать' && selected)
        await api('/projects/' + menu, 'PATCH', { version: selected.version, name, author: 'Вручную' })
      else {
        const p = await api<Project>('/projects', 'POST', {
          name,
          copy: form === 'Создать копию' ? menu : null,
        })
        open(p.id)
      }
      mode('')
      choose('')
      refresh()
    } catch (e) {
      error(e)
    }
  }
  return (
    <div className="home">
      <header>
        <Logo />
        <div className="right">
          <Phone enabled={info.phone} />
        </div>
      </header>
      <div className="homecontent">
        <div className="row">
          <h2>Проекты</h2>
          <button
            className="primary right"
            onClick={() => {
              choose('')
              write('Новый проект')
              mode('Новый проект')
            }}
          >
            <Plus />
            Создать проект
          </button>
        </div>
        <div className="projects">
          {list.map((p) => {
            const processing = jobs.find((j) => j.project === p.id && active(j))
            const last = jobs.find((j) => j.project === p.id && j.kind === 'export')
            return (
              <article key={p.id}>
                <button className="poster" onClick={() => open(p.id)}>
                  {p.cover ? <img src={src(p.cover)} /> : <Film size={34} />}
                  {p.id === info.demo && <small>Тестовый проект</small>}
                  <span>{clock(p.duration)}</span>
                </button>
                <div className="row">
                  <button className="pname" onClick={() => open(p.id)}>
                    {p.name}
                  </button>
                  <button className="right" title="Меню проекта" onClick={() => choose(p.id)}>
                    <Ellipsis />
                  </button>
                </div>
                <p>
                  {date(p.updated)}
                  {processing
                    ? ` · ${jobName(processing)} ${processing.progress}%`
                    : last && (
                        <span>
                          {' '}
                          ·{' '}
                          {last.error ? (
                            'Ошибка экспорта'
                          ) : (
                            <a href={last.result} download>
                              Скачать v{last.version}
                            </a>
                          )}
                        </span>
                      )}
                </p>
              </article>
            )
          })}
        </div>
      </div>
      {selected && !form && (
        <Modal title={selected.name} close={() => choose('')}>
          <button
            className="sub"
            onClick={() => {
              write(selected.name)
              mode('Переименовать')
            }}
          >
            <Pencil />
            Переименовать
          </button>
          <button
            className="sub"
            onClick={() => {
              write(selected.name + ' · копия')
              mode('Создать копию')
            }}
          >
            <Copy />
            Дублировать
          </button>
          <button className="sub danger" onClick={() => mode('Удалить проект')}>
            <Trash2 />
            Удалить
          </button>
        </Modal>
      )}
      {form && (
        <Modal
          title={form}
          close={() => {
            mode('')
            choose('')
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              accept()
            }}
          >
            {form === 'Удалить проект' ? (
              <p>
                Удалить «{selected?.name}» со всеми версиями? Отменить удаление нельзя. Исходные файлы
                сохранятся на Mac.
              </p>
            ) : (
              <input
                aria-label="Название"
                maxLength={150}
                autoFocus
                onFocus={(e) => e.target.select()}
                value={name}
                onChange={(e) => write(e.target.value)}
              />
            )}
            <button className="primary" disabled={!name.trim() && form !== 'Удалить проект'}>
              {form === 'Удалить проект' ? 'Удалить' : form === 'Переименовать' ? 'Сохранить' : 'Создать'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}

function Editor({
  initial,
  open,
  info,
  jobs,
  refresh,
}: {
  initial: Project
  open: (id: string) => void
  info: Info
  jobs: Job[]
  refresh: () => void
}) {
  const session = useSession(initial, notify)
  const { p, lib, live, revision, selection, select, flush, replace, canUndo, canRedo, status } = session
  const player = usePlayer(p, lib, notify)
  const { time, playing, seek, pause } = player
  const [panel, setPanel] = useState<Kind>('video'),
    [sheet, drawer] = useState(''),
    [dialog, modal] = useState(''),
    [tab, switchTab] = useState('')
  useEffect(() => {
    if (p.version !== initial.version && p.author !== 'Вручную') player.pause()
  }, [p.version])
  const [history, versions] = useState<Summary[]>([]),
    [fonts, setFonts] = useState<Record<string, string>>({})
  const [busy, working] = useState(''),
    [mobile, device] = useState(window.innerWidth <= 820)
  const textField = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null),
    mode = useRef(''),
    speech = useRef('')
  const selected = p.items.find((i) => i.id === selection)
  const media = lib[selected?.asset || '']
  const picture = selected?.kind === 'video' || selected?.kind === 'overlay'
  function properties(tab: string) {
    pause()
    if (selected && (time < selected.start || time >= end(selected))) seek(selected.start)
    switchTab(tab)
    drawer('inspector')
  }
  const [target, setTarget] = useState<Item>()
  const [choice, choose] = useState<Asset>()
  function closeReplacement() {
    setTarget(undefined)
    choose(undefined)
    modal('')
  }
  function applyReplacement(a: Asset, item: Item) {
    const current = live.current
    const original = current.items.find((i) => i.id === item.id)
    if (!original || !target || JSON.stringify(original) !== JSON.stringify(target)) {
      notify('Фрагмент изменился. Выберите его заново.')
      closeReplacement()
      return
    }
    change({
      ...current,
      assets: [...new Set([...current.assets, a.id])],
      items: current.items.map((i) => (i.id === item.id ? item : i)),
    })
    pick(item, true)
    closeReplacement()
  }
  const path = '/projects/' + p.id
  const running = jobs.find((j) => active(j) && j.kind !== 'import')
  const importing = jobs.filter((j) => active(j) && j.kind === 'import')
  const uploadStatus =
    busy && importing.length
      ? 'Импорт ' + Math.round(importing.reduce((n, j) => n + j.progress, 0) / importing.length) + '%'
      : busy
  useEffect(() => {
    const media = matchMedia('(max-width:820px)')
    const resize = () => device(media.matches)
    media.addEventListener('change', resize)
    api('/fonts').then(setFonts).catch(error)
    return () => media.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    for (const key in fonts) {
      const f = new FontFace('f' + key, `url(/api/fonts/${key})`)
      f.load()
        .then((font) => document.fonts.add(font))
        .catch(() => notify('Не удалось загрузить шрифт ' + fonts[key]))
    }
  }, [fonts])
  function change(next: Project, key?: string) {
    pause()
    session.change(next, key)
  }
  function edit(i: Item, key?: string) {
    const p = live.current
    change({ ...p, items: p.items.map((it) => (it.id === i.id ? i : it)) }, key)
  }
  function undo(r = false) {
    pause()
    session.undo(r)
  }
  function pick(i: Item | undefined, jump = false) {
    select(i?.id)
    if (i?.id !== selection) switchTab('')
    if (jump && i && (time < i.start || time >= end(i))) seek(i.start)
    if (i) setPanel(i.kind)
  }
  function editText(i: Item) {
    // Focus inside the original gesture so iOS can bring up the keyboard.
    flushSync(() => {
      pick(i)
      switchTab('Текст')
      if (mobile) drawer('inspector')
    })
    textField.current?.focus()
    textField.current?.select()
  }
  function go(k: Kind) {
    pause()
    setPanel(k)
    drawer('library')
  }
  function append(items: Item[], assets: Asset[] = []) {
    const current = live.current
    const next = arrange({
      ...current,
      assets: [...new Set([...current.assets, ...assets.map((a) => a.id)])],
      items: [...current.items, ...items],
    })
    change(next)
    if (items.length) {
      const target = next.items.find((x) => x.id === items[0].id)!
      pick(target, true)
      drawer('')
    }
  }
  function insert(list: Asset[], kind: Kind, at = time) {
    let start = at
    const added = list.map((a) => {
      const k = a.type === 'audio' || kind === 'audio' ? 'audio' : kind === 'overlay' ? 'overlay' : 'video'
      const i = item(k, { asset: a.id, duration: a.duration, start })
      start += i.duration
      return i
    })
    append(added, list)
  }
  async function ingest(files: File[], kind: Kind, replacing?: Item) {
    if (!files.length) return
    const loaded: Asset[] = []
    working('Загрузка…')
    try {
      await Promise.all(
        files.map(async (f, j) => {
          try {
            const a = await upload(f, p.id)
            if (kind === 'audio' && !a.audio) throw Error('У файла нет звуковой дорожки')
            if (replacing && kind !== 'audio' && a.type === 'audio') throw Error('Выберите видео или фото')
            loaded[j] = a
            working(`Готово ${loaded.filter(Boolean).length} из ${files.length}`)
          } catch (e) {
            error(e)
          }
        }),
      )
      const assets = loaded.filter(Boolean)
      if (!assets.length) return
      session.setLib((old) => ({ ...old, ...Object.fromEntries(assets.map((a) => [a.id, a])) }))
      if (assets.some((a) => a.hdr)) notify('HDR будет преобразован в SDR')
      if (replacing) choose(assets[0])
      else insert(assets, kind)
    } finally {
      working('')
      refresh()
    }
  }
  async function picked(files: File[]) {
    const f = files[0]
    if (!f) return
    try {
      if (mode.current === 'srt') {
        append(fromSrt(await f.text()))
        return
      }
      if (mode.current === 'font') {
        const form = new FormData()
        form.append('file', f)
        const result = await api('/fonts', 'POST', form)
        setFonts((old) => ({ ...old, [result.id]: result.name }))
        if (selected) edit({ ...selected, font: result.id })
        return
      }
      const replacing = mode.current === 'replace-upload' ? target : undefined
      if (mode.current === 'replace-upload' && !replacing) return
      await ingest(files, replacing?.kind || panel, replacing)
    } catch (e) {
      error(e)
    }
  }
  async function submit(k: string, body = {}) {
    pause()
    try {
      await flush()
      const j = await api<Job>(path + '/jobs/' + k, 'POST', { ...body, version: revision.current })
      if (k === 'separate') {
        localStorage.setItem('voice:' + p.id, j.id)
        drawer('')
        notify('Отделяю голос на Mac. Можно продолжать монтаж.')
      }
      if (k === 'transcribe') {
        speech.current = j.id
        localStorage.setItem('speech:' + p.id, j.id)
        drawer('')
        notify('Распознавание началось')
      }
      refresh()
    } catch (e) {
      error(e)
    }
  }
  useEffect(() => {
    const j = jobs.find((j) => j.id === (speech.current || localStorage.getItem('speech:' + p.id)))
    if (!j || active(j)) return
    speech.current = ''
    localStorage.removeItem('speech:' + p.id)
    if (j.error) notify(j.error)
    else if (!j.result.length) notify('Речь не найдена')
    else if (
      j.version === revision.current ||
      confirm('Проект изменился. Добавить субтитры с прежними метками времени?')
    )
      append(j.result)
  }, [jobs])
  useEffect(() => {
    const key = 'voice:' + p.id
    const id = localStorage.getItem(key)
    if (!id) return
    const job = jobs.find((j) => j.id === id && j.project === p.id)
    if (!job || active(job)) return
    localStorage.removeItem(key)
    if (job.error) return notify(job.error)
    const r = job.result
    const project = live.current
    const source = project.items.find((x) => x.id === r.item)
    const assets = [...new Set([...project.assets, r.voice, r.backing])] as string[]
    if (
      !source ||
      source.asset !== r.asset ||
      source.inPoint !== r.inPoint ||
      Math.abs(source.duration * source.speed - r.length) > 0.0001
    ) {
      change({ ...project, assets })
      notify('Фрагмент изменён. Голос и фон добавлены только в медиатеку.')
      return
    }
    const track = (asset: string, mute: boolean) =>
      item('audio', {
        asset,
        mute,
        duration: source.duration,
        start: source.start,
        speed: source.speed,
        gain: source.gain,
        fadeIn: source.fadeIn,
        fadeOut: source.fadeOut,
      })
    const voice = track(r.voice, false)
    change({
      ...project,
      assets,
      items: [
        ...project.items.map((i) => (i.id === source.id ? { ...i, mute: true } : i)),
        voice,
        track(r.backing, true),
      ],
    })
    pick(voice, true)
    notify('Голос и фон на отдельных дорожках. Фон и оригинал выключены.')
  }, [jobs])
  function action(k: string) {
    if (k === 'mark' && selected?.kind === 'audio') {
      const current = live.current
      const clip = current.items.find((i) => i.id === selected.id)
      if (!clip || time < clip.start || time >= end(clip)) return notify('Курсор должен быть на музыке')
      const t = round(clip.inPoint + (time - clip.start) * clip.speed)
      const marks = clip.beats || []
      const index = marks.findIndex((x) => Math.abs(x - t) < 0.055 * clip.speed)
      if (playing && index !== -1) return
      const beats = index !== -1 ? marks.filter((_, k) => k !== index) : [...marks, t].sort((a, b) => a - b)
      session.change({
        ...current,
        items: current.items.map((i) => (i.id === clip.id ? { ...clip, beats } : i)),
      })
      return
    }
    pause()
    const i = selected
    if (k === 'replace' && i?.asset) {
      if (busy) return notify('Дождитесь загрузки файла')
      setTarget(i)
      choose(undefined)
      drawer('')
      modal('replace')
      return
    }
    if (['upload', 'srt', 'font', 'replace-upload'].includes(k)) {
      const input = file.current!
      mode.current = k
      input.accept =
        k === 'srt'
          ? '.srt'
          : k === 'font'
            ? '.ttf,.otf'
            : (k === 'replace-upload' ? target?.kind : panel) === 'audio'
              ? 'audio/*,video/*'
              : 'image/*,video/*'
      input.multiple = k === 'upload'
      input.value = ''
      input.click()
      return
    }
    if (k === 'addText') {
      const it = item(panel === 'caption' ? 'caption' : 'text', {
        start: time >= p.duration ? 0 : time,
        text: panel === 'caption' ? 'субтитр' : 'ваш текст',
      })
      append([it])
      drawer('inspector')
      return
    }
    if (k === 'speech') {
      if (jobs.some((j) => active(j) && j.kind === 'transcribe')) notify('Распознавание уже идёт')
      else submit('transcribe')
      return
    }
    if (!i) return
    if (k === 'separate') {
      if (!info.voice)
        return notify('Выполните make voice в папке проекта на Mac и обновите страницу.')
      if (localStorage.getItem('voice:' + p.id) || jobs.some((j) => active(j) && j.kind === 'separate'))
        return notify('Уже отделяю голос')
      if (
        confirm(
          'Создать две дорожки «Голос» и «Фон»? Оригинал и фон будут выключены. Обработка выполняется на Mac.',
        )
      )
        submit('separate', { item: i.id })
      return
    }
    if (k === 'overlay' && i.kind === 'video') {
      append([{ ...i, id: uid(), kind: 'overlay', scale: Math.max(0.05, i.scale * 0.6), mute: true }])
      properties('Видео')
      return
    }
    const patch = (list: Item[]) =>
      change({ ...p, items: p.items.flatMap((j) => (j.id === i.id ? list : [j])) })
    if (k === 'split') {
      const d = round((i.kind === 'audio' ? Math.round(time * 1000) / 1000 : frame(time)) - i.start)
      if (d < 0.01 || i.duration - d < 0.01) {
        notify('Поставьте курсор внутри фрагмента')
        return
      }
      const right = {
        ...i,
        id: uid(),
        start: round(i.start + d),
        duration: round(i.duration - d),
        inPoint: i.asset && lib[i.asset]?.type !== 'image' ? round(i.inPoint + d * i.speed) : 0,
        fadeIn: 0,
      }
      patch([{ ...i, duration: d, fadeOut: 0 }, right])
      select(right.id)
    }
    if (k === 'delete') {
      patch([])
      select(undefined)
      drawer('')
    }
    if (k === 'copy') {
      const copy = { ...i, id: uid(), start: round(end(i)) }
      patch([i, copy])
      pick(copy, true)
    }
    if (k === 'extract') {
      const sound = { ...i, id: uid(), kind: 'audio' as const, mute: false }
      patch([{ ...i, mute: true }, sound])
      pick(sound, true)
    }
    if (k === 'cross') {
      const next = p.items
        .filter((j) => j.kind === 'audio' && j.start > i.start)
        .sort((a, b) => a.start - b.start)[0]
      if (!next) {
        notify('Добавьте следующий звуковой фрагмент')
        return
      }
      const ms = Number(
        prompt('Длительность кроссфейда в мс. Следующий звук сдвинется к концу выбранного.', '50')?.replace(
          ',',
          '.',
        ),
      )
      if (!ms || ms < 0) return
      const d = Math.min(i.duration, next.duration, ms / 1000)
      change({
        ...p,
        items: p.items.map((j) =>
          j.id === i.id
            ? { ...j, fadeOut: d }
            : j.id === next.id
              ? { ...j, fadeIn: d, start: round(end(i) - d) }
              : j,
        ),
      })
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (dialog || session.conflict || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName))
        return
      if (e.code === 'Space') {
        e.preventDefault()
        player.toggle()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        seek(frame(time + (e.key === 'ArrowRight' ? 1 : -1) / 60))
      }
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
        e.preventDefault()
        undo(e.shiftKey)
      }
      if (e.code === 'KeyS' && !e.metaKey && !e.ctrlKey) action('split')
      if (['Backspace', 'Delete'].includes(e.key)) action('delete')
      if (e.key === 'Escape') {
        drawer('')
        select(undefined)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  async function showHistory() {
    pause()
    try {
      await flush()
      versions(await api(path + '/versions'))
      modal('history')
    } catch (e) {
      error(e)
    }
  }
  const browser = (
    <Browser
      {...{ p, lib, panel, selected, action, info, notify }}
      busy={uploadStatus}
      add={(a) => insert([a], panel)}
      record={(f) => ingest([f], 'audio')}
      pick={(i) => {
        pick(i, true)
        drawer('inspector')
      }}
    />
  )
  const inspector = selected ? (
    <Inspector
      key={selected.id}
      {...{ p, edit, change, action, fonts, tab, switchTab, notify, time, textField }}
      i={selected}
      a={lib[selected.asset!]}
    />
  ) : (
    <div className="hint">
      <SlidersHorizontal />
      Выберите фрагмент на шкале
    </div>
  )
  return (
    <div className="editor">
      <header>
        <button
          title="Все проекты"
          className="back"
          onClick={async () => {
            if (busy) return notify('Дождитесь загрузки файлов')
            pause()
            try {
              await flush()
              open('')
            } catch {}
          }}
        >
          <ChevronLeft />
          <Logo />
        </button>
        <button
          className="projectTitle"
          onClick={() => {
            const name = prompt('Название проекта', p.name)?.trim()
            if (name) change({ ...p, name })
          }}
        >
          <b>{p.name}</b>
          <ChevronDown size={15} />
        </button>
        <div className="row right">
          <button className="status" title={status} onClick={() => flush().catch(() => {})}>
            {busy || running ? <i className="spinner" /> : <CloudCheck size={17} />}
            <span>
              {uploadStatus || (running ? jobName(running) + ' ' + running.progress + '%' : status)}
            </span>
          </button>
          {!mobile && <Phone enabled={info.phone} project={p.id} />}
          <button
            title="Быстрая правка"
            aria-label="Быстрая правка"
            disabled={!selected}
            onClick={() => {
              pause()
              modal('quick')
            }}
          >
            <MessageSquareText />
          </button>
          <button title="История версий" onClick={showHistory}>
            <History />
          </button>
          <button
            className="primary"
            onClick={() => {
              pause()
              modal('export')
            }}
          >
            <ArrowUpFromLine size={17} />
            Экспорт
          </button>
        </div>
      </header>
      <input type="file" hidden ref={file} onChange={(e) => picked(Array.from(e.target.files || []))} />
      <div className="workspace">
        {!mobile && (
          <aside className="left">
            <Nav panel={panel} go={go} />
            {browser}
          </aside>
        )}
        <Preview
          {...{ p, lib, player, selected, edit, undo, canUndo, canRedo }}
          pick={pick}
          editText={editText}
          add={() => {
            setPanel('video')
            mode.current = 'upload'
            const f = file.current!
            f.accept = 'video/*,image/*'
            f.multiple = true
            f.value = ''
            f.click()
          }}
        />
        {!mobile && <aside className="rightside">{inspector}</aside>}
      </div>
      <Timeline
        {...{ p, lib, time, playing, seek, selected, change, undo, canUndo, canRedo, action, mobile }}
        select={pick}
        add={(k) => {
          if (k === 'video') {
            setPanel(k)
            const f = file.current!
            mode.current = 'upload'
            f.accept = 'video/*,image/*'
            f.multiple = true
            f.value = ''
            f.click()
          } else go(k)
        }}
      />
      {mobile && (
        <footer>
          {selected ? (
            <nav className="editActions" key={selected.kind}>
              <button onClick={() => select(undefined)}>
                <ChevronLeft />
                Ещё
              </button>
              <button onClick={() => properties('')}>
                <Settings2 />
                Свойства
              </button>
              {picture && (
                <button onClick={() => properties('Настройки')}>
                  <Sun />
                  Настройки
                </button>
              )}
              <button onClick={() => action('split')}>
                <Scissors />
                Разделить
              </button>
              {media?.audio && (
                <button onClick={() => properties('Звук')}>
                  <Volume2 />
                  Громкость
                </button>
              )}
              {selected.kind === 'audio' && (
                <>
                  <button onClick={() => properties('Биты')}>
                    <Activity />
                    Биты
                  </button>
                  <button
                    className="markBeat"
                    title="Отметить бит при воспроизведении"
                    onClick={() => action('mark')}
                  >
                    <Plus />
                    Бит
                  </button>
                </>
              )}
              {selected.asset && (
                <button title="Заменить фрагмент" onClick={() => action('replace')}>
                  <RefreshCw />
                  Заменить
                </button>
              )}
              <button onClick={() => action('copy')}>
                <Copy />
                Копия
              </button>
              <button onClick={() => action('delete')}>
                <Trash2 />
                Удалить
              </button>
              {media && media.type !== 'image' && (
                <button aria-label="Изменить скорость" onClick={() => properties('Скорость')}>
                  <Gauge />
                  Скорость
                </button>
              )}
              {picture && (
                <>
                  <button onClick={() => properties('Видео')}>
                    <Crop />
                    Кадрирование
                  </button>
                  <button
                    onClick={() => (selected.kind === 'video' ? action('overlay') : properties('Видео'))}
                  >
                    <Layers />
                    Наложение
                  </button>
                </>
              )}
              {picture && media?.audio && (
                <button onClick={() => action('extract')}>
                  <AudioLines />
                  Извлечь звук
                </button>
              )}
              {media?.audio && (
                <button onClick={() => action('separate')}>
                  <Mic />
                  Отделить голос
                </button>
              )}
              {!selected.asset && (
                <button onClick={() => go('video')}>
                  <Plus />
                  Медиа
                </button>
              )}
            </nav>
          ) : (
            <Nav panel={null} go={go} />
          )}
        </footer>
      )}
      {mobile && sheet && (
        <div
          className="sheetscrim"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) drawer('')
          }}
        >
          <div className="sheet">
            <button title="Готово" className="done" onClick={() => drawer('')}>
              <Check />
            </button>
            {sheet === 'library' ? browser : inspector}
          </div>
        </div>
      )}
      {dialog === 'quick' && selected && (
        <Modal title="Быстрая правка" close={() => modal('')}>
          <QuickEdit
            key={selected.id}
            i={selected}
            a={media}
            apply={(next) => {
              edit(next)
              modal('')
              pick(next, true)
            }}
          />
        </Modal>
      )}
      {dialog === 'replace' && target && (
        <Modal title="Заменить фрагмент" close={busy ? undefined : closeReplacement}>
          <Replacement
            target={target}
            library={lib}
            ids={p.assets}
            busy={uploadStatus}
            choice={choice}
            choose={choose}
            upload={() => action('replace-upload')}
            apply={applyReplacement}
          />
        </Modal>
      )}
      {dialog === 'export' && (
        <Modal title="Экспорт видео" close={() => modal('')}>
          <Output {...{ p, jobs, submit }} />
        </Modal>
      )}
      {dialog === 'history' && (
        <Modal title="История версий" close={() => modal('')}>
          {history.map((v) => (
            <button
              key={v.version}
              className="version"
              disabled={v.version === revision.current}
              onClick={async () => {
                if (!confirm('Восстановить версию ' + v.version + '? Текущий монтаж останется в истории.'))
                  return
                try {
                  replace(
                    await api(path, 'PATCH', {
                      version: revision.current,
                      restore: v.version,
                      author: 'Восстановление',
                    }),
                  )
                  modal('')
                  seek(0)
                } catch (e) {
                  error(e)
                }
              }}
            >
              <div>
                Версия {v.version} · {v.author}
                <p>
                  {date(v.updated)} · {clock(v.duration)}
                </p>
              </div>
              {v.version === revision.current ? <Check /> : <Undo2 />}
            </button>
          ))}
        </Modal>
      )}
      {session.conflict && (
        <Modal title="Есть другая версия">
          <p>
            Проект уже изменился. Сохраните свои изменения отдельной копией или загрузите версию с Mac,
            отбросив местные правки.
          </p>
          <button
            className="primary"
            onClick={async () => {
              try {
                const c = await api<Project>('/projects', 'POST', { name: p.name + ' · копия' })
                await api('/projects/' + c.id, 'PUT', {
                  ...fields(live.current),
                  name: c.name,
                  version: c.version,
                })
                localStorage.removeItem('masha:' + p.id)
                open(c.id)
              } catch (e) {
                error(e)
              }
            }}
          >
            Сохранить копию
          </button>
          <button
            className="sub"
            onClick={async () => {
              try {
                replace(await api(path))
              } catch (e) {
                error(e)
              }
            }}
          >
            Загрузить с Mac
          </button>
        </Modal>
      )}
    </div>
  )
}

function App() {
  const [info, ready] = useState<Info>(),
    [project, set] = useState<Project>(),
    [jobs, list] = useState<Job[]>([]),
    [failure, fail] = useState('')
  const id = project?.id || ''
  const refresh = () =>
    api<Job[]>('/jobs' + (id ? '?project=' + id : ''))
      .then(list)
      .catch(() => {})
  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 1400)
    return () => clearInterval(timer)
  }, [id, info])
  async function open(key: string) {
    try {
      const next = key ? await api<Project>('/projects/' + key) : undefined
      set(next)
      location.hash = key ? 'p/' + key : 'projects'
    } catch (e) {
      error(e)
    }
  }
  useEffect(() => {
    async function start() {
      if (location.hash.startsWith('#pair=')) {
        const params = new URLSearchParams(location.hash.slice(1))
        const r = await fetch('/pair', { method: 'POST', body: params.get('pair') })
        if (!r.ok) throw Error('Ссылка устарела. Снова отсканируйте QR-код на Mac.')
        history.replaceState(null, '', params.get('project') ? '/#p/' + params.get('project') : '/#projects')
      }
      const env = await api<Info>('/info')
      const key = location.hash.startsWith('#p/')
        ? location.hash.slice(3)
        : location.hash || location.protocol === 'https:'
          ? ''
          : env.demo
      if (key)
        try {
          set(await api<Project>('/projects/' + key))
        } catch {}
      ready(env)
    }
    start().catch((e) => fail(e.message))
  }, [])
  useEffect(() => {
    function route() {
      const key = location.hash.startsWith('#p/') ? location.hash.slice(3) : ''
      if (key !== id) open(key)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [id])
  return (
    <>
      {failure ? (
        <div className="hint">{failure}</div>
      ) : !info ? (
        <div className="hint">
          <i className="spinner" />
          Загрузка студии…
        </div>
      ) : project ? (
        <Editor
          key={project.id}
          initial={project}
          jobs={jobs.filter((j) => j.project === id)}
          {...{ info, open, refresh }}
        />
      ) : (
        <Home {...{ jobs, info, open }} />
      )}
      <div id="toast" hidden />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
