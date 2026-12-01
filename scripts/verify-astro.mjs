/**
 * 天文算法校验（开发期）：用 astronomy-engine（权威 JS 天文库）交叉验证
 * 本项目的 GMST/LST、赤道->地平换算、行星/月球位置，以及星座线跨缝采样。
 * 运行：node scripts/verify-astro.mjs
 */
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import * as AE from 'astronomy-engine'
import {
  msToJD,
  gmstDeg,
  lstDeg,
  raDecToAltAz,
  greatCircleSamples,
  norm360,
} from '../src/astro/sky.js'
import { computeSolarBodies } from '../src/astro/planetMath.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const planetData = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'planets.json'), 'utf8'),
)

let failures = 0
const check = (name, got, want, tol) => {
  const err = Math.abs(((got - want + 540) % 360) - 180) // 角度环形差
  const ok = err <= tol
  if (!ok) failures++
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}: ours=${got.toFixed(4)} ref=${want.toFixed(4)} err=${err.toFixed(4)}° tol=${tol}°`,
  )
  return ok
}
const checkNum = (name, got, want, tol) => {
  const err = Math.abs(got - want)
  const ok = err <= tol
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ours=${got.toFixed(4)} ref=${want.toFixed(4)} err=${err.toFixed(4)} tol=${tol}`)
}

console.log('\n== 1. GMST 格林尼治平恒星时 ==')
const gmstCases = [
  ['2000-01-01T12:00:00Z', 280.4606], // J2000 历元正午
  ['2026-12-02T12:00:00Z', null],
  ['2026-06-21T00:00:00Z', null],
  ['2030-03-20T06:00:00Z', null],
]
for (const [iso, known] of gmstCases) {
  const ms = Date.parse(iso)
  const mine = gmstDeg(msToJD(ms))
  const ref = AE.SiderealTime(new Date(ms)) * 15
  if (known !== null) checkNum(`GMST @${iso} (J2000 理论值)`, mine, known, 0.002)
  check(`GMST @${iso} vs astronomy-engine`, mine, ref, 0.03)
}

console.log('\n== 2. 赤道 -> 高度/方位（北京 lat39.9042 lon116.4074）==')
const obs = new AE.Observer(39.9042, 116.4074, 50)
const lat = 39.9042
const lon = 116.4074
const starCases = [
  // [名称, RA度, Dec度] —— J2000 近似坐标
  ['天狼星 Sirius', 101.2872, -16.7161],
  ['织女星 Vega', norm360(-80.7653), 38.7837],
  ['北极星 Polaris', 37.9545, 89.2641],
  ['参宿四 Betelgeuse', 113.6494, 31.8883],
  ['老人星 Canopus', 95.9879, -52.6957],
]
const horizDates = ['2026-12-02T12:00:00Z', '2026-12-02T20:00:00Z', '2027-06-15T18:30:00Z']
for (const iso of horizDates) {
  const ms = Date.parse(iso)
  const lst = lstDeg(msToJD(ms), lon)
  for (const [name, ra, dec] of starCases) {
    const mine = raDecToAltAz(ra, dec, lst, lat)
    const ref = AE.Horizon(new Date(ms), obs, ra / 15, dec, false)
    check(`alt ${name} @${iso.slice(0, 16)}`, mine.alt, ref.altitude, 0.12)
    check(`az  ${name} @${iso.slice(0, 16)}`, mine.az, ref.azimuth, 0.12)
  }
}
// 北极星高度应约等于纬度 + 0.74°
{
  const ms = Date.parse('2026-12-02T12:00:00Z')
  const lst = lstDeg(msToJD(ms), lon)
  const p = raDecToAltAz(37.9545, 89.2641, lst, lat)
  console.log(`  Polaris alt=${p.alt.toFixed(2)}° az=${p.az.toFixed(2)}°（纬度 39.90，期望 alt≈40.6 且 az≈0/360 附近）`)
}

