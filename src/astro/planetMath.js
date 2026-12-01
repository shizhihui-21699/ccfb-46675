/**
 * 行星位置数学（纯函数，数据由调用方注入）：
 * 简化开普勒轨道根数推算 + 月球低精度主项公式。
 * 详见 planets.js 的说明。本模块不直接 import JSON，便于 Node 校验脚本复用。
 */
import { DEG, RAD, norm360, msToJD } from './sky.js'

const EPS_J2000 = 23.439292 // 黄赤交角（度）

/** 由轨道根数计算日心黄道直角坐标（AU） */
export function heliocentricEcliptic(el, T) {
  const a = el.a + el.da * T
  const e = Math.min(0.95, Math.max(0, el.e + el.de * T))
  const inc = (el.i + el.di * T) * DEG
  const L = norm360(el.L + el.dL * T) * DEG // 平黄经
  const W = norm360(el.W + el.dW * T) * DEG // 近日点经度 ϖ
  const N = norm360(el.N + el.dN * T) * DEG // 升交点经度 Ω

  // 平近点角 M = L - ϖ，归一到 [0, 2π)
  let M = ((L - W) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)

  // 解 Kepler 方程 E - e·sinE = M（牛顿迭代）
  let E = M + e * Math.sin(M)
  for (let k = 0; k < 12; k++) {
    const f = E - e * Math.sin(E) - M
    const fp = 1 - e * Math.cos(E)
    const dE = f / fp
    E -= dE
    if (Math.abs(dE) < 1e-12) break
  }

  const cosE = Math.cos(E)
  const sinE = Math.sin(E)
  const r = a * (1 - e * cosE)
  const nu = Math.atan2(Math.sqrt(1 - e * e) * sinE, cosE - e) // 真近点角
  const omega = W - N // 近地点幅角 ω
  const u = nu + omega // 相对于升交点的纬度角

  const cu = Math.cos(u), su = Math.sin(u)
  const cN = Math.cos(N), sN = Math.sin(N)
  const ci = Math.cos(inc), si = Math.sin(inc)

  // r_ecl = Rz(N) · Rx(i) · Rz(u) · (r,0,0)
  return {
    x: r * (cN * cu - sN * su * ci),
    y: r * (sN * cu + cN * su * ci),
    z: r * (su * si),
  }
}

/** 黄道直角坐标 -> 赤道直角坐标（绕 x 轴旋转黄赤交角，含世纪变化） */
export function eclipticToEquatorial(v, T) {
  const eps = (EPS_J2000 - 0.0130042 * T) * DEG
  const ce = Math.cos(eps)
  const se = Math.sin(eps)
  return {
    x: v.x,
    y: v.y * ce - v.z * se,
    z: v.y * se + v.z * ce,
  }
}

export function vecToRaDec(v) {
  return {
    ra: norm360(Math.atan2(v.y, v.x) * RAD),
    dec: Math.atan2(v.z, Math.hypot(v.x, v.y)) * RAD,
  }
}

/**
 * 月球低精度位置（Meeus 简化主项），返回地心赤道 RA/Dec（度）。
 * 科普星图标记精度约 0.2° 量级。
 */
