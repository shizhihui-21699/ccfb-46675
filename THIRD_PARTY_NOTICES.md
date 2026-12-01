# 第三方组件与数据署名（Third-Party Notices）

本项目（穹顶星图 / Planetarium Star Map）在开发与数据构建中使用了以下第三方资源。
应用运行产物（`dist/`、`src/data/*.json`）中的天文数据派生自下列数据集，相关许可一并在此声明。

## 1. d3-celestial — BSD 3-Clause License

- 项目：https://github.com/ofrohn/d3-celestial （npm 包 `d3-celestial@0.7.35`）
- 作者：Olaf Frohn
- 许可：BSD-3-Clause

本项目通过 `scripts/build-data.mjs` 读取该包 `data/` 目录下的以下数据文件并进行裁剪、坐标规范化、抽稀与格式转换，生成 `src/data/` 中的应用数据：

- `stars.6.json`（恒星位置、视星等、B-V；底层为 Hipparcos / Yale Bright Star Catalog）→ `src/data/stars.json`
- `starnames.json` / `starnames.cn.json`（恒星专有名称、拜耳/弗拉姆斯蒂德编号、中文传统星名）→ 并入 `src/data/stars.json`
- `constellations.lines.json` / `constellations.json`（IAU 88 星座连线与名称位置，含中文名）→ `src/data/constellations.json`
- `constellations.lines.cn.json` / `constellations.cn.json`（中国传统星官连线与名称）→ `src/data/constellations.json`
- `mw.json`（银河轮廓图层）→ `src/data/milkyway.json`
- `planets.json`（行星 J2000 平轨道根数及世纪变化率、中文行星名）→ `src/data/planets.json`

d3-celestial 自身的 JavaScript 渲染代码**未**被复制或打包进本应用；本项目的天文换算与 Canvas 渲染为独立实现。

```
Copyright (c) 2015, Olaf Frohn
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## 2. astronomy-engine — MIT License（仅开发/校验依赖）

- 项目：https://github.com/cosinekitty/astronomy
- 用途：`scripts/verify-astro.mjs` 中作为高精度天文计算的交叉验证基准；**不**被 `src/` 引用，不进入应用构建产物。

## 3. Vue / Vite 等构建依赖

Vue（MIT）、Vite（MIT）、@vitejs/plugin-vue（MIT）、puppeteer-core（Apache-2.0，仅可选 QA 脚本使用）等均为各自版权人所有，按其许可证使用。
