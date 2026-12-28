// WeChat window and safe-area metrics compatibility seam.
// Callers consume normalized geometry instead of repeating platform API fallback branches.
function positiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function readWindowInfo(extract) {
  if (typeof wx === 'undefined' || !wx) return null
  if (typeof wx.getWindowInfo === 'function') {
    try {
      const modern = extract(wx.getWindowInfo())
      if (modern !== null) return modern
    } catch (e) {
      // Fall through to legacy wx.getSystemInfoSync().
    }
  }
  if (typeof wx.getSystemInfoSync === 'function') {
    try {
      const legacy = extract(wx.getSystemInfoSync())
      if (legacy !== null) return legacy
    } catch (e) {
      // Callers apply their own geometry fallback.
    }
  }
  return null
}

function extractSafeBottomInset(info) {
  if (!info || !info.safeArea) return null
  const screenHeight = positiveNumber(info.screenHeight)
  if (screenHeight === null) return null
  if (typeof info.safeArea.bottom !== 'number' || !Number.isFinite(info.safeArea.bottom)) return null
  const inset = screenHeight - info.safeArea.bottom
  return inset > 0 ? Math.round(inset) : 0
}

function extractViewportMetrics(info) {
  const viewportWidth = positiveNumber(info && info.windowWidth)
  const viewportHeight = positiveNumber(info && info.windowHeight)
  if (viewportWidth === null || viewportHeight === null) return null
  return {
    viewportWidth,
    viewportHeight,
    pixelRatio: positiveNumber(info && info.pixelRatio)
  }
}

function getWindowWidth() {
  return readWindowInfo(info => positiveNumber(info && info.windowWidth))
}

function getWindowHeight() {
  return readWindowInfo(info => positiveNumber(info && info.windowHeight))
}

function getStatusBarHeight() {
  return readWindowInfo(info => positiveNumber(info && info.statusBarHeight))
}

function getSafeBottomInset() {
  return readWindowInfo(extractSafeBottomInset)
}

function getViewportMetrics() {
  if (typeof wx === 'undefined' || !wx) return null
  let modern = null
  if (typeof wx.getWindowInfo === 'function') {
    try {
      modern = extractViewportMetrics(wx.getWindowInfo())
    } catch (e) {
      modern = null
    }
  }
  if (modern && modern.pixelRatio !== null) return modern
  let legacyInfo = null
  if (typeof wx.getSystemInfoSync === 'function') {
    try {
      legacyInfo = wx.getSystemInfoSync()
    } catch (e) {
      legacyInfo = null
    }
  }
  if (modern) {
    return {
      ...modern,
      pixelRatio: positiveNumber(legacyInfo && legacyInfo.pixelRatio)
    }
  }
  return extractViewportMetrics(legacyInfo)
}

module.exports = {
  getWindowWidth,
  getWindowHeight,
  getStatusBarHeight,
  getSafeBottomInset,
  getViewportMetrics
}
