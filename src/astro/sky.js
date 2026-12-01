/**
 * 天球坐标换算核心：
 *   UTC 毫秒 -> 儒略日 -> 格林尼治平恒星时 GMST -> 地方恒星时 LST
 *   赤经 α / 赤纬 δ  +  LST  + 观测者纬度 φ  ->  高度 h / 方位 A
 *   高度/方位 -> 天顶等距方位投影到画布坐标
 *
 * 约定：方位角从正北起，顺时针（东=90°，南=180°，西=270°）。
 * 全部角度输入/输出除特别注明外均为“度”。
 */

export const DEG = Math.PI / 180
export const RAD = 180 / Math.PI
export const TAU = Math.PI * 2

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export const norm360 = (d) => ((d % 360) + 360) % 360

/** Unix 毫秒 -> 儒略日（JD 2440587.5 = 1970-01-01 00:00 UTC） */
export function msToJD(ms) {
  return ms / 86400000 + 2440587.5
}

/**
 * 格林尼治平恒星时（度）。
 * 公式：Meeus《天文算法》式 (12.4)，以 J2000.0 (JD 2451545.0) 为历元。
 */
export function gmstDeg(jd) {
  const T = (jd - 2451545.0) / 36525
  const gmst =
    280.46061837 +
    360.98564736629 * (jd - 2451545.0) +
    0.000387933 * T * T -
    (T * T * T) / 38710000
  return norm360(gmst)
}

/** 地方恒星时（度）= GMST + 东经经度 */
export function lstDeg(jd, lonEastDeg) {
  return norm360(gmstDeg(jd) + lonEastDeg)
}

/**
 * 赤道坐标 -> 地平坐标。
 * 推导采用 ENU（东-北-天）单位矢量：
 *   时角 H = LST - α
 *   e（东）= -cosδ·sinH
 *   n（北）= sinδ·cosφ - cosδ·cosH·sinφ
 *   u（天）= sinδ·sinφ + cosδ·cosH·cosφ = sin h
 * 方位 A = atan2(e, n)（北=0，顺时针）。
 */
export function raDecToAltAz(raDeg, decDeg, lstDegVal, latDeg) {
  const H = (lstDegVal - raDeg) * DEG
  const d = decDeg * DEG
  const p = latDeg * DEG
  const sinD = Math.sin(d)
  const cosD = Math.cos(d)
  const sinP = Math.sin(p)
  const cosP = Math.cos(p)
  const cosH = Math.cos(H)
  const sinH = Math.sin(H)

  const up = sinD * sinP + cosD * cosP * cosH
  const east = -cosD * sinH
  const north = sinD * cosP - cosD * cosH * sinP

  const alt = Math.asin(clamp(up, -1, 1)) * RAD
  const az = norm360(Math.atan2(east, north) * RAD)
  return { alt, az, east, north, up }
}

/**
 * 天顶等距方位投影（azimuthal equidistant）：
 * 圆心 = 天顶（alt=90），圆周半径 R = 地平线（alt=0）。
 * 天顶距 z = 90° - alt，rho = R·z/90。
 * 地平线以下 alt<0 时 rho>R（落在裁剪圆外），便于统一采样与裁剪。
 */
export function projectAltAz(alt, az, cx, cy, R) {
  const rho = (R * (90 - alt)) / 90
  const a = az * DEG
  return {
    x: cx + rho * Math.sin(a),
    y: cy - rho * Math.cos(a),
    rho,
  }
}

/** 画布偏移（相对圆心，y 向下）-> 高度/方位（鼠标反投影） */
export function pointerToAltAz(dx, dy, R) {
  const rho = Math.hypot(dx, dy)
  const alt = 90 - (rho / R) * 90
  const az = norm360(Math.atan2(dx, -dy) * RAD)
  return { alt, az, inside: rho <= R }
}

