<template>
  <div ref="stageRef" class="sky-stage">
    <canvas
      ref="canvasRef"
      class="sky-canvas"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
      @click="onClick"
    ></canvas>

    <!-- 左上：观测上下文（城市 / 当地时刻 / 地方恒星时） -->
    <div class="sky-chip chip-tl">
      <div class="chip-title">
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
          <path d="M12 2l2.2 6.6L21 10l-6.8 1.4L12 18l-2.2-6.6L3 10l6.8-1.4z" fill="currentColor"/>
        </svg>
        <span>{{ cityName }}</span>
      </div>
      <div class="chip-line">{{ localLabel }}</div>
      <div class="chip-lst">
        地方恒星时 LST
        <b>{{ lstText }}</b>
      </div>
    </div>

    <!-- 左下：光标处高度/方位反算 -->
    <div class="sky-chip chip-bl">
      <template v-if="cursor">
        高度 <b class="mono">{{ cursor.alt.toFixed(1) }}°</b>
        <span class="chip-sep">·</span>
        方位 <b class="mono">{{ cursor.az.toFixed(1) }}°</b>
        <span class="chip-dir">{{ cursor.dir }}</span>
      </template>
      <template v-else>移动指针到星盘上，可反算该点的高度与方位</template>
    </div>

    <!-- 右下：操作提示 -->
    <div class="sky-chip chip-br">拖动时间轴 → 整片星空连续转动 · 点击星点/行星查看详情</div>

    <!-- 悬停提示 -->
    <div
      v-if="tip"
      class="sky-tip"
      :style="{ left: tip.x + 'px', top: tip.y + 'px' }"
    >
      <div class="tip-title">{{ tip.title }}</div>
      <div v-if="tip.sub" class="tip-sub">{{ tip.sub }}</div>
      <div class="tip-rows">
        <div v-for="row in tip.rows" :key="row[0]" class="tip-row">
          <span>{{ row[0] }}</span><b class="mono">{{ row[1] }}</b>
        </div>
      </div>
    </div>

    <!-- 选中对象详情卡 -->
    <div v-if="selected" class="sel-card">
      <button class="sel-close" aria-label="关闭" @click="closeSelected">×</button>
      <div class="sel-title">{{ selected.title }}</div>
      <div v-if="selected.sub" class="sel-sub">{{ selected.sub }}</div>
      <div class="tip-rows">
        <div v-for="row in selected.rows" :key="row[0]" class="tip-row">
          <span>{{ row[0] }}</span><b class="mono">{{ row[1] }}</b>
        </div>
      </div>
      <div class="sel-note" v-if="selected.note">{{ selected.note }}</div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import starsJson from '../data/stars.json'
import consJson from '../data/constellations.json'
import mwJson from '../data/milkyway.json'
import {
  TAU,
  DEG,
  clamp,
  msToJD,
  lstDeg,
  raDecToAltAz,
  projectAltAz,
  pointerToAltAz,
  greatCircleSamples,
  starRadius,
  starColorRGB,
  makeBackgroundStars,
} from '../astro/sky.js'
import { formatRaHours, formatDec, compassName } from '../astro/time.js'
import { computeSolarBodies, BODY_STYLE } from '../astro/planets.js'

const props = defineProps({
  timeMs: { type: Number, required: true },
  lat: { type: Number, required: true },
  lon: { type: Number, required: true },
  cityName: { type: String, default: '' },
  localLabel: { type: String, default: '' },
  opts: { type: Object, required: true },
})

const STARS = starsJson.stars
const WESTERN = consJson.western
const CN_GROUPS = consJson.cn
const MW_LAYERS = mwJson.layers
const BG_STARS = makeBackgroundStars(1400)
const FONT_STACK =
  '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",system-ui,-apple-system,sans-serif'

const stageRef = ref(null)
const canvasRef = ref(null)

const lstText = ref('--:--:--')
const cursor = ref(null)
const tip = ref(null)
const selected = ref(null)

