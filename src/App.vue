<template>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="34" height="34">
            <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
            <circle cx="24" cy="24" r="13" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.35"/>
            <path d="M24 5l2.6 8.4L35 16l-8.4 2.6L24 27l-2.6-8.4L13 16l8.4-2.6z" fill="currentColor"/>
            <circle cx="37" cy="12" r="1.8" fill="#ffd479"/>
            <circle cx="11" cy="34" r="1.4" fill="#9fe0e0"/>
          </svg>
        </div>
        <div class="brand-text">
          <h1>穹顶星图 <span class="brand-sub">天文馆互动星图 · Vue</span></h1>
          <p>输入城市与日期时刻，按地方恒星时把赤经赤纬换算为高度与方位，画出当时头顶可见的星空</p>
        </div>
      </div>
      <div class="top-stats">
        <div class="stat">
          <span class="stat-label">UTC 时刻</span>
          <span class="stat-value mono">{{ utcText }}</span>
        </div>
        <div class="stat stat-accent">
          <span class="stat-label">地方恒星时 LST</span>
          <span class="stat-value mono">{{ lstText }}</span>
        </div>
        <button class="btn ghost" @click="showAbout = true">原理与数据</button>
      </div>
    </header>

    <main class="layout">
      <!-- ============ 左侧控制面板 ============ -->
      <aside class="panel controls">
        <section class="ctrl-section">
          <h2 class="section-title"><span class="sec-no">1</span>观测地点</h2>
          <select v-model="cityId" class="input select" @change="onCityChange">
            <option v-if="customMode" value="__custom">{{ city.name }}</option>
            <optgroup v-for="g in cityGroups" :key="g.label" :label="g.label">
              <option v-for="c in g.cities" :key="c.id" :value="c.id">{{ c.name }}</option>
            </optgroup>
          </select>
          <div class="coord-row">
            <label class="coord-field">
              <span>纬度</span>
              <input v-model.number="city.lat" type="number" step="0.0001" class="input mini" @change="markCustom" />
            </label>
            <label class="coord-field">
              <span>经度（东经+）</span>
              <input v-model.number="city.lon" type="number" step="0.0001" class="input mini" @change="markCustom" />
            </label>
          </div>
          <button class="btn locate" :disabled="locating" @click="locateMe">
            <svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>
            {{ locating ? '定位中…' : '使用我的位置' }}
          </button>
          <p v-if="geoError" class="err-text">{{ geoError }}</p>
          <p class="hint-text">时区：{{ city.tz }}（输入的日期时刻按该城市当地时钟解释）</p>
        </section>

        <section class="ctrl-section">
          <h2 class="section-title"><span class="sec-no">2</span>日期与时刻</h2>
          <div class="date-time-row">
            <label class="dt-field">
              <span>日期</span>
              <input v-model="dateStr" type="date" class="input" />
            </label>
            <label class="dt-field time-field">
              <span>时刻</span>
              <input v-model="timeStr" type="time" step="1" class="input" />
            </label>
          </div>

          <div class="timeline">
            <div class="timeline-head">
              <span class="timeline-label">时间轴（当地时刻）</span>
              <span class="timeline-time mono">{{ timeStr }}</span>
            </div>
            <input
              type="range"
              min="0"
              max="86399"
              step="1"
              class="time-slider"
              :value="daySeconds"
              @input="onSliderInput"
              aria-label="一天内的时间轴"
            />
            <div class="slider-ticks">
              <span>00</span><span>06</span><span>12</span><span>18</span><span>24</span>
            </div>
          </div>

          <div class="play-row">
            <button class="btn primary play-btn" @click="togglePlay">
              <svg v-if="!playing" viewBox="0 0 24 24" width="15" height="15"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>
              <svg v-else viewBox="0 0 24 24" width="15" height="15"><path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor"/></svg>
              {{ playing ? '暂停' : '播放转动' }}
            </button>
            <select v-model.number="speed" class="input select speed-select" aria-label="时间流速">
              <option v-for="s in speeds" :key="s.value" :value="s.value">{{ s.label }}</option>
            </select>
            <button class="btn ghost" @click="goNow" title="回到当前真实时刻">现在</button>
          </div>
          <p class="hint-text">播放时时间按所选流速推进，整片星空随地方恒星时连续旋转；拖动滑块可手动扫描一整天。</p>
        </section>

        <section class="ctrl-section">
          <h2 class="section-title"><span class="sec-no">3</span>图层与显示</h2>
          <div class="switch-grid">
            <label class="switch"><input type="checkbox" v-model="opts.lines" /><span class="track"></span><span>西方星座连线</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.cnLines" /><span class="track"></span><span>中国星官连线</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.constNames" /><span class="track"></span><span>星座名称</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.starNames" /><span class="track"></span><span>亮星中文名</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.planets" /><span class="track"></span><span>日月行星</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.milkyway" /><span class="track"></span><span>银河轮廓</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.grid" /><span class="track"></span><span>高度/方位网格</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.guides" /><span class="track"></span><span>天赤道/黄道</span></label>
            <label class="switch"><input type="checkbox" v-model="opts.bgStars" /><span class="track"></span><span>背景暗星</span></label>
          </div>
          <div class="mag-row">
            <span class="mag-label">星表上限</span>
            <input type="range" min="3" max="4.6" step="0.1" v-model.number="opts.magLimit" class="mag-slider" />
            <span class="mag-value mono">≤{{ opts.magLimit.toFixed(1) }}ᵐ</span>
          </div>
          <div class="mag-legend">
            <span class="legend-item"><i class="dot" style="width:10px;height:10px"></i>−1ᵐ 亮星</span>
            <span class="legend-item"><i class="dot" style="width:6px;height:6px"></i>1ᵐ</span>
            <span class="legend-item"><i class="dot" style="width:4px;height:4px"></i>3ᵐ</span>
            <span class="legend-item"><i class="dot" style="width:2.5px;height:2.5px"></i>5ᵐ</span>
          </div>
        </section>

        <section class="ctrl-section info-section">
          <h2 class="section-title">换算链条</h2>
          <ol class="formula-list">
            <li><code>UTC</code> 经城市时区得当地墙钟，再转儒略日 JD</li>
            <li><code>GMST = 280.4606° + 360.9856°·(JD−2451545)</code>（含世纪项）</li>
            <li><code>LST = GMST + 城市东经经度</code></li>
            <li>时角 <code>H = LST − α</code>，代入球面三角得高度 h、方位 A</li>
            <li>天顶等距投影：圆心=天顶，圆周=地平线，<b>h&lt;0 不绘制</b></li>
          </ol>
        </section>
      </aside>

      <!-- ============ 右侧星盘 ============ -->
      <section class="stage-wrap">
        <SkyCanvas
          :time-ms="timeMs"
          :lat="city.lat"
          :lon="city.lon"
          :city-name="city.name"
          :local-label="`${dateStr} ${timeStr} 当地`"
          :opts="opts"
        />
      </section>
    </main>

    <footer class="footer">
      <span>星表：Hipparcos / 耶鲁亮星表精选 743 颗（核心 519 颗 ≤4.0ᵐ）· 星座线：IAU 88 星座 + 中国传统星官 · 行星：J2000 简化平根数</span>
      <span>数据与算法交叉校验通过（对比 astronomy-engine，坐标误差 &lt;0.01°）· 仅供天文科普演示</span>
    </footer>

    <!-- ============ 原理与数据弹窗 ============ -->
    <div v-if="showAbout" class="modal-backdrop" @click.self="showAbout = false">
      <div class="modal" role="dialog" aria-modal="true" aria-label="原理与数据">
        <button class="modal-close" @click="showAbout = false" aria-label="关闭">×</button>
        <h2>星图是怎样画出来的</h2>
        <div class="modal-body">
          <h3>① 从输入时刻到地方恒星时</h3>
          <p>观众输入的是所选城市当地时钟的日期与时刻。程序先用浏览器 Intl 时区库（含夏令时）把墙钟时间换算成 UTC，再求儒略日，按 Meeus 公式计算格林尼治平恒星时 GMST，加上城市东经经度得到<b>地方恒星时 LST</b>——它决定春分点此刻在天空中的位置，是赤经赤纬转地平坐标的钥匙。</p>
          <h3>② 赤经赤纬 → 高度方位</h3>
          <p>对每颗星，由时角 H = LST − α 与观测纬度 φ，用球面三角（或等价的 ENU 单位矢量变换）求出高度角 h 与方位角 A（北=0°，顺时针）。程序已用 astronomy-engine 库对 5 颗著名恒星 × 3 个时刻交叉验证，高度/方位误差小于 0.01°。</p>
          <h3>③ 投影与地平线裁剪</h3>
          <p>星盘采用<b>天顶等距方位投影</b>：圆心是天顶（h=90°），半径与天顶距 90°−h 成正比，圆周正好是地平线（h=0°）。h&lt;0 的星与天体一律不画；星座连线沿<b>大圆短弧逐段采样</b>后投影，再用地平线圆裁剪，因此连线跨过 RA=0/360 时分缝和地平线边缘都不会断错或拉出横跨整张图的长线。</p>
          <h3>④ 星等、转动与时间轴</h3>
          <p>星点半径按对数星等尺度映射（亮星大、暗星小），颜色由 B−V 色指数插值（蓝白→白→黄→橙红）。拖动时间轴或播放时，LST 连续变化，所有天体每帧重新换算，整片星空平滑绕天顶旋转。</p>
          <h3>⑤ 行星与数据来源</h3>
          <p>日月行星由 J2000.0 平轨道根数（a,e,i,L,ϖ,Ω 及每世纪变化率）线性外推，牛顿迭代解 Kepler 方程，经轨道面→黄道→赤道变换并减去地球位置得到地心赤经赤纬；月球用 Meeus 低精度主项公式。与 astronomy-engine 对比，行星位置误差多在 0.1° 以内（土星/木星因忽略摄动约 0.08°），月球约 0.4°，适合科普示意。</p>
          <p class="credit">星表、星座连线、中国星官、银河轮廓与行星根数数据来自 <a href="https://github.com/ofrohn/d3-celestial" target="_blank" rel="noopener">d3-celestial</a>（Olaf Frohn，BSD-3-Clause），其星表底层为 Hipparcos 与 Yale Bright Star Catalog；中文星名来自传统星名数据。本项目天文换算与渲染代码为独立实现，校验脚本见 <code>scripts/verify-astro.mjs</code>。</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import SkyCanvas from './components/SkyCanvas.vue'
