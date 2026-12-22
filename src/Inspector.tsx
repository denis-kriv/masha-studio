import { useLayoutEffect, useRef } from 'react'
import {
  AlignLeft,
  AlignRight,
  AlignCenter,
  RotateCcw,
  RefreshCw,
  VolumeX,
  Volume2,
  AudioLines,
  Upload,
  Plus,
} from 'lucide-react'
import { Project, Item, Asset, round, labels, styleOf, maxLength, trim, end } from './core'
import { detectBeats, localBeats } from './snapping'

import { Slider, Num } from './Slider'
import { Adjustments } from './Adjustments'
type Props = {
  textField: React.RefObject<HTMLTextAreaElement | null>
  time: number
  p: Project
  i: Item
  a?: Asset
  edit: (i: Item, key?: string) => void
  change: (p: Project) => void
  action: (k: string) => void
  fonts: Record<string, string>
  tab: string
  switchTab: (s: string) => void
  notify: (s: string) => void
}
export function Inspector({
  p,
  i,
  a,
  edit,
  change,
  action,
  fonts,
  tab,
  switchTab,
  notify,
  time,
  textField,
}: Props) {
  const text = !i.asset,
    caption = i.kind === 'caption',
    audio = i.kind === 'audio',
    photo = a?.type === 'image'
  const tabs = text
    ? ['Текст', 'Время']
    : audio
      ? ['Звук', 'Биты', 'Скорость']
      : ['Видео', 'Настройки', ...(photo ? [] : ['Скорость']), ...(a?.audio ? ['Звук'] : [])]
  const active = tabs.includes(tab) ? tab : tabs[0]
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    el.scrollTop = 0
    if (el.parentElement?.classList.contains('sheet')) el.parentElement.scrollTop = 0
  }, [active, i.id])
  const set = (props: Partial<Item>) => edit({ ...i, ...props }, Object.keys(props)[0] + i.id)
  const beats = i.beats || []
  const here = round(i.inPoint + (time - i.start) * i.speed)
  const close = beats.findIndex((t) => Math.abs(t - here) < 0.055 * i.speed)
  const crop = i.crop || [0, 0, 0, 0]
  function speed(n: number) {
    set({ speed: n, duration: round((i.duration * i.speed) / n) })
  }
  function batch(mode: string) {
    const shift =
      mode === 'shift' ? Number(prompt('Сдвиг в секундах, например −0.2', '0.1')?.replace(',', '.')) : 0
    if (!Number.isFinite(shift)) return
    const diff = Math.max(
      shift,
      -Math.min(...p.items.filter((x) => x.kind === 'caption').map((x) => x.start)),
    )
    change({
      ...p,
      items: p.items.map((x) =>
        x.kind !== 'caption'
          ? x
          : {
              ...x,
              ...(mode === 'shift'
                ? { start: round(x.start + diff) }
                : mode === 'pos'
                  ? { x: i.x, y: i.y }
                  : styleOf(i)),
            },
      ),
    })
    notify('Субтитры обновлены')
  }
  const timing = (
    <section>
      <h4>Время</h4>
      <div className="pair">
        {i.kind !== 'video' && (
          <label>
            Начало
            <Num name="Начало" value={i.start} min={0} max={7200} unit="с" set={(start) => set({ start })} />
          </label>
        )}
        {a && !photo && (
          <label>
            В исходнике
            <Num
              name="В исходнике"
              value={i.inPoint}
              min={0}
              max={Math.max(0, a.duration - i.duration * i.speed)}
              unit="с"
              set={(inPoint) => set({ inPoint })}
            />
          </label>
        )}
        <label>
          Длительность
          <Num
            name="Длительность"
            value={i.duration}
            min={0.016}
            max={maxLength(a, i)}
            unit="с"
            set={(duration) => edit(trim(i, a, 'right', i.start + duration))}
          />
        </label>
      </div>
    </section>
  )
  const pos = (
    <div className="pair">
      <label>
        Позиция X
        <Num
          name="Позиция X"
          unit="%"
          value={i.x * 100}
          step={1}
          min={-100}
          max={200}
          set={(x) => set({ x: x / 100 })}
        />
      </label>
      <label>
        Позиция Y
        <Num
          name="Позиция Y"
          unit="%"
          value={i.y * 100}
          step={1}
          min={-100}
          max={200}
          set={(y) => set({ y: y / 100 })}
        />
      </label>
    </div>
  )
  return (
    <div className="inspector" ref={root}>
      <h3 className="desktop">
        {text ? labels[i.kind] : audio ? 'Аудиофрагмент' : i.kind === 'video' ? 'Видеоклип' : 'Вставка'}
      </h3>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t} className={t === active ? 'active' : ''} onClick={() => switchTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {active === 'Настройки' && (
        <Adjustments
          grade={i.grade || {}}
          change={(grade, k) => edit({ ...i, grade }, k ? 'grade' + k + i.id : undefined)}
          apply={() => {
            if (
              !confirm(
                'Заменить настройки картинки у всех основных клипов? Положение и кадрирование сохранятся.',
              )
            )
              return
            change({
              ...p,
              items: p.items.map((it) => (it.kind === 'video' ? { ...it, grade: i.grade } : it)),
            })
          }}
        />
      )}
      {active === 'Биты' && a && (
        <section>
          <h4>
            Биты на фрагменте <span>{localBeats(i).length}</span>
          </h4>
          <button
            className="import"
            onClick={() => {
              const found = detectBeats(i, a)
              if (!found.length) return notify('Явный ритм не найден. Поставьте биты вручную.')
              if (beats.length && !confirm('Заменить метки этого фрагмента?')) return
              edit({ ...i, beats: found })
              notify('Поставлено меток · ' + found.length)
            }}
          >
            Расставить автоматически
          </button>
          <button
            className="sub"
            disabled={time < i.start || time >= end(i)}
            onClick={() => {
              edit({
                ...i,
                beats:
                  close >= 0 ? beats.filter((_, j) => j !== close) : [...beats, here].sort((a, b) => a - b),
              })
            }}
          >
            {close >= 0 ? 'Убрать бит у курсора' : 'Поставить бит у курсора'}
          </button>
          <p>
            Чтобы отбить ритм вручную, нажимайте «+ Бит» при воспроизведении. С включённым магнитом текст и
            края клипов притягиваются к меткам.
          </p>
          {beats.length > 0 && (
            <button className="sub" onClick={() => edit({ ...i, beats: [] })}>
              Убрать все биты
            </button>
          )}
        </section>
      )}
      {active === 'Видео' && (
        <>
          <section>
            <h4>
              Кадрирование
              <button title="Сбросить" onClick={() => set({ x: 0.5, y: 0.5, scale: 1, crop: [0, 0, 0, 0] })}>
                <RotateCcw size={15} />
              </button>
            </h4>
            <Slider
              name="Масштаб"
              unit="%"
              value={Math.round(i.scale * 100)}
              min={5}
              max={600}
              set={(n) => set({ scale: n / 100 })}
            />
            {pos}
            <div className="pair">
              <button onClick={() => set({ scale: 1, x: 0.5, y: 0.5, crop: [0, 0, 0, 0] })}>Заполнить</button>
              {a && (
                <button
                  onClick={() =>
                    set({
                      scale: Math.max(
                        0.05,
                        Math.min(1080 / a.width, 1920 / a.height) / Math.max(1080 / a.width, 1920 / a.height),
                      ),
                      x: 0.5,
                      y: 0.5,
                      crop: [0, 0, 0, 0],
                    })
                  }
                >
                  Вписать
                </button>
              )}
            </div>
            <details className="crop">
              <summary>Обрезать края</summary>
              {['Сверху', 'Справа', 'Снизу', 'Слева'].map((name, k) => (
                <Slider
                  key={name}
                  name={name}
                  value={crop[k]}
                  min={0}
                  max={45}
                  unit="%"
                  set={(v) => set({ crop: crop.map((n, j) => (j === k ? v : n)) })}
                />
              ))}
            </details>
          </section>
          <section>
            <h4>Наложение</h4>
            <Slider
              name="Непрозрачность"
              value={i.opacity ?? 100}
              min={0}
              max={100}
              unit="%"
              set={(opacity) => set({ opacity })}
            />
            <Slider
              name="Затемнение"
              value={i.grade?.dim ?? 0}
              min={0}
              max={100}
              unit="%"
              set={(dim) => set({ grade: { ...i.grade, dim } })}
            />
            {i.kind === 'video' && (
              <button className="sub" onClick={() => action('overlay')}>
                Создать наложение из копии
              </button>
            )}
          </section>
          {timing}
        </>
      )}
      {active === 'Звук' && (
        <>
          <section>
            <h4>
              Громкость
              <button
                title="Включить или выключить звук"
                className={i.mute ? 'on' : ''}
                onClick={() => set({ mute: !i.mute })}
              >
                {i.mute ? <VolumeX /> : <Volume2 />}
              </button>
            </h4>
            <Slider
              name="Уровень"
              min={0}
              max={300}
              unit="%"
              value={Math.round(i.gain * 100)}
              set={(n) => set({ gain: n / 100, mute: false })}
            />
            {!audio && (
              <button className="sub" onClick={() => action('extract')}>
                <AudioLines />
                Извлечь звук
              </button>
            )}
            <button className="sub" onClick={() => action('separate')}>
              Отделить голос
            </button>
          </section>
          <section>
            <h4>Плавный переход</h4>
            <Slider
              name="Появление"
              min={0}
              max={Math.round(i.duration * 1000)}
              unit="мс"
              value={Math.round(i.fadeIn * 1000)}
              set={(v) => set({ fadeIn: v / 1000 })}
            />
            <Slider
              name="Затухание"
              min={0}
              max={Math.round(i.duration * 1000)}
              unit="мс"
              value={Math.round(i.fadeOut * 1000)}
              set={(v) => set({ fadeOut: v / 1000 })}
            />
            {audio && (
              <button className="sub" onClick={() => action('cross')}>
                Кроссфейд со следующим
              </button>
            )}
          </section>
          {audio && timing}
        </>
      )}
      {active === 'Скорость' && (
        <section>
          <h4>Скорость воспроизведения</h4>
          <Slider name="Скорость" min={0.25} max={4} step={0.05} unit="×" value={i.speed} set={speed} />
          <div className="pair">
            {[0.5, 0.8, 1, 1.5, 2].map((n) => (
              <button key={n} className={i.speed === n ? 'on' : ''} onClick={() => speed(n)}>
                {n}×
              </button>
            ))}
          </div>
          <p>Длительность · {+i.duration.toFixed(3)} с</p>
        </section>
      )}
      {active === 'Текст' && (
        <>
          <section>
            <textarea
              ref={textField}
              aria-label="Текст"
              maxLength={2000}
              value={i.text}
              onChange={(e) => set({ text: e.target.value })}
            />
            <div className="row">
              <select aria-label="Шрифт" value={i.font} onChange={(e) => set({ font: e.target.value })}>
                <option value="400">Inter Regular</option>
                <option value="700">Inter Bold</option>
                {Object.entries(fonts).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name === 'Good Vibes Pro Regular' ? 'Good Vibes Pro' : name}
                  </option>
                ))}
              </select>
              <button title="Загрузить шрифт TTF или OTF" onClick={() => action('font')}>
                <Upload size={17} />
              </button>
            </div>
            <div className="row alignment">
              <input
                type="color"
                aria-label="Цвет"
                value={i.color}
                onChange={(e) => set({ color: e.target.value })}
              />
              <span>{i.color}</span>
              {[AlignLeft, AlignCenter, AlignRight].map((Icon, j) => {
                const a = (['left', 'center', 'right'] as const)[j]
                return (
                  <button key={j} className={a === i.align ? 'on' : ''} onClick={() => set({ align: a })}>
                    <Icon size={16} />
                  </button>
                )
              })}
            </div>
            <Slider name="Размер" value={i.size} min={8} max={300} set={(size) => set({ size })} />
            <p className="mobile">Можно менять размер двумя пальцами прямо на кадре.</p>
            <Slider
              name="Строки"
              value={i.line}
              min={0.65}
              max={2.5}
              step={0.01}
              set={(line) => set({ line })}
            />
            <Slider
              name="Буквы"
              value={i.spacing}
              min={-10}
              max={30}
              step={0.1}
              set={(spacing) => set({ spacing })}
            />
            {pos}
            <div className="row">
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) set(p.styles[e.target.value])
                }}
              >
                <option value="">Мои стили</option>
                {Object.keys(p.styles).map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <button
                title="Сохранить стиль"
                onClick={() => {
                  const name = prompt('Название стиля')?.trim()
                  if (name) change({ ...p, styles: { ...p.styles, [name]: styleOf(i) } })
                }}
              >
                <Plus />
              </button>
            </div>
          </section>
          {caption && (
            <section>
              <h4>Все субтитры</h4>
              <div className="pair">
                <button onClick={() => batch('style')}>Стиль</button>
                <button onClick={() => batch('pos')}>Позиция</button>
                <button onClick={() => batch('shift')}>Сдвиг</button>
              </div>
            </section>
          )}
        </>
      )}
      {active === 'Время' && timing}
      {a && (
        <section className="source">
          <h4>Исходник</h4>
          <strong>{a.name}</strong>
          <p>
            {!audio && `${a.width} × ${a.height} · ${+a.fps.toFixed(2)} кадр/с`} {a.hdr && ' · HDR → SDR'}
          </p>
          <button className="sub" onClick={() => action('replace')}>
            <RefreshCw size={15} />
            Заменить фрагмент
          </button>
        </section>
      )}
    </div>
  )
}