// 非响应式渲染状态
let ctx = null
let viewW = 0
let viewH = 0
let dpr = 1
let geom = { cx: 0, cy: 0, R: 1 }
let frame = { hits: [] }
let hoverKey = null
let selectedKey = null
const pointerPos = { x: 0, y: 0 }
let resizeObserver = null
let drawQueued = false

function requestDraw() {
  if (drawQueued) return
  drawQueued = true
  requestAnimationFrame(() => {
    drawQueued = false
    draw()
  })
}

function resizeCanvas() {
  const stage = stageRef.value
  const canvas = canvasRef.value
  if (!stage || !canvas) return
  const rect = stage.getBoundingClientRect()
  viewW = rect.width
  viewH = rect.height
  dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.max(1, Math.round(viewW * dpr))
  canvas.height = Math.max(1, Math.round(viewH * dpr))
  ctx = canvas.getContext('2d')
}

function hexA(hex, alpha) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

function paintLabel(lb) {
  ctx.font = `${lb.weight || 500} ${lb.size}px ${FONT_STACK}`
  ctx.textAlign = lb.align || 'left'
  ctx.textBaseline = lb.baseline || 'alphabetic'
  if ('letterSpacing' in ctx) ctx.letterSpacing = lb.spacing ? `${lb.spacing}px` : '0px'
  if (lb.halo !== false) {
    ctx.lineWidth = Math.max(2.5, lb.size * 0.3)
    ctx.strokeStyle = 'rgba(3,6,16,0.82)'
    ctx.lineJoin = 'round'
    ctx.strokeText(lb.text, lb.x, lb.y)
  }
  ctx.fillStyle = lb.color
  ctx.fillText(lb.text, lb.x, lb.y)
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
}

/** 计算标签包围盒（CSS px） */
function labelRect(lb) {
  ctx.font = `${lb.weight || 500} ${lb.size}px ${FONT_STACK}`
  const tw = ctx.measureText(lb.text).width
  const fs = lb.size
  let x0 = lb.x
  if (lb.align === 'center') x0 = lb.x - tw / 2
  else if (lb.align === 'right') x0 = lb.x - tw
  let y0 = lb.y - fs * 0.9
  let h = fs * 1.18
  if (lb.baseline === 'middle') {
    y0 = lb.y - fs * 0.55
    h = fs * 1.1
  }
  return { x: x0 - 2, y: y0 - 1, w: tw + 4, h: h + 2 }
}

const rectsOverlap = (a, b) =>
  !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y)

/**
 * 标签防碰撞：按优先级（行星 > 星座名 > 亮星名 > 参考线 > 网格）
 * 贪心尝试若干错位候选，避免中文标签互相压住；同时避开 DOM 信息芯片与方位字。
 * 直接原地修正每个标签的 x/y（labels 为每帧临时数组）。
 */
function resolveLabelCollisions(labels) {
  const W = viewW
  const H = viewH
  const reserved = [
    { x: 10, y: 10, w: Math.min(300, W * 0.52), h: 92 },
    { x: 10, y: H - 46, w: Math.min(330, W * 0.62), h: 34 },
    { x: W - Math.min(430, W * 0.46) - 10, y: H - 46, w: Math.min(430, W * 0.46), h: 34 },
  ]
  const { cx, cy, R } = geom
  for (const az of [0, 90, 180, 270]) {
    const p = projectAltAz(0, az, cx, cy, R + 19)
    reserved.push({ x: p.x - 28, y: p.y - 13, w: 56, h: 26 })
  }
  const placed = reserved
  const offsets = [
    [0, 0], [0, -13], [0, 13], [0, -26], [0, 26], [0, -40], [0, 40],
    [-42, 0], [42, 0], [-42, -13], [42, -13], [-42, 13], [42, 13],
    [0, -54], [0, 54], [-72, 0], [72, 0], [0, -68], [0, 68],
  ]
  const sorted = [...labels].sort((a, b) => (b.rank || 50) - (a.rank || 50))
  for (const lb of sorted) {
    const base = labelRect(lb)
    let chosen = null
    for (const [dx, dy] of offsets) {
      const r = { x: base.x + dx, y: base.y + dy, w: base.w, h: base.h }
      if (r.x < 2 || r.y < 2 || r.x + r.w > W - 2 || r.y + r.h > H - 2) continue
      if (placed.some((p) => rectsOverlap(r, p))) continue
      chosen = { dx, dy, r }
      break
    }
    if (!chosen) chosen = { dx: 0, dy: 0, r: base }
    lb.x += chosen.dx
    lb.y += chosen.dy
    placed.push(chosen.r)
  }
}

