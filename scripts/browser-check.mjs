/**
 * 浏览器端自检（开发期 QA）：用本机 Chrome + puppeteer-core 打开预览服务器，
 * 检查控制台错误、canvas 实际绘制、点击选中、悬停提示、时间轴联动、
 * 图层开关、弹窗、移动端布局与横向溢出。
 * 用法：先 `npm run preview`（默认 4173），再 `node scripts/browser-check.mjs`
 */
import puppeteer from 'puppeteer-core'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const URL = process.env.URL || 'http://127.0.0.1:4173/'
const shots = []
const log = (...a) => console.log('[browser-check]', ...a)
const parseLst = (s) => {
  const [h, m, sec] = s.split(':').map(Number)
  return h + m / 60 + sec / 3600
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1680, height: 1000, deviceScaleFactor: 1 })

const errors = []
const consoleErrors = []
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text())
})
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 })
await new Promise((r) => setTimeout(r, 1200))

// 1) canvas 实际绘制采样
const drawStats = await page.evaluate(() => {
  const cv = document.querySelector('.sky-canvas')
  const c = cv.getContext('2d')
  const { width, height } = cv
  const data = c.getImageData(0, 0, width, height).data
  let nonZero = 0
  let bright = 0
  const step = 4 * 97
  for (let i = 0; i < data.length; i += step) {
    if (data[i] + data[i + 1] + data[i + 2] > 30) nonZero++
    if (data[i] + data[i + 1] + data[i + 2] > 360) bright++
  }
  return { width, height, nonZero, bright, sampled: data.length / step }
})
log('canvas 采样:', JSON.stringify(drawStats))
const lst0 = await page.$eval('.chip-lst b', (el) => el.textContent)
log('初始 LST:', lst0)
await page.screenshot({ path: '/tmp/qa-1-default.png' })
shots.push('/tmp/qa-1-default.png')

// 2) 默认视图下点击木星附近（首屏木星在狮子座，约视口坐标 1272,588）
let cardText = null
for (const [x, y] of [[1272, 588], [1288, 592], [1255, 585], [1265, 600]]) {
  await page.mouse.click(x, y)
  await new Promise((r) => setTimeout(r, 200))
  const card = await page.$('.sel-card')
  if (card) {
    cardText = (await card.evaluate((el) => el.innerText)).replace(/\n/g, ' | ').slice(0, 180)
    log('点击命中选中卡 @', x, y, '->', cardText)
    await page.screenshot({ path: '/tmp/qa-4-selected.png' })
    shots.push('/tmp/qa-4-selected.png')
    break
  }
}
if (!cardText) log('WARN: 木星候选点未命中选中卡')

// 3) 悬停 tooltip
await page.mouse.move(1272, 588)
await new Promise((r) => setTimeout(r, 300))
const tip = await page.$('.sky-tip')
log('悬停 tooltip 存在:', !!tip)
if (tip) log('tooltip:', (await tip.evaluate((el) => el.innerText)).replace(/\n/g, ' | ').slice(0, 180))

// 关闭选中卡
const closeBtn = await page.$('.sel-close')
if (closeBtn) await closeBtn.click()
await new Promise((r) => setTimeout(r, 200))

// 4) 时间轴拖到 20:00
await page.evaluate(() => {
  const sl = document.querySelector('.time-slider')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(sl, String(20 * 3600))
  sl.dispatchEvent(new Event('input', { bubbles: true }))
})
await new Promise((r) => setTimeout(r, 600))
const lst20 = await page.$eval('.chip-lst b', (el) => el.textContent)
const timeVal = await page.$eval('.timeline-time', (el) => el.textContent)
log('拖到 20:00 -> 时间轴:', timeVal, ' LST:', lst20)
await page.screenshot({ path: '/tmp/qa-2-time20.png' })
shots.push('/tmp/qa-2-time20.png')

// 5) 图层开关（点击 label 本体，避免零尺寸 input 不可点击）
const switchLabels = await page.$$('.switch')
await switchLabels[1].click() // 中国星官
await new Promise((r) => setTimeout(r, 500))
const cnChecked = await page.$eval('.switch input:nth-of-type(1)', () => null).catch(() => null)
const cnState = await page.evaluate(() => document.querySelectorAll('.switch input')[1].checked)
log('中国星官开关 checked =', cnState)
await page.screenshot({ path: '/tmp/qa-3-cn.png' })
shots.push('/tmp/qa-3-cn.png')

await switchLabels[5].click() // 银河
await switchLabels[6].click() // 网格
await new Promise((r) => setTimeout(r, 400))
const states = await page.evaluate(() => [...document.querySelectorAll('.switch input')].map((i) => i.checked))
log('开关状态:', JSON.stringify(states))

// 6) 播放 1.2 秒，确认时间在推进
await page.click('.play-btn')
const tBefore = await page.$eval('.timeline-time', (el) => el.textContent)
await new Promise((r) => setTimeout(r, 1300))
const tAfter = await page.$eval('.timeline-time', (el) => el.textContent)
log('播放中时间:', tBefore, '->', tAfter)
await page.click('.play-btn') // 暂停

// 7) 原理弹窗（顶栏第一个 .btn.ghost）
await page.click('.top-stats .btn.ghost')
await new Promise((r) => setTimeout(r, 400))
const modal = await page.$('.modal')
log('原理弹窗存在:', !!modal)
if (modal) await page.screenshot({ path: '/tmp/qa-5-modal.png' })
await page.keyboard.press('Escape').catch(() => {})
await page.evaluate(() => document.querySelector('.modal-close')?.click())
await new Promise((r) => setTimeout(r, 200))

// 8) 移动端（重新以移动视口加载，验证默认状态的手机布局）
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30000 })
await new Promise((r) => setTimeout(r, 1200))
const mobile = await page.evaluate(() => {
  const r = document.querySelector('.sky-stage').getBoundingClientRect()
  return {
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    hasHScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
    stageW: Math.round(r.width),
    stageH: Math.round(r.height),
  }
})
log('移动端:', JSON.stringify(mobile))
await page.screenshot({ path: '/tmp/qa-6-mobile.png' })
shots.push('/tmp/qa-6-mobile.png')

log('页面异常:', errors.length ? errors : '无')
log('console error:', consoleErrors.length ? consoleErrors.slice(0, 8) : '无')

await browser.close()

const timeMoved = Math.abs(parseLst(lst20) - parseLst(lst0)) > 0.4 || parseLst(lst20) < 2
const playAdvanced = tBefore !== tAfter
const ok =
  drawStats.bright > 20 &&
  timeMoved &&
  cnState === true &&
  playAdvanced &&
  !!modal &&
  !mobile.hasHScroll &&
  errors.length === 0 &&
  consoleErrors.length === 0
console.log('\nQA 结果:', ok ? 'PASS ✅' : '存在问题 ❌')
console.log('截图:', shots.join('  '))
process.exit(ok ? 0 : 1)