console.log('\n== 3. 星座线跨 RA=0 缝的大圆采样 ==')
{
  // 仙女座连线一段：RA 9.22° -> RA -5.47°(=354.53°)，短弧应跨过 0h 春分点
  const samples = greatCircleSamples(9.2202, 33.7193, norm360(-5.4658), 43.2681, 1.0)
  const mid = samples[Math.floor(samples.length / 2)]
  const okMid = mid.ra < 6 && mid.ra > -1 && mid.dec > 36 && mid.dec < 40
  console.log(`  采样 ${samples.length} 点，中点 RA=${mid.ra.toFixed(2)}° Dec=${mid.dec.toFixed(2)}°（期望 RA≈1.9°）`)
  if (!okMid) {
    failures++
    console.log('FAIL  跨缝采样走到了 RA≈180° 的错误长弧！')
  } else console.log('PASS  跨缝采样走短弧，未横穿星图')
  // 所有采样点应在两端点大圆弧附近（角距单调）
  const wrap = greatCircleSamples(200, -10, 160, 20, 2)
  console.log(`  普通段采样 ${wrap.length} 点，首=${wrap[0].ra.toFixed(1)},${wrap[0].dec.toFixed(1)} 尾=${wrap.at(-1).ra.toFixed(1)},${wrap.at(-1).dec.toFixed(1)}`)
}

console.log('\n== 4. 行星 / 月球位置 vs astronomy-engine ==')
const bodyMap = {
  sun: AE.Body.Sun,
  moon: null,
  mer: AE.Body.Mercury,
  ven: AE.Body.Venus,
  mar: AE.Body.Mars,
  jup: AE.Body.Jupiter,
  sat: AE.Body.Saturn,
  ura: AE.Body.Uranus,
  nep: AE.Body.Neptune,
}
const planetDates = ['2026-12-02T12:00:00Z', '2024-03-20T00:00:00Z', '2030-07-15T06:00:00Z', '2025-01-01T00:00:00Z']
for (const iso of planetDates) {
  const ms = Date.parse(iso)
  const mine = Object.fromEntries(computeSolarBodies(ms, planetData).map((b) => [b.key, b]))
  for (const [key, aeBody] of Object.entries(bodyMap)) {
    let refRa, refDec
    if (key === 'moon') {
      const v = AE.GeoMoon(new Date(ms))
      const eq = AE.EquatorFromVector(v)
      refRa = eq.ra * 15
      refDec = eq.dec
    } else {
      const v = AE.GeoVector(aeBody, new Date(ms), false)
      const eq = AE.EquatorFromVector(v)
      refRa = eq.ra * 15
      refDec = eq.dec
    }
    const tol = key === 'moon' ? 0.6 : 0.8 // 简化根数/简式月球的示意精度容差
    check(`RA  ${key} @${iso.slice(0, 10)}`, mine[key].ra, norm360(refRa), tol)
    check(`Dec ${key} @${iso.slice(0, 10)}`, mine[key].dec, refDec, tol)
  }
}

console.log('\n== 5. 数据完整性 ==')
{
  const stars = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'stars.json'), 'utf8'))
  const cons = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'constellations.json'), 'utf8'))
  let bad = 0
  for (const s of stars.stars) {
    if (!(s.ra >= 0 && s.ra < 360 && s.dec >= -90 && s.dec <= 90 && Number.isFinite(s.mag))) bad++
  }
  for (const c of [...cons.western, ...cons.cn]) {
    for (const poly of c.lines) {
      for (const [ra, dec] of poly) {
        if (!(ra >= -1 && ra <= 361 && dec >= -90 && dec <= 90)) bad++
      }
    }
  }
  console.log(`  stars=${stars.stars.length}，western=${cons.western.length}，cn=${cons.cn.length}，异常坐标=${bad}`)
  if (bad > 0) failures++
  else console.log('PASS  全部坐标合法')
}

console.log(`\n${failures === 0 ? '🎉 全部校验通过' : `⚠️  ${failures} 项校验失败`}`)
process.exit(failures === 0 ? 0 : 1)
