import { chromium, webkit, devices } from 'playwright'
for (const mobile of [false, true]) {
  const b = mobile ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
  const p = await b.newPage(
    mobile
      ? { ...devices['iPhone 15 Pro Max'], deviceScaleFactor: 1 }
      : { viewport: { width: 1440, height: 900 } },
  )
  p.on('pageerror', console.error)
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 200))
  })
  await p.goto('http://127.0.0.1:8743')
  await p.waitForTimeout(1000)
  await p.screenshot({ path: 'data/' + (mobile ? 'mobile' : 'desktop') + '.png' })
  await p.getByTitle('Воспроизвести').click({ timeout: 3000 })
  await p.waitForTimeout(2570)
  console.log(
    await p.locator('.time').innerText(),
    await p
      .locator('video')
      .evaluateAll((vs) => vs.map((v) => [v.paused, v.currentTime, v.readyState, v.error?.message])),
  )
  await p.screenshot({ path: 'data/' + (mobile ? 'mplay' : 'dplay') + '.png' })
  await b.close()
}
