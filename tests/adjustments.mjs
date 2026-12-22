import { webkit, devices } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:8743'
async function api(path, method = 'GET', body) {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw Error(r.status + ' ' + (await r.text()))
  return r.json()
}
mkdirSync('.test-media', { recursive: true })
const info = await api('/info')
const source = await api('/projects/' + info.demo + '?version=1')
const project = await api('/projects', 'POST', { name: 'Проверка цвета и ритма ' + Date.now() })
const path = '/projects/' + project.id
const video = { ...source.items[0], duration: 2.5 }
const music = { ...source.items[6], duration: 5, inPoint: 0.2 }
const b = await webkit.launch()
const p = await b.newPage({ ...devices['iPhone 15 Pro Max'], deviceScaleFactor: 1 })
p.setDefaultTimeout(5000)
const errors = []
p.on('pageerror', (err) => errors.push(err.message))
const tap = (name) => p.getByRole('button', { name, exact: true }).filter({ visible: true }).last().tap()
const wait = async (ms) => p.waitForTimeout(ms)
const next = async () => {
  await wait(850)
  return api(path)
}
const shot = (name) => p.screenshot({ path: '.test-media/' + name + '.png' })
const field = async (name, value) => {
  const box = p.getByRole('textbox', { name, exact: true })
  await box.fill(String(value))
  await box.press('Enter')
}
try {
  await api(path, 'PATCH', { version: 1, add: [video, music] })
  await p.goto(base + '/#p/' + project.id)
  await p.locator('.canvas video').first().waitFor()
  await p.waitForFunction(() => document.querySelector('.canvas video')?.readyState >= 2)
  await tap('Быстрая правка')
  await p.getByLabel('Команда').fill('Сделай чуть теплее')
  assert.match(await p.locator('.quick [aria-live]').innerText(), /Температура.*5/)
  await p.getByLabel('Команда').fill('замедли до 0,8')
  assert.match(await p.locator('.quick [aria-live]').innerText(), /0.8×/)
  await p.getByLabel('Команда').fill('яркость плюс десять')
  await shot('quick')
  await tap('Применить')
  await p.waitForFunction(() => document.querySelector('.graded')?.height > 200)
  await wait(350)
  assert.equal((await next()).items[0].grade.brightness, 10)
  await tap('Настройки')
  await field('Контраст', 20)
  await field('Затемнение', 18)
  await wait(220)
  await shot('light')
  await p.locator('.groups').getByText('Цвет').tap()
  await field('Температура', 24)
  await tap('HSL')
  await tap('Оранжевый')
  await field('Насыщенность', 20)
  await field('Тон', -27)
  await shot('hsl')
  await tap('Кривые')
  const curve = await p.locator('.curve').boundingBox()
  await p.touchscreen.tap(curve.x + curve.width / 2, curve.y + curve.height * 0.34)
  await wait(180)
  await shot('curves')
  await tap('Готово')
  const state = await next()
  const g = state.items[0].grade
  console.log('saved', g)
  assert.equal(g.dim, 18)
  assert.equal(g.temperature, 24)
  assert.deepEqual(g.hsl.orange, [-27, 20, 0])
  assert(Math.abs(g.curves.rgb[2] - 66) <= 1)
  await p.reload()
  await p.waitForFunction(() => document.querySelector('.graded')?.height > 300)
  await wait(450)
  await p.locator('.canvas').screenshot({ path: '.test-media/preview.png' })
  await tap('Воспроизвести')
  await wait(630)
  await tap('Пауза')
  assert(
    await p
      .locator('video')
      .first()
      .evaluate((v) => v.currentTime > 0.25),
  )
  await p
    .locator('.lane.audio .fragment')
    .first()
    .tap({ position: { x: 50, y: 18 } })
  await p.locator('footer').getByText('Биты').tap()
  await tap('Расставить автоматически')
  await shot('beats')
  await tap('Готово')
  const timed = await next()
  const beats = timed.items[1].beats
  assert(beats.length >= 5)
  assert.equal(await p.locator('.accent-tick').count(), beats.length)
  console.log('beats', beats)
  await tap('Быстрая правка')
  await p.getByLabel('Команда').fill('Громкость сорок процентов.')
  await tap('Применить')
  assert.equal((await next()).items[1].gain, 0.4)
  await p.locator('footer').getByText('Биты').tap()
  const manual = p.locator('.sheet').getByText(/бит у курсора/)
  await manual.tap()
  await tap('Готово')
  const manualCount = (await next()).items[1].beats.length
  assert.equal(Math.abs(manualCount - beats.length), 1)
  await p.reload()
  await p.locator('.lane.audio .fragment').first().waitFor()
  assert.equal(await p.locator('.accent-tick').count(), manualCount)
  // Drag the video edge onto a beat near 2 seconds and verify the persisted cut.
  const handle = await p.locator('.lane.video [data-edge=right]').boundingBox()
  const beat = beats.find((t) => t - music.inPoint > 1.8) - music.inPoint
  await p.mouse.move(handle.x + 4, handle.y + 12)
  await p.mouse.down()
  await p.mouse.move(handle.x + 4 + (beat - video.duration) * 62 + 2, handle.y + 12, { steps: 10 })
  assert.equal(await p.locator('.snap-line').getAttribute('data-kind'), 'peak')
  await p.mouse.up()
  assert(Math.abs((await next()).items[0].duration - beat) < 0.00001)
  await tap('Отменить')
  await p
    .locator('.lane.audio .fragment')
    .first()
    .tap({ position: { x: 50, y: 18 } })
  await tap('Воспроизвести')
  await wait(340)
  await p.locator('footer').getByText('Бит', { exact: true }).tap()
  await wait(240)
  assert(await p.getByTitle('Пауза').isVisible())
  await tap('Пауза')
  await p
    .locator('.lane.video .fragment')
    .first()
    .tap({ position: { x: 45, y: 18 } })
  await p.locator('footer').getByText('Наложение').tap()
  await p.getByText('Обрезать края').tap()
  await field('Сверху', 18)
  await field('Непрозрачность', 65)
  await tap('Готово')
  const layered = await next()
  const overlay = layered.items.find((i) => i.kind === 'overlay')
  assert(overlay.mute && overlay.opacity === 65 && overlay.crop[0] === 18)
  await shot('overlay')
  await tap('Отменить')
  await tap('Отменить')
  await tap('Отменить')
  let current = await next()
  assert.equal(current.items.length, 2)
  if (info.voice) {
    await p
      .locator('.lane.audio .fragment')
      .first()
      .tap({ position: { x: 60, y: 18 } })
    p.once('dialog', (d) => d.accept())
    await p.locator('footer').getByText('Отделить голос').tap()
    await p.locator('.audio .fragment').nth(2).waitFor({ timeout: 30000 })
    current = await next()
    assert.equal(current.items.length, 4)
    assert(current.items[1].mute && !current.items[2].mute && current.items[3].mute)
    for (const it of current.items.slice(2)) {
      assert.equal(it.start, music.start)
      assert.equal(it.duration, music.duration)
      assert.equal(it.gain, 0.4)
    }
    console.log(
      'voice and backing',
      current.items.slice(2).map((i) => i.duration),
    )
  }
  const edited = await api(path, 'PATCH', {
    version: current.version,
    change: { [video.id]: { grade: { hsl: { blue: [0, -10, 0] } } } },
    add: [
      { ...overlay, start: 1, duration: 1.5, grade: { grain: 35, sharpness: 40, clarity: 45, vignette: 50 } },
    ],
  })
  assert.deepEqual(edited.items[0].grade.hsl.orange, g.hsl.orange)
  assert.equal(edited.items[0].grade.contrast, 20)
  await assert.rejects(
    api(path, 'PATCH', { version: edited.version, change: { [video.id]: { grade: { dim: 101 } } } }),
    /422/,
  )
  let j = await api(path + '/jobs/export', 'POST', {
    version: edited.version,
    width: 1080,
    fps: 30,
    bitrate: 24,
  })
  for (let n = 0; n < 150 && !['done', 'error'].includes(j.status); n++) {
    await wait(400)
    j = await api('/jobs/' + j.id)
  }
  assert.equal(j.status, 'done', j.error)
  const out = '.test-media/adjusted.mp4'
  writeFileSync(out, Buffer.from(await (await fetch(base + j.result)).arrayBuffer()))
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out]))
  const v = probe.streams.find((s) => s.codec_name === 'h264')
  assert(v.width === 1080 && v.height === 1920 && +v.duration === 5)
  assert(probe.streams.some((s) => s.codec_name === 'aac'))
  for (const t of ['0', '1.4'])
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-ss',
      t,
      '-i',
      out,
      '-vf',
      'scale=216:384',
      '-frames:v',
      '1',
      '.test-media/frame' + t + '.png',
    ])
  assert.deepEqual(errors, [])
  console.log('PASS mobile colour, HSL, curves, quick commands, crop, beats, layers and MP4')
} finally {
  await shot('controls-end')
  await b.close()
  const state = await api(path)
  await api(path + '?version=' + state.version, 'DELETE')
}