/** 银河轮廓（抽稀多边形，低透明度叠层） */
function drawMilkyWay(lst) {
  for (let li = 0; li < MW_LAYERS.length; li++) {
    const layer = MW_LAYERS[li]
    const path = new Path2D()
    for (const ring of layer.rings) {
      for (let i = 0; i < ring.length; i++) {
        const [ra, dec] = ring[i]
        const { alt, az } = raDecToAltAz(ra, dec, lst, props.lat)
        const p = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)
        if (i === 0) path.moveTo(p.x, p.y)
        else path.lineTo(p.x, p.y)
      }
      path.closePath()
    }
    ctx.fillStyle = `rgba(178,192,242,${0.045 + li * 0.012})`
    ctx.fill(path, 'evenodd')
  }
}

/** 天赤道 / 黄道参考曲线 */
function drawGuides(lst, labels) {
  const eps = (23.439292 * Math.PI) / 180
  const curves = [
    {
      fn: (ra) => ({ ra, dec: 0 }),
      color: 'rgba(94,234,212,0.40)',
      width: 1,
      dash: [5, 5],
      name: '天赤道',
      candidates: [180, 90, 270, 0],
    },
    {
      fn: (lambdaDeg) => {
        const l = lambdaDeg * DEG
        return {
          ra: ((Math.atan2(Math.sin(l) * Math.cos(eps), Math.cos(l)) * 180) / Math.PI + 360) % 360,
          dec: (Math.asin(Math.sin(l) * Math.sin(eps)) * 180) / Math.PI,
        }
      },
      color: 'rgba(255,209,102,0.45)',
      width: 1.1,
      dash: [7, 5],
      name: '黄道',
      candidates: [180, 90, 270, 0],
    },
  ]
  for (const c of curves) {
    const path = new Path2D()
    let first = true
    let best = null
    for (let x = 0; x <= 360; x += 2.5) {
      const { ra, dec } = c.fn(x)
      const { alt, az } = raDecToAltAz(ra, dec, lst, props.lat)
      const p = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)
      if (first) {
        path.moveTo(p.x, p.y)
        first = false
      } else path.lineTo(p.x, p.y)
      if (alt > 12 && (!best || alt > best.alt)) best = { alt, x: p.x, y: p.y }
    }
    ctx.setLineDash(c.dash)
    ctx.strokeStyle = c.color
    ctx.lineWidth = c.width
    ctx.stroke(path)
    ctx.setLineDash([])
    if (best) {
      labels.push({
        text: c.name,
        x: best.x + 6,
        y: best.y - 6,
        size: 10.5,
        color: c.color.replace(/[\d.]+\)$/, '0.9)'),
        align: 'left',
        baseline: 'bottom',
        halo: true,
        weight: 600,
        rank: 30,
      })
    }
  }
}

