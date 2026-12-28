// 底部弹层进出。页面数据状态：closed → open → leaving → closed。
// 进场分两拍（先挂上关闭姿态，下一次渲染再打开），CSS transition 才能从中途反向。
// 离场对齐 --duration-exit，到点卸载，不听 transitionend。

const SHEET_EXIT_MS = 200

const CONFIRMATION_PRIVATE_CLEAR = {
  confirmationDateText: '',
  confirmationContent: ''
}

const CONFIRMATION_SHELL_CLEAR = {
  confirmationName: '',
  confirmationTitle: '',
  confirmationActions: [],
  confirmationHasDanger: false
}

const CONFIRMATION_CLEAR = {
  ...CONFIRMATION_SHELL_CLEAR,
  ...CONFIRMATION_PRIVATE_CLEAR
}

function nextRender(fn) {
  if (typeof wx !== 'undefined' && wx && typeof wx.nextTick === 'function') {
    wx.nextTick(fn)
    return
  }
  setTimeout(fn, 0)
}

function createSheetLifecycle({ visibleKey, mountedKey, phaseKey, decorate }) {
  let generation = 0
  let exitTimer = null

  function clearExitTimer() {
    if (exitTimer === null) return
    clearTimeout(exitTimer)
    exitTimer = null
  }

  function commit(page, patch) {
    page.setData(typeof decorate === 'function' ? decorate(page, patch) : patch)
  }

  return {
    isMounted(page) {
      return Boolean(page.data[mountedKey])
    },

    // 页面卸载等调用方需要取消尚未完成的进出，并取得「已经不在树上」的数据。
    dismissPatch() {
      generation += 1
      clearExitTimer()
      return {
        [visibleKey]: false,
        [mountedKey]: false,
        [phaseKey]: 'closed'
      }
    },

    open(page, extra = {}) {
      const ticket = ++generation
      clearExitTimer()
      const patch = { ...extra }
      const mounted = Boolean(page.data[mountedKey])
      const phase = page.data[phaseKey]
      if (mounted && phase === 'leaving') {
        commit(page, { ...patch, [visibleKey]: true, [mountedKey]: true, [phaseKey]: 'open' })
        return
      }
      if (mounted && phase === 'open') {
        commit(page, { ...patch, [visibleKey]: true })
        return
      }
      commit(page, { ...patch, [visibleKey]: true, [mountedKey]: true, [phaseKey]: 'closed' })
      nextRender(() => {
        if (ticket !== generation) return
        if (!page.data[mountedKey] || page.data[phaseKey] !== 'closed') return
        commit(page, { [phaseKey]: 'open' })
      })
    },

    leave(page, onUnmount, extra = {}) {
      if (!page.data[mountedKey]) return
      if (page.data[phaseKey] === 'leaving') return
      const ticket = ++generation
      clearExitTimer()
      commit(page, {
        ...extra,
        [visibleKey]: false,
        [mountedKey]: true,
        [phaseKey]: 'leaving'
      })
      exitTimer = setTimeout(() => {
        exitTimer = null
        if (ticket !== generation) return
        if (page.data[phaseKey] !== 'leaving') return
        commit(page, { [visibleKey]: false, [mountedKey]: false, [phaseKey]: 'closed' })
        if (typeof onUnmount === 'function') onUnmount()
      }, SHEET_EXIT_MS)
    }
  }
}

function readReducedMotionProbe(width) {
  return parseFloat(width) > 0
}

// 微信逻辑层没有 matchMedia。探针宽度在减弱动效下是 1px，computed style 会保留这个用值。
// 页面要放一个 .reduced-motion-probe 节点；结果记在页面上，tabBar 隐藏和恢复据此决定是否播动画。
function probeReducedMotion(page, onChange) {
  if (typeof wx === 'undefined' || !wx || typeof wx.createSelectorQuery !== 'function') return
  wx.createSelectorQuery()
    .select('.reduced-motion-probe')
    .fields({ computedStyle: ['width'] })
    .exec((res) => {
      const width = res && res[0] && res[0].width
      page._reducedMotion = readReducedMotionProbe(width)
      if (typeof onChange === 'function') onChange(page._reducedMotion)
    })
}

