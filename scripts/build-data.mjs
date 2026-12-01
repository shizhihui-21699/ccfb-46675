/**
 * 数据构建脚本：把 d3-celestial (BSD-3-Clause, Olaf Frohn) 携带的
 * Hipparcos / 亮星表 / 星座连线 / 银河轮廓 / 行星根数数据，
 * 裁剪、规范化为应用直接打包的紧凑 JSON。
 *
 * 运行：node scripts/build-data.mjs
 * 源数据目录：.data-src/d3cel/extracted/package/data（不进入应用构建）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, '.data-src', 'd3cel', 'extracted', 'package', 'data')
const OUT = path.join(ROOT, 'src', 'data')

const CORE_MAG_LIMIT = 4.0 // 核心亮星：视星等 <= 4.0（约 500 颗，即“几百颗亮星示例”）
const ANCHOR_MATCH_DEG = 0.12 // 星座线顶点与星表坐标的匹配容差

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(SRC, name), 'utf8'))
const writeJson = (name, obj) => {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(obj))
  console.log(`  wrote src/data/${name}  (${(fs.statSync(path.join(OUT, name)).size / 1024).toFixed(1)} KB)`)
}

/** RA 规范化到 [0, 360)；源数据经度可能在 [-180,180] */
const normRa = (lon) => ((lon % 360) + 360) % 360
const round = (x, n = 4) => Math.round(x * 10 ** n) / 10 ** n

function angDistDeg(aRa, aDec, bRa, bDec) {
  // 单位矢量点积求大圆角距离
  const r1 = (aRa * Math.PI) / 180, d1 = (aDec * Math.PI) / 180
  const r2 = (bRa * Math.PI) / 180, d2 = (bDec * Math.PI) / 180
  const dot =
    Math.cos(d1) * Math.cos(d2) * Math.cos(r1 - r2) + Math.sin(d1) * Math.sin(d2)
  return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI
}

/** 沿环抽稀：相邻保留点的大圆角距离不小于 minDeg（用于银河轮廓瘦身） */
function decimateRing(ring, minDeg) {
  const pts = ring.map(([ra, dec]) => [normRa(ra), dec])
  if (pts.length <= 3) return pts.map(([ra, dec]) => [round(ra, 3), round(dec, 3)])
  const out = [pts[0]]
  let last = pts[0]
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]
    if (angDistDeg(last[0], last[1], p[0], p[1]) >= minDeg) {
      out.push(p)
      last = p
    }
  }
  // 保留末端点（闭合环的终点与首点重合也无妨，canvas closePath 处理）
  const end = pts[pts.length - 1]
  if (angDistDeg(out[out.length - 1][0], out[out.length - 1][1], end[0], end[1]) > 1e-6) {
    out.push(end)
  }
  return out.map(([ra, dec]) => [round(ra, 3), round(dec, 3)])
}

function buildStarsAndAnchors() {
  console.log('[1/4] 亮星表 + 星座线锚点')
  const starFc = readJson('stars.6.json')
  const byHip = new Map(starFc.features.map((f) => [f.id, f]))

  const linesFc = readJson('constellations.lines.json')
  const cnLinesFc = readJson('constellations.lines.cn.json')

  // 西方星座线顶点用于补充星表（保证连线端点都有星点）；
  // 中国星官图层自带坐标、且引用大量暗星，不并入“几百颗亮星”主星表。
  const westernAnchors = []
  for (const fc of linesFc.features) {
    for (const ml of fc.geometry.coordinates) {
      for (const [ra, dec] of ml) westernAnchors.push([ra, dec])
    }
  }

  const anchorHips = new Set()
  let unmatched = 0
  for (const [ra, dec] of westernAnchors) {
    let best = null
    let bestD = ANCHOR_MATCH_DEG
    for (const f of starFc.features) {
      const [sra, sdec] = f.geometry.coordinates
      const d = angDistDeg(ra, dec, sra, sdec)
      if (d < bestD) {
        bestD = d
        best = f
      }
    }
    // 只补充亮于 4.6 等的线端星，避免把暗星带进示例星表
    if (best && typeof best.properties.mag === 'number' && best.properties.mag <= 4.6) {
      anchorHips.add(best.id)
    } else if (!best) {
      unmatched++
    }
  }
  console.log(`  西方线顶点 ${westernAnchors.length} 个，补充锚点星 ${anchorHips.size} 颗，未匹配 ${unmatched}`)

  const cnNames = readJson('starnames.cn.json')
  const enNames = readJson('starnames.json')

  const chosen = []
  for (const f of starFc.features) {
    const mag = f.properties.mag
    const isCore = typeof mag === 'number' && mag <= CORE_MAG_LIMIT
    if (!isCore && !anchorHips.has(f.id)) continue
    const [raRaw, dec] = f.geometry.coordinates
    const cn = cnNames[f.id]
    const en = enNames[f.id]
    const desig =
      cn?.desig ||
      (en?.bayer && en.c ? `${en.bayer} ${en.c}` : '') ||
      en?.desig ||
      ''
    chosen.push({
      id: f.id, // Hipparcos 编号
      ra: round(normRa(raRaw)),
      dec: round(dec),
      mag: typeof mag === 'number' ? round(mag, 2) : 99,
      bv: f.properties.bv !== undefined && f.properties.bv !== '' ? round(Number(f.properties.bv), 3) : null,
      zh: cn?.name || '',
      en: en?.name || cn?.en || '',
      desig: desig.replace(/\s+/g, ' ').trim(),
      anchor: anchorHips.has(f.id) && !isCore,
    })
  }
  chosen.sort((a, b) => a.mag - b.mag)
  const named = chosen.filter((s) => s.zh || s.en).length
  console.log(`  输出恒星 ${chosen.length} 颗（核心 ${chosen.filter((s) => !s.anchor).length} + 锚点补充 ${chosen.filter((s) => s.anchor).length}），有名称 ${named} 颗`)
  writeJson('stars.json', {
    meta: {
      source: 'd3-celestial data/stars.6.json (Hipparcos + Yale Bright Star Catalog)',
      license: 'BSD-3-Clause',
      coreMagLimit: CORE_MAG_LIMIT,
      count: chosen.length,
    },
    stars: chosen,
  })
}

