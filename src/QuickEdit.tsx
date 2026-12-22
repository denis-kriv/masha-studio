import { useState } from 'react'
import { adjustments, Asset, clock, Control, Item, labels, maxLength, round, trim, unsigned } from './core'

type Proposal = { field: string; from: string; to: string; item: Item }
const aliases: Record<string, Control> = {
  ярче: 'brightness',
  светлее: 'brightness',
  темнее: 'brightness',
  теплее: 'temperature',
  холоднее: 'temperature',
  затемни: 'dim',
  контрастность: 'contrast',
  свет: 'highlights',
  зерно: 'grain',
  тон: 'tint',
}
const normalize = (s: string) => s.toLowerCase().replaceAll('ё', 'е')
for (const k of Object.keys(adjustments) as Control[]) aliases[normalize(adjustments[k])] = k
const words: Record<string, string> = {
  ноль: '0',
  один: '1',
  одну: '1',
  два: '2',
  две: '2',
  три: '3',
  четыре: '4',
  пять: '5',
  шесть: '6',
  семь: '7',
  восемь: '8',
  девять: '9',
  десять: '10',
  пятнадцать: '15',
  двадцать: '20',
  тридцать: '30',
  сорок: '40',
  пятьдесят: '50',
  шестьдесят: '60',
  семьдесят: '70',
  восемьдесят: '80',
  девяносто: '90',
  сто: '100',
}
export function propose(raw: string, i: Item, a?: Asset): Proposal | undefined {
  function proposal(field: string, from: string | number, to: string | number, patch: Partial<Item>) {
    return { field, from: String(from), to: String(to), item: { ...i, ...patch } }
  }
  const input = raw.trim()
  const title = input.match(/^(?:текст|напиши|замени текст на)\s*[:—]?\s+(.+)$/is)
  if (!i.asset && title && title[1].length <= 2000)
    return proposal('Текст', i.text, title[1], { text: title[1] })
  const cmd = normalize(input)
    .replace(/[.!?]$/, '')
    .replace(/[,]/g, '.')
    .replace(/[−–—]/g, '-')
    .replace(/^(?:сделай|поставь|установи)\s+/, '')
    .replace(/^музыку /, 'музыка ')
    .replace(/^музыка (тише|громче)/, '$1')
    .replace(/^чуть (ярче|теплее|холоднее|светлее|темнее|тише|громче)$/, '$1 5')
    .replace(/плюс\s*/g, '+')
    .replace(/минус\s*/g, '-')
    .replace(/([+-])\s+/g, '$1')
    .replace(/[а-я]+/g, (w) => words[w] || w)
  if (a?.audio && /^(?:выключи звук|включи звук|без звука)$/.test(cmd)) {
    const mute = cmd !== 'включи звук'
    return proposal('Звук', i.mute ? 'Выключен' : 'Включён', mute ? 'Выключен' : 'Включён', { mute })
  }
  const match = cmd.match(
    /^([а-я ]+?)\s*(?:(?:на|до|равно)\s*)?([+-]?\d+(?:\.\d+)?)\s*(?:%|процент(?:ов|а)?|с|секунд[ыау]?|[xх×]|раза?)?$/,
  )
  if (!match) return
  const label = match[1].trim(),
    value = +match[2]
  const less = ['темнее', 'холоднее', 'тише'].includes(label) || cmd.startsWith('сократи на ')
  const relative = /^[+-]/.test(match[2]) || less || ['ярче', 'светлее', 'теплее', 'громче'].includes(label)
  const next = (current: number) => round(relative ? current + (less ? -Math.abs(value) : value) : value)
  if (
    ['громкость', 'музыка', 'громкость музыки', 'тише', 'громче'].includes(label) &&
    a?.audio &&
    (!label.includes('музык') || i.kind === 'audio')
  ) {
    const v = next(i.gain * 100)
    if (v >= 0 && v <= 300)
      return proposal('Громкость', i.mute ? 'Выключено' : round(i.gain * 100) + '%', v + '%', {
        gain: v / 100,
        mute: false,
      })
  }
  if (['скорость', 'замедли', 'ускорь'].includes(label) && a && a.type !== 'image') {
    const v = next(i.speed)
    if (v >= 0.25 && v <= 4 && (i.duration * i.speed) / v <= 7200)
      return proposal('Скорость', i.speed + '×', v + '×', {
        speed: v,
        duration: round((i.duration * i.speed) / v),
      })
  }
  if (['длительность', 'длина', 'сократи'].includes(label)) {
    const v = next(i.duration)
    if (v >= 0.016 && v <= maxLength(a, i))
      return proposal('Длительность', i.duration + ' с', v + ' с', trim(i, a, 'right', i.start + v))
  }
  if (!i.asset && ['размер', 'размер текста', 'шрифт'].includes(label)) {
    const size = next(i.size)
    if (size >= 8 && size <= 300) return proposal('Размер', i.size, size, { size })
  }
  if (!a || i.kind === 'audio') return
  const key = aliases[label]
  if (key) {
    const from = i.grade?.[key] || 0,
      v = next(from)
    if (v >= (unsigned.includes(key) ? 0 : -100) && v <= 100)
      return proposal(adjustments[key], from, v, { grade: { ...i.grade, [key]: v } })
  }
  if (label === 'масштаб') {
    const v = next(i.scale * 100)
    if (v >= 5 && v <= 600)
      return proposal('Масштаб', round(i.scale * 100) + '%', v + '%', { scale: v / 100 })
  }
  if (label === 'непрозрачность') {
    const v = next(i.opacity ?? 100)
    if (v >= 0 && v <= 100)
      return proposal('Непрозрачность', (i.opacity ?? 100) + '%', v + '%', { opacity: v })
  }
}

export function QuickEdit({ i, a, apply }: { i: Item; a?: Asset; apply: (i: Item) => void }) {
  const [raw, set] = useState('')
  const result = propose(raw, i, a)
  const examples = !i.asset
    ? ['размер +5', 'длительность 2 секунды', 'текст доброе утро']
    : i.kind === 'audio'
      ? ['громкость 40%', 'скорость 0,8', 'выключи звук']
      : ['яркость плюс 10', 'затемни на 20%', 'теплее на 5', ...(a?.type === 'image' ? [] : ['скорость 0,8'])]
  return (
    <form
      className="quick"
      onSubmit={(e) => {
        e.preventDefault()
        if (result) apply(result.item)
      }}
    >
      <p>
        {labels[i.kind]} · {clock(i.start)} · {a?.name || i.text}
      </p>
      <input
        autoFocus
        aria-label="Команда"
        placeholder={examples[0]}
        value={raw}
        onChange={(e) => set(e.target.value)}
      />
      <div>
        {examples.map((n) => (
          <button type="button" className="sample" key={n} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </div>
      <p aria-live="polite">
        {result ? (
          <>
            <b>{result.field}</b> · {result.from} → {result.to}
          </>
        ) : raw ? (
          'Не удалось разобрать команду. Проверьте значение или выберите пример.'
        ) : (
          'Введите или продиктуйте одну команду с клавиатуры. Студия разбирает её локально. Плюс и минус меняют текущее значение.'
        )}
      </p>
      <button className="primary" type="submit" disabled={!result}>
        Применить
      </button>
    </form>
  )
}
