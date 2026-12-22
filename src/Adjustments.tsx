import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { Grade, Control, adjustments, unsigned, clamp } from './core'
import { Slider } from './Slider'

const groups: Record<string, Control[]> = {
  Свет: ['brightness', 'contrast', 'exposure', 'highlights', 'shadows', 'whites', 'blacks', 'dim'],
  Цвет: ['saturation', 'vibrance', 'temperature', 'tint', 'fade'],
  Детали: ['sharpness', 'clarity', 'vignette', 'grain'],
}
const bands = [
  ['red', 'Красный', '#f45950'],
  ['orange', 'Оранжевый', '#f89942'],
  ['yellow', 'Жёлтый', '#f4d24c'],
  ['green', 'Зелёный', '#56c969'],
  ['cyan', 'Бирюзовый', '#39d0cf'],
  ['blue', 'Синий', '#537dff'],
  ['purple', 'Фиолетовый', '#a069f0'],
  ['pink', 'Розовый', '#f461bd'],
]
const channels = [
  ['rgb', 'Общая', '#ffffff'],
  ['r', 'R', '#ff7878'],
  ['g', 'G', '#71df84'],
  ['b', 'B', '#769fff'],
]
const line = [0, 25, 50, 75, 100]
type Props = { grade: Grade; change: (g: Grade, key?: string) => void; apply: () => void }
export function Adjustments({ grade: g, change, apply }: Props) {
  const [group, show] = useState('Свет'),
    [band, pick] = useState(0),
    [channel, select] = useState(0),
    [point, choose] = useState(2)
  const [id, name] = bands[band]
  const [key, , color] = channels[channel]
  const hsl = g.hsl?.[id] || [0, 0, 0]
  const values = g.curves?.[key] || line
  const curve = (n: number, v: number) =>
    change(
      { ...g, curves: { ...g.curves, [key]: values.map((p, j) => (j === n ? v : p)) } },
      'curve' + key + n,
    )
  function drag(e: React.PointerEvent<SVGSVGElement>, start = false) {
    const svg = e.currentTarget,
      r = svg.getBoundingClientRect()
    if (start) svg.setPointerCapture(e.pointerId)
    if (!svg.hasPointerCapture(e.pointerId)) return
    const n = start ? clamp(Math.round((4 * (e.clientX - r.left)) / r.width), 0, 4) : point
    choose(n)
    curve(n, clamp(Math.round((100 * (r.bottom - e.clientY)) / r.height), 0, 100))
  }
  return (
    <>
      <section className="adjustments">
        <div className="groups">
          {[...Object.keys(groups), 'HSL', 'Кривые'].map((n) => (
            <button key={n} className={n === group ? 'on' : ''} onClick={() => show(n)}>
              {n}
            </button>
          ))}
        </div>
        {groups[group]?.map((k) => (
          <Slider
            key={k}
            name={adjustments[k]}
            value={g[k] ?? 0}
            min={unsigned.includes(k) ? 0 : -100}
            max={100}
            set={(v) => change({ ...g, [k]: v }, k)}
          />
        ))}
        {group === 'HSL' && (
          <>
            <div className="bands">
              {bands.map(([id, n, c], j) => (
                <button
                  key={id}
                  title={n}
                  aria-label={n}
                  aria-pressed={band === j}
                  style={{ background: c }}
                  onClick={() => pick(j)}
                />
              ))}
            </div>
            <h4>
              {name}
              <button
                title="Сбросить цвет"
                onClick={() => change({ ...g, hsl: { ...g.hsl, [id]: [0, 0, 0] } })}
              >
                <RotateCcw size={15} />
              </button>
            </h4>
            {['Тон', 'Насыщенность', 'Светлота'].map((n, j) => (
              <Slider
                key={n}
                name={n}
                min={-100}
                max={100}
                value={hsl[j]}
                set={(v) =>
                  change({ ...g, hsl: { ...g.hsl, [id]: hsl.map((p, k) => (j === k ? v : p)) } }, id + j)
                }
              />
            ))}
          </>
        )}
        {group === 'Кривые' && (
          <>
            <div className="pair">
              {channels.map(([id, n, c], j) => (
                <button
                  key={id}
                  className={channel === j ? 'on' : ''}
                  style={{ color: c }}
                  onClick={() => select(j)}
                >
                  {n}
                </button>
              ))}
              <button
                title="Сбросить кривую"
                onClick={() => change({ ...g, curves: { ...g.curves, [key]: line } })}
              >
                <RotateCcw size={15} />
              </button>
            </div>
            <svg
              className="curve"
              viewBox="0 0 200 130"
              preserveAspectRatio="none"
              onPointerDown={(e) => drag(e, true)}
              onPointerMove={(e) => drag(e)}
            >
              {line.map((v) => (
                <path
                  key={v}
                  stroke="#393940"
                  strokeWidth=".7"
                  d={'M ' + 2 * v + ' 0 v130 M 0 ' + 1.3 * v + ' h200'}
                />
              ))}
              <path stroke="#65656e" strokeDasharray="3 4" d="M0 130L200 0" />
              <polyline
                stroke={color}
                fill="none"
                strokeWidth="1.7"
                points={values.map((v, j) => j * 50 + ',' + (100 - v) * 1.3).join(' ')}
              />
              {values.map((v, j) => (
                <circle
                  key={j}
                  cx={j * 50}
                  cy={(100 - v) * 1.3}
                  r="4"
                  stroke={color}
                  strokeWidth="1.8"
                  fill={point === j ? color : '#212128'}
                />
              ))}
            </svg>
            <Slider
              name={'Вход ' + line[point] + '%'}
              value={values[point]}
              min={0}
              max={100}
              set={(v) => curve(point, v)}
            />
          </>
        )}
      </section>
      <section>
        <button className="sub" onClick={() => change({})}>
          <RotateCcw size={15} /> Сбросить настройки
        </button>
        <button className="sub" onClick={apply}>
          Применить ко всем клипам
        </button>
      </section>
    </>
  )
}