/** 高度圈 + 方位辐条网格 */
function drawGrid(lst, labels) {
  ctx.lineWidth = 1
  for (const alt of [15, 30, 45, 60, 75]) {
    const rr = (geom.R * (90 - alt)) / 90
    ctx.beginPath()
    ctx.arc(geom.cx, geom.cy, rr, 0, TAU)
    ctx.strokeStyle = 'rgba(128,160,232,0.11)'
    ctx.stroke()
    const p = projectAltAz(alt, 205, geom.cx, geom.cy, geom.R)
    labels.push({
      text: `${alt}°`,
      x: p.x,
      y: p.y,
      size: 9,
      color: 'rgba(150,175,235,0.6)',
      align: 'center',
      baseline: 'middle',
      halo: false,
      rank: 5,
    })
  }
  for (let az = 0; az < 360; az += 30) {
    const p = projectAltAz(0, az, geom.cx, geom.cy, geom.R)
    ctx.beginPath()
    ctx.moveTo(geom.cx, geom.cy)
    ctx.lineTo(p.x, p.y)
    ctx.strokeStyle = 'rgba(128,160,232,0.09)'
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(geom.cx, geom.cy, 2.4, 0, TAU)
  ctx.fillStyle = 'rgba(170,195,255,0.55)'
  ctx.fill()
  labels.push({
    text: '天顶',
    x: geom.cx + 7,
    y: geom.cy - 6,
    size: 9.5,
    color: 'rgba(170,195,255,0.7)',
    align: 'left',
    baseline: 'bottom',
    halo: true,
    rank: 12,
  })
}

/** 星座连线组：每段沿大圆采样后投影，裁剪圆负责地平线裁切 */
function drawConstellationGroup(group, lst, style) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const c of group) {
    for (const poly of c.lines) {
      const path = new Path2D()
      let first = true
      for (let i = 0; i < poly.length - 1; i++) {
        const [ra1, d1] = poly[i]
        const [ra2, d2] = poly[i + 1]
        const samples = greatCircleSamples(ra1, d1, ra2, d2, 1.6)
        for (const s of samples) {
          const { alt, az } = raDecToAltAz(s.ra, s.dec, lst, props.lat)
          const p = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)
          if (first) {
            path.moveTo(p.x, p.y)
            first = false
          } else path.lineTo(p.x, p.y)
        }
      }
      ctx.strokeStyle = style.glow
      ctx.lineWidth = style.width * 3.2
      ctx.stroke(path)
      ctx.strokeStyle = style.core
      ctx.lineWidth = style.width
      ctx.stroke(path)
    }
  }
}

/** 程序化背景暗星纹理 */
function drawBackgroundStars(lst) {
  for (const s of BG_STARS) {
    const { alt, az } = raDecToAltAz(s.ra, s.dec, lst, props.lat)
    if (alt < 0) continue
    const q = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)
    const fade = alt < 2 ? alt / 2 : 1
    ctx.globalAlpha = s.a * fade
    ctx.fillStyle = '#cdd8ff'
    ctx.beginPath()
    ctx.arc(q.x, q.y, s.r, 0, TAU)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/** 星表亮星：星等决定大小与颜色，地平以下不画 */
function drawCatalogStars(lst, hits, labels) {
  const lim = props.opts.magLimit ?? 4.0
  for (const s of STARS) {
    if (s.mag > lim) continue
    const { alt, az } = raDecToAltAz(s.ra, s.dec, lst, props.lat)
    if (alt < 0) continue // 地平线以下的星不绘制
    const p = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)
    const fade = alt < 3 ? clamp(alt / 3, 0, 1) : 1
    const r = starRadius(s.mag)
    const [cr, cg, cb] = starColorRGB(s.bv)

    if (s.mag < 1.35) {
      const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4.4)
      grd.addColorStop(0, `rgba(${cr},${cg},${cb},${0.32 * fade})`)
      grd.addColorStop(1, `rgba(${cr},${cg},${cb},0)`)
      ctx.fillStyle = grd
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 4.4, 0, TAU)
      ctx.fill()
    }

    ctx.globalAlpha = fade
    ctx.fillStyle = `rgb(${cr},${cg},${cb})`
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, TAU)
    ctx.fill()
    if (r > 1.9) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)'
      ctx.beginPath()
      ctx.arc(p.x, p.y, r * 0.42, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    hits.push({ key: `s${s.id}`, kind: 'star', x: p.x, y: p.y, hitR: Math.max(13, r + 7), alt, az, data: s })

    if (props.opts.starNames && s.mag <= 2.3 && s.zh) {
      labels.push({
        text: s.zh,
        x: p.x + r + 5,
        y: p.y - r - 3,
        size: 11,
        color: 'rgba(228,238,255,0.92)',
        align: 'left',
        baseline: 'bottom',
        halo: true,
        weight: 600,
        rank: 55,
      })
    }
  }
}