/** 赤经赤纬 -> 天球单位矢量 */
export function radecToVec(raDeg, decDeg) {
  const r = raDeg * DEG
  const d = decDeg * DEG
  const cd = Math.cos(d)
  return { x: cd * Math.cos(r), y: cd * Math.sin(r), z: Math.sin(d) }
}

/** 单位矢量 -> 赤经赤纬（度） */
export function vecToRadec(v) {
  return {
    ra: norm360(Math.atan2(v.y, v.x) * RAD),
    dec: Math.atan2(v.z, Math.hypot(v.x, v.y)) * RAD,
  }
}

/**
 * 沿两点间大圆短弧采样，返回 [{ra, dec}, ...]（含端点）。
 * 星座连线用它而不是直接连直线，保证：
 *  1) 跨 RA=0/360 缝时走短弧而不是横穿整个星图；
 *  2) 每个采样点都能单独做地平判定与投影，跨地平线时由裁剪圆精确裁切。
 */
export function greatCircleSamples(ra1, dec1, ra2, dec2, stepDeg = 1.5) {
  const a = radecToVec(ra1, dec1)
  const b = radecToVec(ra2, dec2)
  const dot = clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1, 1)
  const omega = Math.acos(dot)
  const n = Math.max(1, Math.ceil(omega / (stepDeg * DEG)))
  if (omega < 1e-9) return [{ ra: ra1, dec: dec1 }, { ra: ra2, dec: dec2 }]
  const sinO = Math.sin(omega)
  const out = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const ka = Math.sin((1 - t) * omega) / sinO
    const kb = Math.sin(t * omega) / sinO
    const v = { x: ka * a.x + kb * b.x, y: ka * a.y + kb * b.y, z: ka * a.z + kb * b.z }
    out.push(vecToRadec(v))
  }
  return out
}

/** 视星等 -> 星点半径（CSS px）。亮度按星等对数尺度映射，亮星更大 */
export function starRadius(mag) {
  return clamp(0.9 * Math.pow(10, 0.12 * (3 - mag)), 0.55, 4.8)
}

/** 色指数 B-V -> 恒星颜色（RGB 三元组），蓝白 -> 白 -> 黄 -> 橙红 */
export function starColorRGB(bv) {
  if (bv === null || bv === undefined || Number.isNaN(bv)) return [255, 255, 255]
  const stops = [
    [-0.4, [168, 198, 255]],
    [0.0, [255, 255, 255]],
    [0.35, [255, 250, 240]],
    [0.6, [255, 238, 208]],
    [0.9, [255, 216, 164]],
    [1.2, [255, 186, 132]],
    [1.6, [255, 152, 108]],
    [2.2, [255, 128, 96]],
  ]
  const x = clamp(bv, stops[0][0], stops[stops.length - 1][0])
  for (let i = 0; i < stops.length - 1; i++) {
    const [x0, c0] = stops[i]
    const [x1, c1] = stops[i + 1]
    if (x >= x0 && x <= x1) {
      const t = (x - x0) / (x1 - x0)
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * t),
        Math.round(c0[1] + (c1[1] - c0[1]) * t),
        Math.round(c0[2] + (c1[2] - c0[2]) * t),
      ]
    }
  }
  return [255, 255, 255]
}

export const rgbCss = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`

/** 确定性伪随机数（背景暗星分布用，保证每次渲染一致） */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 生成均匀分布在天球上的示意背景暗星（仅作星空纹理，不参与星表交互）。
 * 分布：RA 均匀、sin(dec) 均匀。
 */
export function makeBackgroundStars(count = 1500, seed = 20261202) {
  const rnd = mulberry32(seed)
  const out = []
  for (let i = 0; i < count; i++) {
    const ra = rnd() * 360
    const dec = Math.asin(rnd() * 2 - 1) * RAD
    // 暗星视星等 5.0 ~ 7.2，越小越亮
    const mag = 5.0 + rnd() * 2.2
    out.push({ ra, dec, mag, r: 0.35 + rnd() * 0.55, a: 0.25 + rnd() * 0.55 })
  }
  return out
}
