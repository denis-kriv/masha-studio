import { useEffect, useState } from 'react'
import { clamp, round } from './core'
type NumProps = {
  name: string
  value: number
  min: number
  max: number
  step?: number
  set: (v: number) => void
  unit?: string
}
export function Num({ name, value, min, max, step = 0.01, set, unit }: NumProps) {
  const v = String(+value.toFixed(3))
  const [raw, write] = useState(v)
  useEffect(() => write(v), [v])
  return (
    <label className="num">
      <input
        type="text"
        inputMode="decimal"
        aria-label={name}
        value={raw}
        onFocus={(e) => e.target.select()}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            set(round(clamp(value + (e.key === 'ArrowUp' ? step : -step), min, max)))
          }
        }}
        onBlur={() => {
          const n = Number(raw.replace(',', '.'))
          write(v)
          if (raw.trim() && isFinite(n) && n !== +v) set(clamp(n, min, max))
        }}
      />
      {unit}
    </label>
  )
}
export function Slider(props: NumProps) {
  const { name, min, max, value, set, step = 1 } = props
  return (
    <div className="field">
      <span>{name}</span>
      <input
        aria-label={name + ' · шкала'}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{
          background: `linear-gradient(to right,var(--accent) ${((value - min) / (max - min)) * 100}%,#414147 0)`,
        }}
        onChange={(e) => set(+e.target.value)}
      />
      <Num {...props} step={step} />
    </div>
  )
}
