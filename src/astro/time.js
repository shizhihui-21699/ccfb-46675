/**
 * 时间与时区工具：
 * - 输入的“日期 + 时刻”是观众在所选城市当地时钟上读到的墙钟时间，
 *   用 Intl 时区数据库把它换算成 UTC 毫秒，再交给恒星时计算。
 */

/** 某一 UTC 瞬间，指定时区相对 UTC 的偏移（分钟，东正西负） */
export function tzOffsetMinutesAt(ms, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = {}
  for (const p of dtf.formatToParts(new Date(ms))) {
    if (p.type !== 'literal') parts[p.type] = p.value
  }
  let hour = Number(parts.hour)
  if (hour === 24) hour = 0 // 个别环境 h23 午夜产出 "24"
  const wallAsUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hour,
    Number(parts.minute),
    Number(parts.second),
  )
  return (wallAsUtc - ms) / 60000
}

/**
 * 把某时区的墙钟日期时间换算为 UTC 毫秒。
 * 迭代两次以处理夏令时切换附近的偏移变化。
 */
export function wallToUtcMs(dateStr, timeStr, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh = '0', mm = '0', ss = '0'] = (timeStr || '').split(':')
  const wallAsUtc = Date.UTC(y, m - 1, d, Number(hh), Number(mm), Number(ss))
  let utc = wallAsUtc
  for (let i = 0; i < 3; i++) {
    const offMin = tzOffsetMinutesAt(utc, timeZone)
    utc = wallAsUtc - offMin * 60000
  }
  return utc
}

/** 取某 UTC 瞬间在指定时区的墙钟日期与时间 */
export function wallInTz(ms, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = {}
  for (const p of dtf.formatToParts(new Date(ms))) {
    if (p.type !== 'literal') parts[p.type] = p.value
  }
  let hour = Number(parts.hour)
  if (hour === 24) hour = 0
  const date = `${parts.year}-${parts.month}-${parts.day}`
  const time = `${String(hour).padStart(2, '0')}:${parts.minute}:${parts.second}`
  return { date, time }
}

/** 取某时区当前的墙钟日期与时间（用于“现在”按钮和初始值） */
export function nowInTz(timeZone) {
  return wallInTz(Date.now(), timeZone)
}

const pad2 = (n) => String(n).padStart(2, '0')

/** 在墙钟上加减秒数，返回跨日/跨月后的 { date: 'YYYY-MM-DD', time: 'HH:MM:SS' } */
export function addWallSeconds(dateStr, timeStr, deltaSeconds) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh = 0, mm = 0, ss = 0] = (timeStr || '0:0:0').split(':').map(Number)
  const t = Date.UTC(y, m - 1, d, hh, mm, ss) + Math.round(deltaSeconds) * 1000
  const dt = new Date(t)
  return {
    date: `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`,
    time: `${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}:${pad2(dt.getUTCSeconds())}`,
  }
}

/** UTC 毫秒 -> 'YYYY-MM-DD HH:MM:SS UTC' */
export function formatUtc(ms) {
  const dt = new Date(ms)
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())} ${pad2(
    dt.getUTCHours(),
  )}:${pad2(dt.getUTCMinutes())}:${pad2(dt.getUTCSeconds())}`
}

/** 度数 -> 赤经小时字符串 HH:MM:SS */
export function formatRaHours(raDeg) {
  const hours = ((raDeg % 360) + 360) % 360 / 15
  const h = Math.floor(hours)
  const mFloat = (hours - h) * 60
  const m = Math.floor(mFloat)
  const s = Math.round((mFloat - m) * 60)
  return `${pad2(h)}:${pad2(m)}:${pad2(s === 60 ? 0 : s)}`
}

/** 度数 -> 赤纬字符串 ±DD°MM′ */
export function formatDec(decDeg) {
  const sign = decDeg < 0 ? '−' : '+'
  const a = Math.abs(decDeg)
  const d = Math.floor(a)
  const m = Math.round((a - d) * 60)
  const mm = m === 60 ? 0 : m
  const dd = m === 60 ? d + 1 : d
  return `${sign}${pad2(dd)}°${pad2(mm)}′`
}

/** 高度/方位 -> 八方位中文 */
export function compassName(azDeg) {
  const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北']
  return names[Math.round(((azDeg % 360) + 360) % 360 / 45) % 8]
}
