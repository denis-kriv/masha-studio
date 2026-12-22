import { useState } from 'react'
import { Check, Music2, Upload } from 'lucide-react'
import { Asset, Item, Library, clock, round, src } from './core'

type Props = {
  target: Item
  library: Library
  ids: string[]
  busy: string
  choice?: Asset
  choose: (asset?: Asset) => void
  upload: () => void
  apply: (asset: Asset, item: Item) => void
}

export function Replacement({ target, library, ids, busy, choice, choose, upload, apply }: Props) {
  const [offset, setOffset] = useState(0)
  const audio = target.kind === 'audio'
  const candidates = ids.map((id) => library[id]).filter((a) => a && (audio ? a.audio : a.type !== 'audio'))
  const still = choice?.type === 'image'
  const required = target.duration * target.speed
  const max = !choice || still ? 0 : Math.max(0, choice.duration - required)
  const short = choice && !still && choice.duration + 0.000001 < required
  const fitted = choice ? choice.duration / target.duration : 0
  function select(a?: Asset) {
    setOffset(0)
    choose(a)
  }
  function commit(fit: boolean) {
    if (!choice) return
    const duration = short && !fit ? round(choice.duration / target.speed) : target.duration
    apply(choice, {
      ...target,
      asset: choice.id,
      beats: choice.id === target.asset ? target.beats : [],
      inPoint: offset,
      duration,
      speed: fit ? fitted : target.speed,
      fadeIn: Math.min(target.fadeIn, duration),
      fadeOut: Math.min(target.fadeOut, duration),
    })
  }
  if (!choice)
    return (
      <div className="replacement">
        <p>
          {library[target.asset!]?.name} · {clock(target.duration)} · {target.speed}×
        </p>
        <button className="import" disabled={!!busy} onClick={upload}>
          <Upload />
          {busy || 'Выбрать с устройства'}
        </button>
        {!!candidates.length && (
          <>
            <h4>Из медиатеки</h4>
            <div className="grid">
              {candidates.map((a) => (
                <button
                  key={a.id}
                  className={'asset ' + (target.asset === a.id ? 'selected' : '')}
                  title={a.name}
                  disabled={!!busy}
                  onClick={() => select(a)}
                >
                  <div>
                    {a.type === 'audio' ? <Music2 /> : <img src={src(a.id)} alt="" />}
                    <span>{a.type === 'image' ? 'Фото' : clock(a.duration)}</span>
                  </div>
                  <span>{a.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    )
  return (
    <div className="replacement">
      <strong>{choice.name}</strong>
      {audio ? (
        <audio
          controls
          src={src(choice.id, 'sound')}
          ref={(el) => {
            if (el && !el.seeking && el.paused && Math.abs(el.currentTime - offset) > 0.02)
              el.currentTime = offset
          }}
        />
      ) : still ? (
        <img className="replace-preview" src={src(choice.id, 'proxy')} alt="Новое фото" />
      ) : (
        <video
          className="replace-preview"
          playsInline
          muted
          preload="auto"
          poster={src(choice.id)}
          src={src(choice.id, 'proxy')}
          ref={(el) => {
            if (el?.readyState && Math.abs(el.currentTime - offset) > 0.001) el.currentTime = offset
          }}
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = offset)}
        />
      )}
      {max > 0 && (
        <label>
          Начало в исходнике · {clock(offset)}
          <input
            type="range"
            min={0}
            max={max}
            step={audio ? 0.001 : 1 / 60}
            aria-label="Начало нового фрагмента"
            value={offset}
            onChange={(e) => setOffset(round(+e.target.value))}
          />
        </label>
      )}
      {short ? (
        <p>
          Новый материал короче. При обрезке длительность изменится с {clock(target.duration)} до{' '}
          {clock(choice.duration / target.speed)}.
          {target.kind === 'video' ? ' Следующие клипы сдвинутся.' : ''}
        </p>
      ) : (
        <p>Длительность {clock(target.duration)}, положение и настройки фрагмента сохранятся.</p>
      )}
      {short && fitted >= 0.25 && (
        <button className="primary" onClick={() => commit(true)}>
          Сохранить длину · {+fitted.toFixed(3)}×
        </button>
      )}
      <button className={short ? 'sub' : 'primary'} onClick={() => commit(false)}>
        <Check />
        {short ? 'Заменить и сократить' : 'Заменить фрагмент'}
      </button>
      <button className="sub" onClick={() => select()}>
        Выбрать другой файл
      </button>
    </div>
  )
}
