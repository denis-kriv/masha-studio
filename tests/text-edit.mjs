import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'

const base = 'http://127.0.0.1:8743'
async function api(path, method = 'GET', data) {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!r.ok) throw Error(await r.text())
  return r.json()
}
const demo = await api('/projects/' + (await api('/info')).demo + '?version=1')
const title = { ...demo.items.at(-1), text: 'тестовый заголовок' }
const subtitle = { ...title, id: 'sub', kind: 'caption', y: 0.73, text: 'как дела?' }
for (const mobile of [true, false]) {
  const browser = mobile ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
  const p = await browser.newPage(mobile ? { ...devices['iPhone 15 Pro Max'], deviceScaleFactor: 1 } : {})
  p.setDefaultTimeout(3500)
  const project = await api('/projects', 'POST', { name: 'Проверка правки текста ' + Date.now() })
  const path = '/projects/' + project.id
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  try {
    const original = await api(path, 'PATCH', { version: 1, add: [demo.items[0], title, subtitle] })
    await p.goto(base + '/#p/' + project.id)
    const words = p.locator('.canvas .words')
    await words.first().waitFor()
    await p.evaluate(() => document.fonts.ready)
    const field = p.getByRole('textbox', { name: 'Текст', exact: true })
    const double = async (el) => {
      if (!mobile) return el.dblclick()
      const box = await el.boundingBox()
      for (let j = 0; j < 2; j++)
        await p.touchscreen.tap(box.x + box.width / 2 + j * 3, box.y + box.height / 2)
    }
    if (mobile) {
      await words.first().tap()
      assert.equal(await field.count(), 0)
      await words.last().tap()
      assert.equal(await field.count(), 0)
    } else {
      await words.first().click()
      await p.getByRole('button', { name: 'Время', exact: true }).click()
    }
    await double(words.first())
    await field.waitFor()
    await p.waitForTimeout(120)
    assert.deepEqual(
      await field.evaluate((e) => [e === document.activeElement, e.selectionStart, e.selectionEnd]),
      [true, 0, title.text.length],
    )
    await p.keyboard.insertText('новый заголовок')
    assert.equal(await words.first().innerText(), 'новый заголовок')
    if (mobile) await p.getByTitle('Готово').tap()
    else await p.getByTitle('Во весь экран').click()
    await double(words.last())
    await field.waitFor()
    assert.equal(await field.inputValue(), subtitle.text)
    assert(await field.evaluate((e) => e === document.activeElement))
    await p.keyboard.insertText('всё хорошо!')
    if (mobile) await p.getByTitle('Готово').tap()
    await p.waitForTimeout(820)
    const saved = await api(path)
    assert.deepEqual(saved.items, [
      original.items[0],
      { ...original.items[1], text: 'новый заголовок' },
      { ...original.items[2], text: 'всё хорошо!' },
    ])
    await p.reload()
    await words.last().waitFor()
    assert.deepEqual(await words.allInnerTexts(), ['новый заголовок', 'всё хорошо!'])
    assert.deepEqual(errors, [])
    console.log(
      mobile ? 'WebKit iPhone' : 'Chrome desktop',
      'PASS double tap, title, caption, focus, selection, autosave and reload',
    )
  } finally {
    await browser.close()
    const last = await api(path)
    await api(path + '?version=' + last.version, 'DELETE')
  }
}