/** 太阳 / 月球 / 行星 */
function drawBodies(lst, hits, labels) {
  const bodies = computeSolarBodies(props.timeMs)
  for (const b of bodies) {
    const st = BODY_STYLE[b.key]
    const { alt, az } = raDecToAltAz(b.ra, b.dec, lst, props.lat)
    if (alt < 0) continue // 天体位于地平以下不画
    const p = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)

    const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, st.glow)
    grd.addColorStop(0, hexA(st.color, 0.5))
    grd.addColorStop(0.4, hexA(st.color, 0.16))
    grd.addColorStop(1, hexA(st.color, 0))
    ctx.fillStyle = grd
    ctx.beginPath()
    ctx.arc(p.x, p.y, st.glow, 0, TAU)
    ctx.fill()

    if (st.ring) {
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(-0.42)
      ctx.scale(1, 0.36)
      ctx.strokeStyle = 'rgba(238,222,178,0.85)'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(0, 0, st.radius * 2.0, 0, TAU)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(238,222,178,0.38)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(0, 0, st.radius * 2.55, 0, TAU)
      ctx.stroke()
      ctx.restore()
    }

    ctx.fillStyle = st.color
    ctx.beginPath()
    ctx.arc(p.x, p.y, st.radius, 0, TAU)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.beginPath()
    ctx.arc(p.x - st.radius * 0.18, p.y - st.radius * 0.18, st.radius * 0.4, 0, TAU)
    ctx.fill()

    labels.push({
      text: b.zh,
      x: p.x + st.radius + 7,
      y: p.y - st.radius - 3,
      size: 12.5,
      color: st.label,
      align: 'left',
      baseline: 'bottom',
      halo: true,
      weight: 700,
      rank: 95,
    })

    hits.push({ key: `p${b.key}`, kind: 'body', x: p.x, y: p.y, hitR: Math.max(16, st.radius + 10), alt, az, data: b, style: st })
  }
}

/** 西方星座中文名（名称位置来自星表数据的 display 点） */
function drawConstellationNames(lst, labels) {
  for (const c of WESTERN) {
    const [ra, dec] = c.label
    const { alt, az } = raDecToAltAz(ra, dec, lst, props.lat)
    if (alt < 10) continue
    const p = projectAltAz(alt, az, geom.cx, geom.cy, geom.R)
    labels.push({
      text: c.zh,
      x: p.x,
      y: p.y,
      size: 13,
      color: 'rgba(198,214,255,0.8)',
      align: 'center',
      baseline: 'middle',
      halo: true,
      weight: 600,
      spacing: 2,
      rank: 75,
    })
  }
}

/** 地平线环、刻度与方位字 */
function drawHorizonAndCardinals() {
  const { cx, cy, R } = geom
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, TAU)
  ctx.strokeStyle = 'rgba(130,160,255,0.16)'
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, TAU)
  ctx.strokeStyle = 'rgba(162,190,255,0.68)'
  ctx.lineWidth = 1.6
  ctx.stroke()

  for (let az = 0; az < 360; az += 5) {
    const major = az % 30 === 0
    const mid = az % 10 === 0
    const r1 = R + 2
    const r2 = R + (major ? 9 : mid ? 6 : 3.5)
    const a = az * DEG
    ctx.beginPath()
    ctx.moveTo(cx + r1 * Math.sin(a), cy - r1 * Math.cos(a))
    ctx.lineTo(cx + r2 * Math.sin(a), cy - r2 * Math.cos(a))
    ctx.strokeStyle = major ? 'rgba(172,196,255,0.78)' : 'rgba(150,175,235,0.34)'
    ctx.lineWidth = major ? 1.4 : 1
    ctx.stroke()
  }

  const cards = [
    [0, '北', '#a9c6ff', 16],
    [90, '东', 'rgba(208,222,255,0.92)', 14],
    [180, '南', 'rgba(208,222,255,0.92)', 14],
    [270, '西', 'rgba(208,222,255,0.92)', 14],
  ]
  for (const [az, txt, col, size] of cards) {
    const p = projectAltAz(0, az, cx, cy, R + 19)
    paintLabel({ text: txt, x: p.x, y: p.y, size, color: col, align: 'center', baseline: 'middle', halo: true, weight: 700 })
  }
}

