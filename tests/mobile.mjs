import { webkit, devices, chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:8743'
const request = async (path, method = 'GET', data) => {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  assert(r.ok)
  return r.json()
}
const { demo } = await request('/info')
const original = await request('/projects/' + demo + '?version=1')
const copy = await request('/projects', 'POST', { name: 'Мобильная проверка' })
const path = '/projects/' + copy.id
const b = await webkit.launch()
const p = await b.newPage({ ...devices['iPhone 15 Pro Max'], deviceScaleFactor: 1 })
p.on('pageerror', console.error)
p.setDefaultTimeout(4500)
const tap = async (name) => p.getByRole('button', { name, exact: true }).first().tap()
const wait = async (n) => p.waitForTimeout(n)
const drag = async (x, y, dx, dy, hold = 0) => {
  await p.mouse.move(x, y)
  await p.mouse.down()
  await wait(hold)
  await p.mouse.move(x + dx, y + dy, { steps: 9 })
  await p.mouse.up()
  await wait(800)
}
try {
  await request(path, 'PATCH', { version: copy.version, add: original.items })
  await p.goto(base + '/#p/' + copy.id)
  await p.locator('.canvas video').first().waitFor()
  const box = await p.locator('.canvas').boundingBox()
  assert(box.x > 0 && box.x + box.width < 431)
  await p.getByTitle('Воспроизвести').tap()
  await wait(950)
  await p.getByTitle('Пауза').tap()
  assert(
    (await p
      .locator('video')
      .first()
      .evaluate((v) => v.currentTime)) > 0.35,
  )
  await tap('Свойства')
  await tap('Скорость')
  await tap('0.8×')
  await p.getByTitle('Готово').tap()
  await wait(860)
  const now = await request(path)
  assert.equal(now.items[0].speed, 0.8)
  console.log('playback and speed')
  await p.getByTitle('Отменить').first().tap()
  await wait(820)
  const c = await p.locator('.lane.video .fragment').first().boundingBox()
  await drag(c.x + c.width - 1, c.y + 19, -30, 0)
  const trimmed = await request(path)
  console.log('trim', trimmed.items[0].duration)
  assert(trimmed.items[0].duration < 1.9)
  await p.getByTitle('Отменить').first().tap()
  await wait(750)
  const t = await p.locator('.words').boundingBox()
  await drag(t.x + 12, t.y + 8, 12, 53)
  const moved = await request(path)
  console.log('text position', moved.items.at(-1).y)
  assert(moved.items.at(-1).y > 0.31)
  const v = await p.locator('.lane.video .fragment').first().boundingBox()
  await drag(v.x + 38, v.y + 19, 124, 0, 320)
  const reordered = await request(path)
  assert.equal(reordered.items[0].asset, original.items[1].asset)
  console.log('reorder')
  await drag(305, v.y + 22, -124, 0)
  console.log('scrub', await p.locator('.time').innerText())
  await p.screenshot({ path: 'data/mobile-edited.png' })
  await tap('Ещё')
  await tap('Субтитры')
  await p.getByText('Импорт SRT').waitFor()
  console.log('PASS')
} finally {
  await p.screenshot({ path: 'data/mobile-sheet.png' })
  await b.close()
  const state = await request(path)
  await request(path + '?version=' + state.version, 'DELETE')
}
