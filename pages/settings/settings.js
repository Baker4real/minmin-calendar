const roomSession = require('../../utils/room')
const roomRecordsSync = require('../../utils/roomRecordsSync')
const { isValidRoomCode } = require('../../utils/roomCode')
const { readCalendarDensity, saveCalendarDensity } = require('../../utils/wxPlatform')
const roomPresence = require('../../utils/roomPresence')
const roomAccessOutcome = require('../../utils/roomAccessOutcome')
const settingsFlow = require('../../utils/settingsFlow')
const safeArea = require('../../utils/safeArea')
const {
  probeReducedMotion,
  restoreTabBarOnShow
} = require('../../utils/sheetLifecycle')
const { withPageVisibility } = require('../../utils/pageVisibility')
const { confirmationSheet, settingsHelpSheet, nonHomeSheets, nonHomeSheetData } = require('../../utils/confirmationSheet')

const SETTINGS_HELP_TOPICS = [
  {
    key: 'room',
    title: '云端同步与同步码',
    paragraphs: [
      '同步空间用于保存并在多台设备间同步同一份日历数据。将 6 位同步码复制到另一台设备输入，即可同步同一份经期与欢乐时光打点记录。',
      '解除绑定后，若另一端仍保持连接，可用原同步码重新连接；若没有其他已连接设备，原同步空间会归档保留数据，在启动页点「新建同步空间」即可恢复。'
    ]
  },
  {
    key: 'records',
    title: '记录经期与欢乐时光',
    paragraphs: [
      '经期有「进行中」「结束日期不详」「已结束」三种状态，仅记录日期、经量与症状预设选项。',
      '补记过去的日子分两步：先在日历点选那一天，再点同一天、圆盘或摘要打开详情后补记经期或欢乐时光。',
      '首页底部的快捷新增按钮始终记录今天；有进行中的经期时，点「记结束」填上结束日期。'
    ]
  },
  {
    key: 'calendar',
    title: '预测与日历标记',
    paragraphs: [
      '日历标记的意思，请点首页左上角的「图例」查看。',
      '预测是根据已有记录做的估算，不是医疗建议。'
    ]
  },
  {
    key: 'sync',
    title: '数据同步与备份',
    paragraphs: [
      '重新同步数据会重新从云端核对当前同步空间状态，不会删除任何记录。',
      '导出数据会将全部结构化经期与欢乐时光打点记录复制到剪贴板；目前还不能导入恢复。'
    ]
  }
]

// issue #114：首帧只读本机缓存。没有缓存时用中性「读取中…」，云端校验仍是最终依据。
// 必须在页面实例创建时读。写进 data 字面量会在模块求值时只跑一次，同一次进程里的下一次进入仍是那张快照。
function cachedRoomFirstFrame() {
  const roomCode = roomSession.getRoomCode()
  if (isValidRoomCode(roomCode)) return { roomCode, roomCodeDisplay: roomCode }
  return { roomCode: '', roomCodeDisplay: '读取中…' }
}

function settingsInitialData() {
  return {
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('placeholder'),
    ...cachedRoomFirstFrame(),
    roomLoading: false,
    roomRevision: 0,
    roomCodeLoaded: false,
    roomStatus: '',
    roomMemberLabel: '',
    calendarDensity: readCalendarDensity(),
    // 使用说明弹层与确认面板共用非首页弹层注册表初始键（issue #154 / #360）
    ...nonHomeSheetData(['help', 'confirmation']),
    helpTopics: SETTINGS_HELP_TOPICS,
    exportConfirmation: false
  }
}

function openSettingsConfirmation(page, panel, source) {
  const exportConfirmation = source === 'export' && panel.actions.some(action => action.id === 'confirm')
  if (page.data.exportConfirmation !== exportConfirmation) page.setData({ exportConfirmation })
  return confirmationSheet(page).open(panel)
}