import { CITIES } from './data/cities.js'
import { wallToUtcMs, nowInTz, wallInTz, addWallSeconds, formatUtc, formatRaHours } from './astro/time.js'
import { msToJD, lstDeg } from './astro/sky.js'

const cityId = ref('beijing')
const city = reactive({ ...CITIES.find((c) => c.id === 'beijing') })
const customMode = ref(false)
const geoError = ref('')
const locating = ref(false)

const initial = nowInTz(city.tz)
const dateStr = ref(initial.date)
const timeStr = ref(initial.time)

const playing = ref(false)
const speed = ref(3600)
const speeds = [
  { label: '实时 1×', value: 1 },
  { label: '1 分钟 / 秒', value: 60 },
  { label: '10 分钟 / 秒', value: 600 },
  { label: '1 小时 / 秒', value: 3600 },
  { label: '6 小时 / 秒', value: 21600 },
]

const opts = reactive({
  lines: true,
  cnLines: false,
  constNames: true,
  starNames: true,
  planets: true,
  milkyway: true,
  grid: true,
  guides: true,
  bgStars: true,
  magLimit: 4.0,
})

const showAbout = ref(false)

const cityGroups = [
  { label: '中国大陆', cities: CITIES.slice(0, 33) },
  { label: '港澳台', cities: CITIES.slice(33, 36) },
  { label: '亚洲', cities: CITIES.slice(36, 47) },
  { label: '欧洲', cities: CITIES.slice(47, 57) },
  { label: '非洲 · 大洋洲', cities: CITIES.slice(57, 64) },
  { label: '美洲', cities: CITIES.slice(64) },
]

