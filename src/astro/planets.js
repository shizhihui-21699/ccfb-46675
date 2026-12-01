/**
 * 应用侧行星历表入口：绑定打包的轨道根数数据。
 * 数学实现见 ./planetMath.js（纯函数，可被 scripts/verify-astro.mjs 复用校验）。
 */
import planetData from '../data/planets.json'
import { computeSolarBodies as computeSolarBodiesImpl, BODY_STYLE } from './planetMath.js'

export { BODY_STYLE }
export const computeSolarBodies = (ms) => computeSolarBodiesImpl(ms, planetData)