Page(withPageVisibility({
  get data() {
    return settingsInitialData()
  },

  onLoad() {
    wx.hideShareMenu()
  },

  async onShow() {
    wx.hideShareMenu()
    restoreTabBarOnShow(this)
    this.setData({ calendarDensity: readCalendarDensity() })
    probeReducedMotion(this)
    if (!this.data.roomLoading) await this.resolveRoom(cachedRoomFirstFrame())
  },

  onReady() {
    probeReducedMotion(this)
  },

  onUnload() {
    this._activeExport = null
    nonHomeSheets(this).unload()
  },

  // 同步码解析：同步失败或未绑定都停在这张卡上，由重试/去绑定操作接续（issue #79）
  async resolveRoom(firstFrame) {
    suspendRoomStatus(this, { ...firstFrame, roomLoading: true, roomCodeLoaded: false })
    const commit = beginSettingsLookup(this)
    if (commit(await settingsFlow.readSettingsRoom())) {
      wx.showToast({ title: '另一端已连接', icon: 'none' })
    }
  },

  retryRoomResolve() {
    if (this.data.roomLoading) return
    return this.resolveRoom({ roomCode: '', roomCodeDisplay: '读取中…' })
  },

  goBind() { wx.navigateTo({ url: '/pages/bind/bind' }) },

  setCalendarDensity(e) {
    const density = e.currentTarget.dataset.density
    if (density !== 'compact' && density !== 'full') return
    if (density === this.data.calendarDensity) return
    const previousDensity = this.data.calendarDensity
    this.setData({ calendarDensity: density })
    if (!saveCalendarDensity(density)) {
      this.setData({ calendarDensity: previousDensity })
      wx.showToast({ title: '保存失败，请重试', icon: 'none' })
    }
  },

  async copyRoomCode() {
    if (!this.data.roomCode || !matchesCachedRoom(this)) return
    await settingsFlow.copyRoomCode({
      roomCode: this.data.roomCode
    })
  },

  // issue #102 / #139：解除绑定在页底危险区；二次确认仍走 leaveRoom，成功后 reLaunch 回启动首屏
  unbind() {
    const { roomCode, roomStatus, roomLoading, confirmationMounted } = this.data
    if (!roomCode || roomLoading || confirmationMounted) return
    return settingsFlow.leaveRoom({
      roomStatus,
      roomCode,
      notifyOnBind: true,
      confirm: async panel => {
        const action = await openSettingsConfirmation(this, panel, 'unbind')
        if (action === 'confirm') {
          if (this.data.roomLoading || roomCode !== this.data.roomCode || !matchesCachedRoom(this)) return null
          this._activeExport = null
          suspendRoomStatus(this, { roomLoading: true, roomCodeLoaded: false, roomCode: '', roomCodeDisplay: '正在解除绑定…' })
        }
        return action
      },
      onResult: result => {
        if (result.kind === 'success') {
          syncActiveRoom(this, null)
          // bind 非 tab 页，解绑成功后回绑定页只能 reLaunch
          wx.reLaunch({ url: '/pages/bind/bind' })
        } else if (result.kind === 'superseded' || (result.kind === 'failure' && roomSession.getRoomCode() !== roomCode)) {
          showCachedRoom(this)
        } else if (result.kind === 'failure') {
          syncActiveRoom(this, { bound: true, roomCode, status: roomStatus })
          wx.showToast({ title: result.message, icon: 'none' })
        }
      }
    })
  },

  async exportData(e) {
    if (this.data.roomLoading || this.data.confirmationMounted || !matchesCachedRoom(this)) return
    // setData 先改逻辑层，旧画面的排队点击不能替下一间房确认导出。
    if (Number(e?.currentTarget?.dataset?.revision) !== this.data.roomRevision) return
    const roomCode = this.data.roomCode
    const request = {}
    this._activeExport = request
    const result = await settingsFlow.exportRecordsAsJson({
      roomSession,
      isCurrent: () => this._activeExport === request && !this.data.roomLoading,
      confirmBeforeExport: true,
      confirm: panel => {
        // 导出自身修复换房后，点「重试」才会再开确认；此时先让房间卡与新确认一致。
        if (this.data.roomCode !== roomSession.getRoomCode()) showCachedRoom(this)
        return openSettingsConfirmation(this, panel, 'export')
      }
    })
    if (this._activeExport !== request) return
    this._activeExport = null
    if (this.data.roomLoading) return
    const currentRoom = roomSession.getRoomCode()
    if (roomCode !== currentRoom) return showCachedRoom(this)
    const displayState = roomAccessOutcome.buildRoomDisplayStateFromAccessOutcome(result)
    if (displayState && displayState.roomCode === currentRoom) suspendRoomStatus(this, displayState)
  },

  async clearData() {
    if (this.data.roomLoading || this.data.confirmationMounted) return
    const confirmation = await settingsFlow.confirmResync({
      confirm: panel => openSettingsConfirmation(this, panel, 'resync')
    })
    if (confirmation.kind !== 'confirmed') return confirmation
    suspendRoomStatus(this, { roomLoading: true, roomCodeLoaded: false, roomCode: '', roomCodeDisplay: '正在重新同步…' })
    const commit = beginSettingsLookup(this)
    const result = await settingsFlow.clearLocalCache({ roomSession })
    commit(result.room)
    return result
  },

  openHelp() {
    settingsHelpSheet(this).open(this)
  },

  closeHelp() {
    nonHomeSheets(this).close('help')
  },

  onConfirmationAction(e) {
    confirmationSheet(this).action(e.currentTarget.dataset.action)
  },

  onConfirmationMask() {
    confirmationSheet(this).cancel()
  },

  onConfirmationClose() {
    confirmationSheet(this).cancel()
  },

  onSheetDragRelease(detail) {
    nonHomeSheets(this).dragRelease(detail)
  },

  onSheetDragCancel(detail) {
    nonHomeSheets(this).dragCancel(detail)
  },

  // 系统返回先关最上层面板，走同一条离场，不离开设置页。
  onSheetSystemBack() {
    nonHomeSheets(this).systemBack()
  },

  noop() {}
}))