function sheetTabBarAnimates(reducedMotion) {
  return !reducedMotion
}

function syncSheetTabBar(page, obscured) {
  const animation = sheetTabBarAnimates(Boolean(page._reducedMotion))
  if (obscured) {
    if (page._sheetTabBarHidden) return
    page._sheetTabBarHidden = true
    if (typeof wx !== 'undefined' && wx && typeof wx.hideTabBar === 'function') {
      wx.hideTabBar({ animation })
    }
    return
  }
  if (!page._sheetTabBarHidden) return
  page._sheetTabBarHidden = false
  if (typeof wx !== 'undefined' && wx && typeof wx.showTabBar === 'function') {
    wx.showTabBar({ animation })
  }
}

// 原生 tabBar 的显隐是整个小程序共用的状态。弹层开着时页面被卸载（reLaunch、redirectTo、热启动换路径）
// 不经过离场，藏起的 tabBar 会一直藏着。tab 页每次显示时调用：本页没有弹层盖着就立即交还，
// 盖着时不动，仍由离场恢复。
function restoreTabBarOnShow(page) {
  if (page && page._sheetTabBarHidden) return
  if (typeof wx !== 'undefined' && wx && typeof wx.showTabBar === 'function') {
    wx.showTabBar({ animation: false })
  }
}

// 从挂载首拍锁住背景，直到最后一个面板卸载。
// 遮挡期间藏起原生 tabBar，还有弹层挂载时留着系统返回拦截（sheetExitGuard）。
function sheetPageDecorator({ mountedKeys }) {
  return function decorate(page, patch) {
    const next = { ...page.data, ...patch }
    const pageObscured = mountedKeys.some((key) => Boolean(next[key]))
    syncSheetTabBar(page, pageObscured)
    return { ...patch, pageObscured, sheetExitGuard: pageObscured }
  }
}

// issue #134：page-container 吃掉系统返回后会自己离场。弹层还在时下一帧重新挂上，避免第二次返回离开页面。
// 把 show 设为 false 时组件会再次触发 beforeleave，用锁挡住这次重入。
function dismissSheetOnSystemBack(page, { dismissTop, isMounted }) {
  if (page._sheetBackLock) return
  page._sheetBackLock = true
  dismissTop()
  const stillMounted = isMounted()
  page.setData({ sheetExitGuard: false })
  if (!stillMounted) {
    page._sheetBackLock = false
    return
  }
  nextRender(() => {
    page._sheetBackLock = false
    if (isMounted()) page.setData({ sheetExitGuard: true })
  })
}

function decideSheetDragRelease(displacement, elapsed, panelHeight, velocity) {
  if (!(displacement > 0)) return 'reset'
  const instantaneousVelocity = Number.isFinite(velocity)
    ? velocity
    : (elapsed > 0 ? displacement / elapsed : 0)
  if (instantaneousVelocity < -0.08) return 'reset'
  const pastDistance = panelHeight > 0 && displacement > panelHeight * 0.25
  const pastSpeed = instantaneousVelocity > 0.11
  return pastDistance || pastSpeed ? 'close' : 'reset'
}