function drawHighlight() {
  const key = selectedKey || hoverKey
  if (!key) return
  const h = frame.hits.find((x) => x.key === key)
  if (!h) return
  const isSel = selectedKey === key
  ctx.beginPath()
  ctx.arc(h.x, h.y, h.hitR + 3, 0, TAU)
  ctx.strokeStyle = isSel ? 'rgba(255,212,121,0.95)' : 'rgba(143,180,255,0.9)'
  ctx.lineWidth = 1.6
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(h.x, h.y, h.hitR + 7, 0, TAU)
  ctx.strokeStyle = isSel ? 'rgba(255,212,121,0.28)' : 'rgba(143,180,255,0.28)'
  ctx.lineWidth = 1
  ctx.stroke()
}

function starRows(s, h) {
  return [
    ['星等', s.mag.toFixed(2)],
    ['赤经', formatRaHours(s.ra)],
    ['赤纬', formatDec(s.dec)],
    ['高度', `${h.alt.toFixed(1)}°`],
    ['方位', `${h.az.toFixed(1)}° ${compassName(h.az)}`],
  ]
}

function bodyRows(b, h) {
  return [
    ['赤经', formatRaHours(b.ra)],
    ['赤纬', formatDec(b.dec)],
    ['高度', `${h.alt.toFixed(1)}°`],
    ['方位', `${h.az.toFixed(1)}° ${compassName(h.az)}`],
  ]
}

/** 每帧末尾根据命中目标刷新悬停提示 / 选中卡（位置与坐标随时间实时更新） */
function syncOverlays() {
  if (hoverKey && hoverKey !== selectedKey) {
    const h = frame.hits.find((x) => x.key === hoverKey)
    if (h) {
      const tipW = 236
      tip.value = {
        x: clamp(pointerPos.x + 16, 8, Math.max(8, viewW - tipW - 8)),
        y: clamp(pointerPos.y + 16, 8, Math.max(8, viewH - 190)),
        title:
          h.kind === 'star'
            ? h.data.zh
              ? `${h.data.zh}${h.data.en ? ` · ${h.data.en}` : ''}`
              : h.data.en || h.data.desig || `HIP ${h.data.id}`
            : `${h.data.zh}${h.data.en ? ` · ${h.data.en}` : ''}`,
        sub: h.kind === 'star' ? h.data.desig || (h.data.en && h.data.zh ? h.data.en : '') : '太阳系天体 · 简化根数推算',
        rows: h.kind === 'star' ? starRows(h.data, h) : bodyRows(h.data, h),
      }
    } else tip.value = null
  } else {
    tip.value = null
  }

  if (selectedKey) {
    const h = frame.hits.find((x) => x.key === selectedKey)
    if (h) {
      selected.value = {
        title:
          h.kind === 'star'
            ? h.data.zh
              ? `${h.data.zh}${h.data.en ? `（${h.data.en}）` : ''}`
              : h.data.en || h.data.desig || `HIP ${h.data.id}`
            : `${h.data.zh}${h.data.en ? `（${h.data.en}）` : ''}`,
        sub: h.kind === 'star' ? `HIP ${h.data.id}${h.data.desig ? ` · ${h.data.desig}` : ''}` : `${h.data.sym || ''} ${h.data.en} · 简化轨道根数`,
        rows: h.kind === 'star' ? starRows(h.data, h) : bodyRows(h.data, h),
        note:
          h.kind === 'body'
            ? '位置由 J2000 平轨道根数与开普勒方程推算，未计摄动，仅供科普演示。'
            : h.data.anchor
              ? '该星同时是星座连线的端点锚点。'
              : '',
      }
    } else {
      selected.value = null
    }
  }
}

