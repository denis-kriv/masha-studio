import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:8743'
const request = async (path, method = 'GET', data) => {
  const r = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  assert(r.ok)
  return r.json()
}
const project = await request('/projects', 'POST', { name: 'Проверка записи' })
const path = '/projects/' + project.id
const b = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const p = await b.newPage({ permissions: ['microphone'] })
try {
  p.setDefaultTimeout(7500)
  await p.goto(base + '/#p/' + project.id)
  await p.locator('nav').getByText('Звук').click()
  await p.getByText('Записать озвучку').click()
  await p.getByText('Завершить запись').waitFor()
  await p.waitForTimeout(1450)
  await p.getByText('Завершить запись').click()
  await p.locator('.audio .fragment').waitFor()
  await p.waitForTimeout(950)
  const { items } = await request(path)
  assert(items[0].kind === 'audio' && items[0].duration > .7)
  const a = await request('/assets/' + items[0].asset)
  console.log('Recorded with simulated microphone', a.name, a.duration)
  await p.getByTitle('Дублировать').click()
  p.once('dialog', d=>d.accept('40'))
  await p.locator('.audio .fragment').first().click()
  await p.getByText('Кроссфейд со следующим').click()
  await p.waitForTimeout(950)
  const [first,second] = (await request(path)).items
  assert.equal(first.fadeOut,.04)
  assert.equal(second.fadeIn,.04)
  assert(Math.abs(first.duration-second.start-.04)<.001)
  console.log('PASS 40 ms overlap')
} finally {
  await b.close()
  const current = await request(path)
  await request(path + '?version=' + current.version, 'DELETE')
}