function buildConstellations() {
  console.log('[2/4] 星座连线（西方 88 星座 + 中国星官）')
  const linesFc = readJson('constellations.lines.json')
  const metaFc = readJson('constellations.json')
  const cnLinesFc = readJson('constellations.lines.cn.json')
  const cnMetaFc = readJson('constellations.cn.json')

  const metaById = new Map(metaFc.features.map((f) => [f.id, f]))
  const cnMetaById = new Map(cnMetaFc.features.map((f) => [String(f.id), f]))

  const western = linesFc.features.map((f) => {
    const meta = metaById.get(f.id)
    const [lra, ldec] = meta?.geometry?.coordinates || [0, 0]
    return {
      id: f.id,
      zh: meta?.properties?.zh || f.id,
      en: meta?.properties?.en || meta?.properties?.name || f.id,
      label: [round(normRa(lra), 3), round(ldec, 3)],
      lines: f.geometry.coordinates.map((poly) =>
        poly.map(([ra, dec]) => [round(normRa(ra), 4), round(dec, 4)]),
      ),
    }
  })

  const cn = cnLinesFc.features.map((f) => {
    const meta = cnMetaById.get(String(f.id))
    const [lra, ldec] = meta?.geometry?.coordinates || [0, 0]
    return {
      id: String(f.id),
      name: meta?.properties?.name || f.id,
      en: meta?.properties?.en || '',
      pinyin: meta?.properties?.pinyin || '',
      label: [round(normRa(lra), 3), round(ldec, 3)],
      lines: f.geometry.coordinates.map((poly) =>
        poly.map(([ra, dec]) => [round(normRa(ra), 4), round(dec, 4)]),
      ),
    }
  })

  const wSeg = western.reduce((n, c) => n + c.lines.reduce((m, p) => m + p.length - 1, 0), 0)
  const cSeg = cn.reduce((n, c) => n + c.lines.reduce((m, p) => m + p.length - 1, 0), 0)
  console.log(`  西方 ${western.length} 星座 / ${wSeg} 段；中国星官 ${cn.length} / ${cSeg} 段`)
  writeJson('constellations.json', { western, cn })
}

function buildMilkyWay() {
  console.log('[3/4] 银河轮廓抽稀')
  const mw = readJson('mw.json')
  const layers = mw.features.map((f) => {
    const rings = []
    for (const polygon of f.geometry.coordinates) {
      for (const ring of polygon) rings.push(decimateRing(ring, 0.35))
    }
    return { id: f.id, rings }
  })
  const pts = layers.reduce((n, l) => n + l.rings.reduce((m, r) => m + r.length, 0), 0)
  console.log(`  银河 ${layers.length} 层，抽稀后 ${pts} 点`)
  writeJson('milkyway.json', { layers })
}

function buildPlanets() {
  console.log('[4/4] 行星简化轨道根数（J2000 平根数 + 世纪变化率）')
  const p = readJson('planets.json')
  const ids = ['mer', 'ven', 'ter', 'mar', 'jup', 'sat', 'ura', 'nep']
  const bodies = ids.map((id) => {
    const b = p[id]
    const el = b.elements[0]
    return {
      id,
      zh: b.zh || b.name,
      en: b.en || b.name,
      sym: b.sym || '',
      // 角度字段单位：度；速率 d* 单位：度/儒略世纪；a 单位 AU
      el: {
        a: el.a, e: el.e, i: el.i, L: el.L, W: el.W, N: el.N,
        da: el.da ?? 0, de: el.de ?? 0, di: el.di ?? 0,
        dL: el.dL ?? 0, dW: el.dW ?? 0, dN: el.dN ?? 0,
      },
    }
  })
  writeJson('planets.json', { epoch: 'J2000.0 (JD 2451545.0)', bodies })
}

fs.mkdirSync(OUT, { recursive: true })
buildStarsAndAnchors()
buildConstellations()
buildMilkyWay()
buildPlanets()
console.log('数据构建完成 ✔')
