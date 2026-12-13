const { fillOf, parseWxssRules } = require('./designTokens')

const SRGB_LINEAR_CUTOFF = 0.04045
const RELATIVE_LUMINANCE_RED = 0.2126
const RELATIVE_LUMINANCE_GREEN = 0.7152
const RELATIVE_LUMINANCE_BLUE = 0.0722
const CONTRAST_OFFSET = 0.05
const AA_NORMAL_TEXT_RATIO = 4.5

function channelToLinear(srgb) {
  return srgb <= SRGB_LINEAR_CUTOFF
    ? srgb / 12.92
    : ((srgb + 0.055) / 1.055) ** 2.4
}

function parseHexColor(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim())
  if (!match) {
    throw new Error(`Invalid hex color: ${hex}`)
  }

  const value = match[1]
  return {
    r: Number.parseInt(value.slice(0, 2), 16) / 255,
    g: Number.parseInt(value.slice(2, 4), 16) / 255,
    b: Number.parseInt(value.slice(4, 6), 16) / 255
  }
}

function relativeLuminance(hex) {
  const { r, g, b } = parseHexColor(hex)
  return (
    RELATIVE_LUMINANCE_RED * channelToLinear(r) +
    RELATIVE_LUMINANCE_GREEN * channelToLinear(g) +
    RELATIVE_LUMINANCE_BLUE * channelToLinear(b)
  )
}

function contrastRatio(foreground, background) {
  const foregroundLuminance = relativeLuminance(foreground)
  const backgroundLuminance = relativeLuminance(background)
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)
  return (lighter + CONTRAST_OFFSET) / (darker + CONTRAST_OFFSET)
}

function meetsContrast(foreground, background, minimum = AA_NORMAL_TEXT_RATIO) {
  return contrastRatio(foreground, background) >= minimum
}

function customProperties(css) {
  return Object.fromEntries(
    [...String(css).matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((match) => [`--${match[1]}`, match[2].trim()])
  )
}

function resolveTokens(value, tokens) {
  return String(value).replace(/var\((--[a-z0-9-]+)\)/gi, (reference, name) => {
    if (!tokens[name]) throw new Error(`unknown color token ${name}`)
    return resolveTokens(tokens[name], tokens)
  })
}

// 固定渐变不再叠色团。逐一采样首帧和每个色标，未知图层不能静默漏算。
function contrastGrounds(appCss) {
  const tokens = customProperties(appCss)
  const canvas = parseWxssRules(appCss)
    .find((rule) => rule.selectors.includes('page') && /^#[0-9a-f]{6}$/i.test(resolveTokens(rule.decls.background || '', tokens)))
  if (!canvas) throw new Error('expected a solid page canvas background in app.wxss')
  const base = resolveTokens(canvas.decls.background, tokens)
  const gradient = resolveTokens(surfaceFill(appCss, '.page::before'), tokens)
  const stops = /^linear-gradient\(180deg, (#[\da-f]{6}) 0%, (#[\da-f]{6}) \d+%, (#[\da-f]{6}) 100%\)$/i.exec(gradient)
  if (!stops || stops[2] !== base || /\.aurora-bloom-/.test(appCss)) throw new Error('unexpected canvas layers')
  return [['canvas', base], ['top', stops[1]], ['bottom', stops[3]]]
}

// 叠在背景上的一层表面的底色：这个选择器的各条规则按出现顺序层叠，取 background 简写或平涂层的 background-color
function surfaceFill(css, selector) {
  const decls = Object.assign({}, ...parseWxssRules(css)
    .filter((rule) => rule.selectors.includes(selector))
    .map((rule) => rule.decls))
  const fill = fillOf(decls)
  if (!fill) throw new Error(`expected background or background-color on ${selector}`)
  return fill
}

module.exports = {
  contrastGrounds,
  contrastRatio,
  meetsContrast,
  surfaceFill
}
