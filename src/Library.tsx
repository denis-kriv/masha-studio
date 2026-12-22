import { useEffect, useRef, useState } from 'react'
import {
  Captions,
  FileText,
  FolderOpen,
  Layers,
  Mic,
  Music2,
  Plus,
  Type,
  Square,
  AudioLines,
  ImagePlus,
} from 'lucide-react'
import { Project, Kind, Asset, Library, Info, clock, src, Item } from './core'
import { Wave } from './Timeline'

export const panels = [
  { id: 'video', name: 'Медиа', Icon: FolderOpen },
  { id: 'audio', name: 'Звук', Icon: Music2 },
  { id: 'text', name: 'Текст', Icon: Type },
  { id: 'caption', name: 'Субтитры', Icon: Captions },
  { id: 'overlay', name: 'Вставки', Icon: Layers },
] as const
export function Nav({ panel, go }: { panel: Kind | null; go: (k: Kind) => void }) {
  return (
    <nav>
      {panels.map(({ id, name, Icon }) => (
        <button key={id} className={id === panel ? 'active' : ''} onClick={() => go(id)}>
          <Icon />
          {name}
        </button>
      ))}
    </nav>
  )
}
function Recorder({ record, notify }: { record: (file: File) => void; notify: (msg: string) => void }) {
  const ref = useRef<MediaRecorder | null>(null)
  const [running, run] = useState(false)
  useEffect(
    () => () => {
      if (ref.current) {
        ref.current.onstop = null
        ref.current.stream.getTracks().forEach((t) => t.stop())
      }
    },
    [],
  )
  async function start() {
    if (running) {
      ref.current?.stop()
      return
    }
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = (ref.current = new MediaRecorder(stream))
      const parts: Blob[] = []
      rec.ondataavailable = (e) => parts.push(e.data)
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop())
        run(false)
        record(
          new File(parts, 'Озвучка.' + (rec.mimeType.includes('mp4') ? 'm4a' : 'webm'), {
            type: rec.mimeType,
          }),
        )
      }
      rec.start()
      run(true)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      notify('Нет доступа к микрофону. Проверьте разрешение и защищённое подключение.')
    }
  }
  return (
    <button className={'sub ' + (running ? 'rec' : '')} onClick={start}>
      {running ? (
        <>
          <Square />
          Завершить запись
        </>
      ) : (
        <>
          <Mic />
          Записать озвучку
        </>
      )}
    </button>
  )
}

type Props = {
  p: Project
  lib: Library
  panel: Kind
  selected?: Item
  add: (a: Asset) => void
  action: (key: string) => void
  record: (file: File) => void
  info: Info
  pick: (i: Item) => void
  notify: (s: string) => void
  busy: string
}
export function Browser({ p, lib, panel, selected, add, action, record, info, pick, notify, busy }: Props) {
  const list = p.assets.map((id) => lib[id]).filter(Boolean)
  const sound = panel === 'audio',
    text = panel === 'text',
    cap = panel === 'caption'
  const shown = list.filter((a) => (sound ? a.audio : a.type !== 'audio'))
  const title = { video: 'Медиатека', overlay: 'Вставки', audio: 'Звук', caption: 'Субтитры', text: 'Текст' }[
    panel
  ]
  return (
    <div className="library">
      <h3>
        {title}
        {!!shown.length && !cap && !text && <span>{shown.length}</span>}
      </h3>
      {text || cap ? (
        <>
          <button className="import" onClick={() => action('addText')}>
            <Plus />
            {cap ? 'Добавить субтитр' : 'Добавить текст'}
          </button>
          {cap && (
            <>
              <button className="sub" onClick={() => action('srt')}>
                <FileText />
                Импорт SRT
              </button>
              {info.speech ? (
                <button className="sub" onClick={() => action('speech')}>
                  <AudioLines />
                  Распознать речь
                </button>
              ) : (
                <p>Для локального распознавания выполните make speech в папке проекта на Mac.</p>
              )}
            </>
          )}
          {p.items
            .filter((i) => i.kind === panel)
            .sort((a, b) => a.start - b.start)
            .map((i) => (
              <button
                key={i.id}
                className={'subtitle ' + (selected?.id === i.id ? 'on' : '')}
                onClick={() => pick(i)}
              >
                <small>{clock(i.start)}</small>
                {i.text}
              </button>
            ))}
        </>
      ) : (
        <>
          <button className="import" onClick={() => action('upload')} disabled={!!busy}>
            <Plus size={19} />
            {busy || 'Импортировать'}
          </button>
          {sound && <Recorder {...{ record, notify }} />}
          {panel === 'overlay' && (
            <p>
              Выберите видео или фото для наложения в позиции курсора. Звук вставки по умолчанию выключен.
            </p>
          )}
          {sound && <p>Выберите аудио или видео, чтобы добавить его звук на отдельную дорожку.</p>}
          {shown.some((a) => a.hdr) && <p>HDR преобразуется в SDR для просмотра и экспорта.</p>}
          {!shown.length && !sound && (
            <div className="hint">
              <ImagePlus />
              Видео и фотографии
            </div>
          )}
          <div className={sound ? 'songs' : 'grid'}>
            {shown.map((a) => (
              <button
                key={a.id}
                className={'asset ' + (a.id === selected?.asset ? 'selected' : '')}
                title={'Добавить · ' + a.name}
                onClick={() => add(a)}
              >
                <div>
                  {sound ? <Wave data={a.wave} width={176} /> : <img src={src(a.id)} loading="lazy" />}
                  <span>{a.type === 'image' ? 'Фото' : clock(Math.ceil(a.duration), false)}</span>
                  <i>
                    <Plus size={15} />
                  </i>
                </div>
                <span>{a.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
