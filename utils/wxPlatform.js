const CALENDAR_DENSITY_STORAGE_KEY = 'calendarDensity'
const DEFAULT_CALENDAR_DENSITY = 'compact'

function hasOwn(object, key) {
  return Boolean(object) && Object.prototype.hasOwnProperty.call(object, key)
}

function getWx() {
  if (typeof wx === 'undefined') {
    throw new Error('wx is unavailable outside the WeChat runtime')
  }
  return wx
}

function resolveGlobalWx() {
  return typeof wx === 'undefined' ? null : wx
}

// 惰性读取当前全局 wx（或显式注入的 wx），允许单一默认会话与测试运行时替身安全共存。
function createWxStorage(options = {}) {
  const silent = options.silent === true
  const useInjected = hasOwn(options, 'wx')
  const readWx = () => (useInjected ? options.wx : silent ? resolveGlobalWx() : getWx())

  return {
    get(key) {
      if (silent) {
        try {
          const wxApi = readWx()
          return wxApi && typeof wxApi.getStorageSync === 'function' ? wxApi.getStorageSync(key) || '' : ''
        } catch (error) {
          return ''
        }
      }
      return readWx().getStorageSync(key) || ''
    },
    set(key, value) {
      if (silent) {
        try {
          const wxApi = readWx()
          if (wxApi && typeof wxApi.setStorageSync === 'function') wxApi.setStorageSync(key, value)
        } catch (error) {}
        return
      }
      readWx().setStorageSync(key, value)
    },
    remove(key) {
      if (silent) {
        try {
          const wxApi = readWx()
          if (wxApi && typeof wxApi.removeStorageSync === 'function') wxApi.removeStorageSync(key)
        } catch (error) {}
        return
      }
      readWx().removeStorageSync(key)
    }
  }
}

function readCalendarDensity(storage = createWxStorage({ silent: true })) {
  try {
    const density = storage.get(CALENDAR_DENSITY_STORAGE_KEY)
    return density === 'full' ? 'full' : DEFAULT_CALENDAR_DENSITY
  } catch (error) {
    return DEFAULT_CALENDAR_DENSITY
  }
}

function saveCalendarDensity(density, storage = createWxStorage()) {
  if (density !== 'compact' && density !== 'full') return false
  try {
    storage.set(CALENDAR_DENSITY_STORAGE_KEY, density)
    return true
  } catch (error) {
    return false
  }
}

// 统一剪贴板写入与受守卫的轻提示回调：
// 在原生回调、缺失或同步异常分支里同步触发提示（保留首页防竞态 token 与非阻塞语义），
// 同时返回永不 reject 的 Promise 供 async 流程等待复制结果。
function copyTextToClipboard(options = {}) {
  const { text, successToast, failToast, isActive } = options
  const wxApi = hasOwn(options, 'wx') ? options.wx : resolveGlobalWx()
  const notify = toast => {
    if (!toast) return
    if (typeof isActive === 'function' && !isActive()) return
    if (wxApi && typeof wxApi.showToast === 'function') {
      wxApi.showToast(toast)
    }
  }
  const finishFailure = (error, unavailable = false) => {
    notify(failToast)
    return { ok: false, unavailable, error }
  }
  if (!wxApi || typeof wxApi.setClipboardData !== 'function') {
    return Promise.resolve(finishFailure(new Error('剪贴板不可用'), true))
  }
  return new Promise(resolve => {
    let settled = false
    const finishSuccess = () => {
      if (settled) return
      settled = true
      notify(successToast)
      resolve({ ok: true })
    }
    const finishFail = error => {
      if (settled) return
      settled = true
      resolve(finishFailure(error, false))
    }
    try {
      wxApi.setClipboardData({
        data: String(text == null ? '' : text),
        success: finishSuccess,
        fail: finishFail
      })
    } catch (error) {
      finishFail(error)
    }
  })
}

module.exports = {
  createWxStorage,
  readCalendarDensity,
  saveCalendarDensity,
  copyTextToClipboard
}