function draw() {
  if (!ctx || viewW === 0) return
  const opts = props.opts
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, viewW, viewH)

  const M = Math.min(viewW, viewH)
  const outerPad = Math.max(30, M * 0.052)
  geom = { cx: viewW / 2, cy: viewH / 2, R: M / 2 - outerPad }

  const jd = msToJD(props.timeMs)
  const lst = lstDeg(jd, props.lon)
  lstText.value = formatRaHours(lst)

  const labels = []
  const hits = []
  frame = { hits }

  // 天盘底色
  const disk = ctx.createRadialGradient(geom.cx, geom.cy, geom.R * 0.05, geom.cx, geom.cy, geom.R)
  disk.addColorStop(0, '#0b1230')
  disk.addColorStop(0.55, '#0a1028')
  disk.addColorStop(0.92, '#101a44')
  disk.addColorStop(1, '#182456')
  ctx.beginPath()
  ctx.arc(geom.cx, geom.cy, geom.R, 0, TAU)
  ctx.fillStyle = disk
  ctx.fill()

  // 天盘内：全部随时间旋转的星空内容，统一裁剪到地平线圆
  ctx.save()
  ctx.beginPath()
  ctx.arc(geom.cx, geom.cy, geom.R, 0, TAU)
  ctx.clip()

  if (opts.milkyway) drawMilkyWay(lst)
  if (opts.guides) drawGuides(lst, labels)
  if (opts.grid) drawGrid(lst, labels)
  if (opts.cnLines) {
    drawConstellationGroup(CN_GROUPS, lst, {
      core: 'rgba(255,199,120,0.50)',
      glow: 'rgba(255,190,110,0.07)',
      width: 1.0,
    })
  }
  if (opts.lines) {
    drawConstellationGroup(WESTERN, lst, {
      core: 'rgba(150,180,255,0.55)',
      glow: 'rgba(120,150,255,0.10)',
      width: 1.15,
    })
  }
  if (opts.bgStars) drawBackgroundStars(lst)
  drawCatalogStars(lst, hits, labels)
  if (opts.planets) drawBodies(lst, hits, labels)
  if (opts.constNames) drawConstellationNames(lst, labels)

  ctx.restore()

  // 文字层不裁剪（标签允许略微探出地平线）；先做防碰撞错位
  resolveLabelCollisions(labels)
  for (const lb of labels) paintLabel(lb)

  drawHorizonAndCardinals()
  drawHighlight()
  syncOverlays()
}

function eventPos(e) {
  const rect = canvasRef.value.getBoundingClientRect()
  return { x: e.clientX - rect.left, y: e.clientY - rect.top }
}

function hitTest(pos) {
  let best = null
  let bestD = Infinity
  for (const h of frame.hits) {
    const d = Math.hypot(pos.x - h.x, pos.y - h.y)
    if (d <= h.hitR && d < bestD) {
      bestD = d
      best = h
    }
  }
  return best
}

function onPointerMove(e) {
  const pos = eventPos(e)
  pointerPos.x = pos.x
  pointerPos.y = pos.y
  const inv = pointerToAltAz(pos.x - geom.cx, pos.y - geom.cy, geom.R)
  cursor.value = inv.inside ? { alt: inv.alt, az: inv.az, dir: compassName(inv.az) } : null
  const best = hitTest(pos)
  hoverKey = best ? best.key : null
  if (canvasRef.value) canvasRef.value.style.cursor = best ? 'pointer' : 'crosshair'
  requestDraw()
}

function onPointerLeave() {
  cursor.value = null
  hoverKey = null
  tip.value = null
  requestDraw()
}

function onClick(e) {
  const pos = eventPos(e)
  const best = hitTest(pos)
  selectedKey = best ? best.key : null
  if (!best) selected.value = null
  requestDraw()
}

function closeSelected() {
  selectedKey = null
  selected.value = null
  requestDraw()
}

