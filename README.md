# 穹顶星图 · 天文馆互动网页星图（Vue 3 + Canvas）

观众输入**所在城市**与**日期时刻**，页面即时绘制该时刻当地头顶可见的星空：
恒星的赤经/赤纬按**地方恒星时（LST）**换算为**高度角/方位角**，地平线以下的天体不画；
星等决定亮星大小与颜色；拖动时间轴时整片星空随恒星时连续旋转；
星座连线沿大圆采样并做地平线裁剪，跨过 RA=0/360 分缝与画面边缘都不会断错；
日月行星用 **J2000 简化轨道根数 + Kepler 方程**推算；星表为数百颗亮星示例。

![技术栈](https://img.shields.io/badge/Vue-3.5-42b883) ![Vite](https://img.shields.io/badge/Vite-6-646cff) ![Canvas 2D](https://img.shields.io/badge/Canvas-2D-ff6b35)

## 快速开始

```bash
npm install        # 安装依赖（Vue / Vite；astronomy-engine 仅用于校验脚本）
npm run dev        # 开发服务器 http://localhost:5173
npm run build      # 生产构建到 dist/
npm run preview    # 预览生产构建 http://localhost:4173
```

可选的开发期数据与算法校验：

```bash
npm run data       # 从 .data-src/d3cel/... 重新生成 src/data/*.json（已生成并入库，通常无需运行）
npm run verify     # 用 astronomy-engine 交叉验证 GMST、高度/方位、行星/月球位置、跨缝连线（109 项断言）
node scripts/browser-check.mjs   # 需先 npm run preview；用本机 Chrome 做交互/布局 QA（需 puppeteer-core，--no-save 安装）
```

## 功能一览

- **地点**：78 个中外城市下拉（含 IANA 时区，自动处理夏令时）、浏览器地理定位、手动输入经纬度。
- **时间**：日期选择器 + 时刻输入 + 一天 0–24h 时间轴滑块；播放/暂停与 5 档流速（实时～6 小时/秒），跨日自动翻页；“现在”一键回到当前时刻。
- **星图**：天顶等距方位投影（圆心=天顶，圆周=地平线），DevicePixelRatio 适配，ResizeObserver 自适应。
- **星表**：743 颗恒星（核心 519 颗视星等 ≤4.0 的亮星 + 西方星座连线端点锚点补充），含 Hipparcos 编号、J2000 赤经赤纬、视星等、B−V 色指数、中英文星名/拜耳编号。
- **星座**：IAU 88 星座连线与中文名（89 个 feature）+ **中国传统星官** 312 个星官、1096 段连线（金色可选图层）；星座中文名标注。
- **连线正确性**：每段按大圆短弧 1.6° 采样 → 逐点 LST 换算 → 投影 → 地平线圆裁剪；跨 RA=0 缝走短弧（有专项测试）。
- **天体**：太阳、月球（Meeus 低精度主项）、水星～海王星（J2000 平根数 + 世纪变化率，牛顿迭代解 Kepler），带辉光、土星环与中文标签。
- **图层开关**：西方/中国星座连线、星座名、亮星中文名、日月行星、银河轮廓、高度-方位网格、天赤道/黄道、背景暗星；星等上限滑块（3.0–4.6ᵐ）。
- **交互**：指针移动实时反算光标处高度/方位与八方位；悬停显示天体资料卡；点击星点/行星锁定详情卡（数值随时间实时刷新）；标签防碰撞布局。
- **说明弹窗**：完整数学链条、精度说明与数据署名。
- **响应式**：桌面左右分栏（控制面板 + 粘性星盘），≤960px 单列、星盘优先，≤640px 手机方形星盘并隐藏冗余 HUD。

## 目录结构

```
index.html                  入口 HTML（含内联 SVG favicon）
src/
  main.js                   Vue 挂载
  App.vue                   布局、城市/时间状态、播放循环、控制面板、原理弹窗
  style.css                 全局设计系统与响应式样式
  components/
    SkyCanvas.vue           Canvas 渲染器：投影、图层、交互、标签布局、命中测试
  astro/
    time.js                 时区换算（Intl）、墙钟/UTC、时间格式化
    sky.js                  JD/GMST/LST、赤道→地平、等距投影、大圆采样、星等/颜色
    planetMath.js           Kepler 轨道传播、黄道→赤道、月球低精度模型（纯函数）
    planets.js              绑定 src/data/planets.json 的应用入口
  data/
    cities.js               78 城市（经纬度 + IANA 时区）
    stars.json              生成：亮星表（含中英文名）
    constellations.json     生成：西方星座 + 中国星官连线/名称位置
    milkyway.json           生成：抽稀后的银河轮廓（5 层）
    planets.json            生成：八大行星简化轨道根数
scripts/
  build-data.mjs            第三方数据 → src/data 的裁剪/规范化/抽稀脚本
  verify-astro.mjs          与 astronomy-engine 的数值交叉校验
  browser-check.mjs         Puppeteer 浏览器交互与布局 QA
.data-src/d3cel/            （git 忽略）下载的 d3-celestial 包与原始数据，供重新生成
```

## 数学与精度

1. 墙钟时间（城市时区）经 `Intl.DateTimeFormat` 求偏移（迭代处理 DST）→ UTC 毫秒 → 儒略日 `JD`。
2. GMST（Meeus 式 12.4）：
   `GMST = 280.46061837 + 360.98564736629·(JD−2451545) + 0.000387933·T² − T³/38710000`（度，mod 360）；
   `LST = GMST + 城市东经经度`。
3. 赤道→地平（ENU 单位矢量推导，方位北起顺时针）：
   `H = LST − α`；
   `sin h = sinφ·sinδ + cosφ·cosδ·cosH`；
   `A = atan2(−cosδ·sinH, sinδ·cosφ − cosδ·cosH·sinφ)`。
4. 投影：天顶等距方位 `ρ = R·(90°−h)/90°`，`x = cx + ρ·sinA`，`y = cy − ρ·cosA`。
5. 行星：根数线性外推到 T 世纪 → `M = L − ϖ` → 解 `E − e·sinE = M` → 真近点角与向径 →
   `Rz(Ω)·Rx(i)·Rz(ω+ν)` 得日心黄道坐标 → 减地球位置得地心 → 按含世纪变化的黄赤交角转赤道。

**校验结果**（`npm run verify`，109 项全部通过）：

- GMST 与 astronomy-engine 偏差 < 0.005°；J2000 历元理论值精确复现 280.4606°。
- 北京/悉尼各 5 颗著名恒星 × 3 个时刻的高度/方位偏差 < 0.01°（含南半球与极星地平下情形）。
- 太阳与水星/金星/火星/天王星/海王星位置偏差多 < 0.01°；木星/土星约 0.03–0.08°（忽略摄动的简化根数）；月球简式约 0.4°。
- 跨 RA=0 缝连线采样中点 RA≈1.88°（正确短弧，而非 ~181° 长弧）。

> 本应用定位为天文馆科普演示：行星为简化根数、未计摄动与光行差，星表为精选亮星，不用于精密天文测量。

## 数据与许可

- 星表、星座连线、中国星官、银河轮廓、行星根数均来自 [d3-celestial](https://github.com/ofrohn/d3-celestial)（Olaf Frohn，**BSD-3-Clause**，见 `THIRD_PARTY_NOTICES.md`）；其星表底层为 Hipparcos 与 Yale Bright Star Catalog，中文星名/星官为传统天文数据。
- 数值校验使用 [astronomy-engine](https://github.com/cosinekitty/astronomy)（MIT，仅开发依赖，不进入应用产物）。
- 应用的天文换算与 Canvas 渲染代码为本项目独立实现。

## 浏览器要求

现代浏览器（Chrome/Edge/Safari/Firefox 近年版本），依赖 Canvas 2D、ES Modules、`Intl` 时区 API、`ResizeObserver`。地理定位需 HTTPS 或 localhost 授权。