// 统一声明式弹层注册表原语：
// - 按注册顺序派生堆叠遮挡（isCovered）与系统返回优先级（systemBack）；
// - 共用单一页面遮挡装饰器（覆盖注册表内全部 mountedKey），保持 pageObscured、sheetExitGuard 与原生 tabBar 严格同步；
// - 统一 Promise 确认结算、拖拽清理令牌、手势释放/取消与批量离页清理。
function createSheetRegistry({ sheets: definitions, dragClearMapKey = null, onObscuredChange = null }) {
  const entries = definitions.map(entry => ({
    ...entry,
    visibleKey: entry.visibleKey || `${entry.name}Visible`,
    mountedKey: entry.mountedKey || `${entry.name}Mounted`,
    phaseKey: entry.phaseKey || `${entry.name}Phase`,
    dragClearKey: entry.dragClearKey || `${entry.name}DragClear`
  }))

  const decoratePage = sheetPageDecorator({
    mountedKeys: entries.map(entry => entry.mountedKey)
  })
  const decorate = typeof onObscuredChange === 'function'
    ? (page, patch) => {
        const next = decoratePage(page, patch)
        if (next.pageObscured !== page.data.pageObscured) onObscuredChange(page, next)
        return next
      }
    : decoratePage

  const instances = new WeakMap()

  function initialData(names, { includePageGuard = true } = {}) {
    const selected = Array.isArray(names)
      ? entries.filter(entry => names.includes(entry.name))
      : entries
    const data = includePageGuard ? { pageObscured: false, sheetExitGuard: false } : {}
    if (dragClearMapKey) data[dragClearMapKey] = {}
    for (const entry of selected) {
      data[entry.visibleKey] = false
      data[entry.mountedKey] = false
      data[entry.phaseKey] = 'closed'
      if (entry.kind === 'confirmation') Object.assign(data, CONFIRMATION_CLEAR)
      if (dragClearMapKey) {
        data[dragClearMapKey][entry.name] = { token: 0, action: '', sheet: entry.name }
      } else {
        data[entry.dragClearKey] = { token: 0, action: '', sheet: entry.name }
      }
    }
    return data
  }

  function forPage(page) {
    if (instances.has(page)) return instances.get(page)

    const sheets = entries.map(entry => ({
      ...entry,
      customClose: null,
      lifecycle: createSheetLifecycle({
        visibleKey: entry.visibleKey,
        mountedKey: entry.mountedKey,
        phaseKey: entry.phaseKey,
        decorate
      })
    }))
    const find = name => sheets.find(entry => entry.name === name)
    const confirmationEntry = sheets.find(entry => entry.kind === 'confirmation') || null
    let pendingConfirmation = null

    function settleConfirmation(value) {
      const resolve = pendingConfirmation
      pendingConfirmation = null
      if (resolve) resolve(value)
    }

    function finishConfirmation(entry, value, extra = {}) {
      if (!entry || !entry.lifecycle.isMounted(page)) {
        settleConfirmation(value)
        return
      }
      if (page.data[entry.phaseKey] === 'leaving') return
      if (entry.clearPrivateOnLeave) {
        entry.lifecycle.leave(page, () => {
          page.setData(CONFIRMATION_SHELL_CLEAR)
          settleConfirmation(value)
        }, { ...extra, ...CONFIRMATION_PRIVATE_CLEAR })
        return
      }
      entry.lifecycle.leave(page, () => {
        page.setData(CONFIRMATION_CLEAR)
        settleConfirmation(value)
      }, extra)
    }

    function isCoveredEntry(entry) {
      const index = sheets.indexOf(entry)
      return index > 0 && sheets.slice(0, index).some(upper => upper.lifecycle.isMounted(page))
    }

    function closeEntry(entry, extra = {}) {
      if (!entry) return
      if (entry.kind === 'confirmation') return finishConfirmation(entry, null, extra)
      if (typeof entry.customClose === 'function') return entry.customClose(extra)
      const leaveExtra = typeof entry.leaveExtra === 'function' ? entry.leaveExtra(page, extra) : extra
      const onUnmount = entry.clear ? () => page.setData(entry.clear) : undefined
      return entry.lifecycle.leave(page, onUnmount, leaveExtra)
    }

    function dragClearPatch(entry, action) {
      if (dragClearMapKey) {
        const current = page.data[dragClearMapKey]
        return {
          [dragClearMapKey]: {
            ...current,
            [entry.name]: { token: current[entry.name].token + 1, action, sheet: entry.name }
          }
        }
      }
      const current = page.data[entry.dragClearKey]
      return {
        [entry.dragClearKey]: { token: (current ? current.token : 0) + 1, action, sheet: entry.name }
      }
    }

    function dragReleaseEntry(entry, detail) {
      if (!entry || !detail || detail.sheet !== entry.name || page.data[entry.phaseKey] !== 'open') return
      if (isCoveredEntry(entry)) {
        page.setData(dragClearPatch(entry, 'reset'))
        return
      }
      const action = decideSheetDragRelease(detail.displacement, detail.elapsed, detail.panelHeight, detail.velocity)
      const extra = dragClearPatch(entry, action)
      if (action === 'close') closeEntry(entry, extra)
      else page.setData(extra)
    }

    function dragCancelEntry(entry, detail) {
      if (!entry || !detail || detail.sheet !== entry.name || page.data[entry.phaseKey] !== 'open') return
      page.setData(dragClearPatch(entry, 'reset'))
    }

    const controller = {
      open(name, extra = {}) {
        const entry = find(name)
        if (!entry) return
        if (typeof entry.canOpen === 'function' && !entry.canOpen(page)) return
        entry.lifecycle.open(page, extra)
      },
      openConfirmation({ name, title, dateText = '', content, actions }) {
        if (!confirmationEntry) return Promise.resolve(null)
        if (typeof confirmationEntry.canOpen === 'function' && !confirmationEntry.canOpen(page)) {
          return Promise.resolve(null)
        }
        // 离场途中打开另一项确认时，旧询问按取消结束，不留下悬挂的调用。
        settleConfirmation(null)
        return new Promise(resolve => {
          pendingConfirmation = resolve
          confirmationEntry.lifecycle.open(page, {
            confirmationName: name,
            confirmationTitle: title,
            confirmationDateText: dateText,
            confirmationContent: content,
            confirmationActions: actions,
            confirmationHasDanger: Array.isArray(actions) && actions.some(action => action && action.kind === 'danger')
          })
        })
      },
      confirmationAction(id) {
        finishConfirmation(confirmationEntry, id === 'cancel' ? null : id)
      },
      cancelConfirmation() {
        finishConfirmation(confirmationEntry, null)
      },
      isCovered(name) {
        const entry = find(name)
        return Boolean(entry && isCoveredEntry(entry))
      },
      close(name, extra = {}) {
        const entry = find(name)
        if (!entry || isCoveredEntry(entry)) return
        closeEntry(entry, extra)
      },
      dragRelease(detail) {
        dragReleaseEntry(detail && find(detail.sheet), detail)
      },
      dragCancel(detail) {
        dragCancelEntry(detail && find(detail.sheet), detail)
      },
      systemBack() {
        dismissSheetOnSystemBack(page, {
          dismissTop() {
            const entry = sheets.find(sheet => page.data[sheet.mountedKey] && page.data[sheet.phaseKey] !== 'leaving')
            if (entry) closeEntry(entry)
          },
          isMounted: () => sheets.some(entry => entry.lifecycle.isMounted(page))
        })
      },
      dismiss(predicate, { extra = {}, force = false } = {}) {
        const patch = {}
        let dismissedConfirmation = false
        for (const entry of sheets) {
          if (!entry.lifecycle.isMounted(page)) continue
          if (predicate(entry)) {
            if (entry.kind === 'confirmation') dismissedConfirmation = true
            Object.assign(
              patch,
              entry.lifecycle.dismissPatch(),
              entry.kind === 'confirmation' ? CONFIRMATION_CLEAR : entry.clear
            )
          }
        }
        if (Object.keys(patch).length || force) {
          page.setData(decorate(page, { ...patch, ...extra }))
        }
        if (dismissedConfirmation || !confirmationEntry || !confirmationEntry.lifecycle.isMounted(page)) {
          settleConfirmation(null)
        }
      },
      unload(name) {
        const targets = name ? [find(name)].filter(Boolean) : sheets
        for (const entry of targets) {
          entry.lifecycle.dismissPatch()
          if (entry.kind === 'confirmation') settleConfirmation(null)
        }
      },
      sheet(name) {
        const entry = find(name)
        return {
          lifecycle: entry.lifecycle,
          setClose(fn) {
            entry.customClose = fn
          },
          dragRelease(detail) {
            dragReleaseEntry(entry, detail)
          },
          dragCancel(detail) {
            dragCancelEntry(entry, detail)
          },
          unload() {
            controller.unload(name)
          }
        }
      }
    }

    instances.set(page, controller)
    return controller
  }

  return { initialData, forPage }
}

module.exports = {
  createSheetLifecycle,
  createSheetRegistry,
  probeReducedMotion,
  readReducedMotionProbe,
  restoreTabBarOnShow,
  sheetTabBarAnimates
}