function showCachedRoom(page) {
  const { roomCode } = cachedRoomFirstFrame()
  syncActiveRoom(page, { bound: !!roomCode, roomCode })
}

function matchesCachedRoom(page) {
  if (page.data.roomCode === roomSession.getRoomCode()) return true
  showCachedRoom(page)
  return false
}

function suspendRoomStatus(page, fields) {
  wx.hideShareMenu()
  page.setData({ ...fields, roomStatus: '', roomMemberLabel: '' })
}

function beginSettingsLookup(page) {
  const acceptPairing = roomRecordsSync.beginRoomLookup()
  return room => {
    if (room?.status && !acceptPairing(room.roomCode, room.status)) {
      showCachedRoom(page)
      return false
    }
    syncActiveRoom(page, room)
    return roomPresence.rememberRoomStatus(page.data.roomStatus)
  }
}

function syncActiveRoom(page, room) {
  // 换房或解绑时先核对共享记录的归属，跳转失败也不会留下旧内容和在途读取。
  roomRecordsSync.readCurrentRoom()
  const display = roomAccessOutcome.buildRoomDisplayState(room)
  const waiting = room && room.status === 'waiting' && isValidRoomCode(display.roomCode)
  const roomStatus = waiting ? 'waiting' : room && room.status === 'paired' ? 'paired' : ''
  // roomCodeLoaded：首次解析完成前不出重试/去绑定操作，避免未绑定文案闪出可点入口
  page.setData({
    roomLoading: false,
    roomCodeLoaded: true,
    roomRevision: page.data.roomRevision + 1,
    roomStatus,
    roomMemberLabel: membershipLabel(roomStatus),
    ...display
  })
  wx.hideShareMenu()
}

function membershipLabel(status) {
  if (status === 'waiting') return '单端使用'
  if (status === 'paired') return '已多端同步'
  return ''
}