watch(
  () => [props.timeMs, props.lat, props.lon],
  () => requestDraw(),
)
watch(
  () => props.opts,
  () => requestDraw(),
  { deep: true },
)

onMounted(() => {
  resizeCanvas()
  resizeObserver = new ResizeObserver(() => {
    resizeCanvas()
    requestDraw()
  })
  resizeObserver.observe(stageRef.value)
  draw()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})
</script>

<style scoped>
.sky-stage {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 420px;
  border-radius: var(--radius);
  overflow: hidden;
  background:
    radial-gradient(120% 120% at 50% 40%, #0a1130 0%, #060a1c 55%, #03050f 100%);
  border: 1px solid var(--line);
  box-shadow:
    0 24px 60px rgba(0, 0, 0, 0.55),
    inset 0 0 80px rgba(60, 90, 200, 0.12);
  touch-action: pan-y;
}
.sky-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
}
.sky-chip {
  position: absolute;
  z-index: 5;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(7, 11, 28, 0.62);
  border: 1px solid var(--line);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  font-size: 12px;
  line-height: 1.5;
  color: var(--fg-dim);
  pointer-events: none;
  max-width: 46%;
}
.chip-tl {
  top: 12px;
  left: 12px;
}
.chip-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
  color: var(--fg);
}
.chip-title svg {
  color: var(--accent);
}
.chip-line {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--fg-dim);
}
.chip-lst {
  margin-top: 2px;
  font-size: 11.5px;
}
.chip-lst b {
  font-family: var(--mono);
  color: var(--accent-2);
  font-size: 13px;
  margin-left: 4px;
}
.chip-bl {
  left: 12px;
  bottom: 12px;
  font-variant-numeric: tabular-nums;
}
.chip-bl b {
  color: var(--fg);
  font-weight: 700;
}
.chip-sep {
  margin: 0 6px;
  color: var(--fg-faint);
}
.chip-dir {
  margin-left: 6px;
  color: var(--gold);
}
.chip-br {
  right: 12px;
  bottom: 12px;
  max-width: 42%;
  text-align: right;
  font-size: 11px;
  color: var(--fg-faint);
}
.sky-tip {
  position: absolute;
  z-index: 20;
  width: 236px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(10, 16, 38, 0.92);
  border: 1px solid var(--line-strong);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(10px);
  pointer-events: none;
  font-size: 12px;
}
.tip-title {
  font-size: 14px;
  font-weight: 700;
  color: #fff;
  margin-bottom: 2px;
}
.tip-sub {
  font-size: 11px;
  color: var(--accent);
  margin-bottom: 6px;
}
.tip-rows {
  display: grid;
  gap: 3px;
}
.tip-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: var(--fg-dim);
}
.tip-row b {
  color: var(--fg);
  font-weight: 600;
}
.mono {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
}
.sel-card {
  position: absolute;
  z-index: 21;
  top: 12px;
  right: 12px;
  width: 250px;
  padding: 14px 14px 12px;
  border-radius: 14px;
  background: rgba(10, 16, 38, 0.94);
  border: 1px solid rgba(255, 212, 121, 0.4);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(12px);
  font-size: 12px;
}
.sel-close {
  position: absolute;
  top: 6px;
  right: 8px;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--fg-dim);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.sel-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}
.sel-title {
  font-size: 15px;
  font-weight: 800;
  color: var(--gold);
  padding-right: 22px;
}
.sel-sub {
  font-size: 11px;
  color: var(--accent);
  margin: 2px 0 8px;
}
.sel-note {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
  font-size: 10.5px;
  line-height: 1.5;
  color: var(--fg-faint);
}
@media (max-width: 640px) {
  /* 小屏：星盘保持方形；HUD 芯片与顶栏/控制面板信息重复，隐藏以免遮挡方位环 */
  .sky-stage {
    min-height: 0;
  }
  .chip-tl,
  .chip-bl,
  .chip-br {
    display: none;
  }
  .sel-card {
    width: min(260px, calc(100% - 24px));
    top: 10px;
    right: 10px;
  }
}
</style>