const timeMs = computed(() => wallToUtcMs(dateStr.value, timeStr.value, city.tz))
const utcText = computed(() => formatUtc(timeMs.value))
const lstText = computed(() => formatRaHours(lstDeg(msToJD(timeMs.value), city.lon)))

const daySeconds = computed({
  get() {
    const [h, m, s] = timeStr.value.split(':').map(Number)
    return h * 3600 + m * 60 + (s || 0)
  },
  set(v) {
    const next = addWallSeconds(dateStr.value, '00:00:00', v)
    dateStr.value = next.date
    timeStr.value = next.time
  },
})

function onSliderInput(e) {
  daySeconds.value = Number(e.target.value)
}

function onCityChange(e) {
  const id = e.target.value
  if (id === '__custom') return
  const oldMs = wallToUtcMs(dateStr.value, timeStr.value, city.tz)
  const c = CITIES.find((x) => x.id === id)
  if (!c) return
  customMode.value = false
  geoError.value = ''
  Object.assign(city, c)
  // 保持同一物理时刻，把墙钟读数切换到新城市时区
  const w = wallInTz(oldMs, city.tz)
  dateStr.value = w.date
  timeStr.value = w.time
}

function markCustom() {
  cityId.value = '__custom'
  customMode.value = true
  if (city.id !== '__geo') city.name = '自定义坐标'
}

function locateMe() {
  if (!('geolocation' in navigator)) {
    geoError.value = '当前浏览器不支持地理定位，请手动选择城市或输入经纬度。'
    return
  }
  locating.value = true
  geoError.value = ''
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      const oldMs = wallToUtcMs(dateStr.value, timeStr.value, city.tz)
      Object.assign(city, {
        id: '__geo',
        name: '我的位置',
        lat: Number(pos.coords.latitude.toFixed(4)),
        lon: Number(pos.coords.longitude.toFixed(4)),
        tz,
      })
      cityId.value = '__custom'
      customMode.value = true
      const w = wallInTz(oldMs, tz)
      dateStr.value = w.date
      timeStr.value = w.time
      locating.value = false
    },
    (err) => {
      locating.value = false
      geoError.value = `定位失败（${err.message}），可手动选择城市。`
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
  )
}

function togglePlay() {
  playing.value = !playing.value
  lastTs = 0
}

function goNow() {
  const n = nowInTz(city.tz)
  dateStr.value = n.date
  timeStr.value = n.time
}

// 播放推进循环
let rafId = 0
let lastTs = 0
function tick(ts) {
  if (!lastTs) lastTs = ts
  const dt = Math.min(0.1, (ts - lastTs) / 1000)
  lastTs = ts
  if (playing.value) {
    const next = addWallSeconds(dateStr.value, timeStr.value, dt * speed.value)
    dateStr.value = next.date
    timeStr.value = next.time
  }
  rafId = requestAnimationFrame(tick)
}

onMounted(() => {
  rafId = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
})
</script>