export function moonRaDec(ms) {
  const jd = msToJD(ms)
  const T = (jd - 2451545.0) / 36525
  const D = (297.8502042 + 445267.11135 * T - 0.0018819 * T * T) * DEG // 日月距角
  const M = (357.5291092 + 35999.0502909 * T - 0.0001536 * T * T) * DEG // 太阳平近点角
  const Mp = (134.9633964 + 477198.86741 * T + 0.0087414 * T * T) * DEG // 月球平近点角
  const F = (93.2720993 + 483202.017527 * T - 0.0036539 * T * T) * DEG // 纬度幅角
  const Lp = 218.31617 + 481267.88088 * T - 0.00161 * T * T // 月球平黄经（度）

  const lonDeg =
    Lp +
    6.289 * Math.sin(Mp) +
    1.274 * Math.sin(2 * D - Mp) +
    0.658 * Math.sin(2 * D) +
    0.214 * Math.sin(2 * Mp) -
    0.186 * Math.sin(M) -
    0.114 * Math.sin(2 * F) +
    0.059 * Math.sin(2 * D - 2 * Mp) +
    0.057 * Math.sin(2 * D - Mp - M) +
    0.053 * Math.sin(2 * D + Mp) +
    0.046 * Math.sin(2 * D - M) +
    0.041 * Math.sin(Mp - M) -
    0.035 * Math.sin(D) -
    0.031 * Math.sin(Mp + M) -
    0.015 * Math.sin(2 * F - 2 * D) +
    0.011 * Math.sin(2 * D - 4 * Mp)
  const latDeg =
    5.128 * Math.sin(F) +
    0.281 * Math.sin(Mp + F) +
    0.278 * Math.sin(Mp - F) +
    0.173 * Math.sin(2 * D - F) +
    0.055 * Math.sin(2 * D + F - Mp) +
    0.046 * Math.sin(2 * D - F - Mp) +
    0.033 * Math.sin(2 * D + F) +
    0.017 * Math.sin(2 * Mp + F)

  const lam = lonDeg * DEG
  const bet = latDeg * DEG
  const eps = EPS_J2000 * DEG
  const cb = Math.cos(bet)
  const ecl = {
    x: cb * Math.cos(lam),
    y: cb * Math.sin(lam),
    z: Math.sin(bet),
  }
  return vecToRaDec(eclipticToEquatorial(ecl, T))
}

/** 天体渲染样式（标记颜色与半径，CSS px） */
export const BODY_STYLE = {
  sun: { color: '#ffd479', radius: 7.5, glow: 26, label: '#ffd479' },
  moon: { color: '#e9ecf6', radius: 5.2, glow: 16, label: '#e9ecf6' },
  mer: { color: '#cfc6b8', radius: 2.8, glow: 12, label: '#d8d0c2' },
  ven: { color: '#f4d9a4', radius: 4.4, glow: 16, label: '#f6e0b0' },
  mar: { color: '#e07a5f', radius: 3.6, glow: 14, label: '#ee9a82' },
  jup: { color: '#e8c9a0', radius: 5.4, glow: 20, label: '#f0d6b4' },
  sat: { color: '#e6d5a4', radius: 4.8, glow: 18, label: '#efe2b8', ring: true },
  ura: { color: '#9fe0e0', radius: 3.4, glow: 12, label: '#b6ecec' },
  nep: { color: '#8aa8ff', radius: 3.4, glow: 12, label: '#a9c0ff' },
}

/**
 * 计算某时刻太阳系天体的赤道坐标。
 * @param {number} ms UTC 毫秒
 * @param {{bodies: Array}} planetData src/data/planets.json 内容
 * @returns {Array<{key,zh,en,sym,ra,dec}>} 顺序：太阳、月球、水星…海王星
 */
export function computeSolarBodies(ms, planetData) {
  const jd = msToJD(ms)
  const T = (jd - 2451545.0) / 36525
  const metaById = new Map(planetData.bodies.map((b) => [b.id, b]))

  const earthHelio = heliocentricEcliptic(metaById.get('ter').el, T)
  const earthEq = eclipticToEquatorial(earthHelio, T)

  const out = []

  // 太阳：地心方向 = −地球日心位置
  out.push({ key: 'sun', zh: '太阳', en: 'Sun', sym: '☉', ...vecToRaDec({ x: -earthEq.x, y: -earthEq.y, z: -earthEq.z }) })

  // 月球
  out.push({ key: 'moon', zh: '月球', en: 'Moon', sym: '●', ...moonRaDec(ms) })

  // 行星（地球本身跳过）
  for (const id of ['mer', 'ven', 'mar', 'jup', 'sat', 'ura', 'nep']) {
    const meta = metaById.get(id)
    const helio = heliocentricEcliptic(meta.el, T)
    const geoEcl = {
      x: helio.x - earthHelio.x,
      y: helio.y - earthHelio.y,
      z: helio.z - earthHelio.z,
    }
    const eq = eclipticToEquatorial(geoEcl, T)
    out.push({ key: id, zh: meta.zh, en: meta.en, sym: meta.sym, ...vecToRaDec(eq) })
  }
  return out
}
