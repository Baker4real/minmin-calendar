const cloud = require('../../utils/cloud')
const roomSession = require('../../utils/room')
const roomRecordsSync = require('../../utils/roomRecordsSync')
const { buildRoomShareCard, canInviteToRoom } = require('../../utils/roomShare')
const roomPresence = require('../../utils/roomPresence')
const roomAccessOutcome = require('../../utils/roomAccessOutcome')
const settingsFlow = require('../../utils/settingsFlow')
const safeArea = require('../../utils/safeArea')
const {
  probeReducedMotion,
  restoreTabBarOnShow
} = require('../../utils/sheetLifecycle')
const { withPageVisibility } = require('../../utils/pageVisibility')
const { confirmationSheet, confirmationSheetData, settingsHelpSheet } = require('../../utils/confirmationSheet')

// 与 pages/index/index.js 共享同一存储键；首页 onShow 重读本偏好
const CALENDAR_DENSITY_STORAGE_KEY = 'calendarDensity'

const SETTINGS_HELP_TOPICS = [
  {
    key: 'room',
    title: '房间与配对',
    paragraphs: [
      '房间是你们两个人共用的日历。把房间码发给对方，对方加入后就能一起看同一份经期和欢乐时光。',
      '解除绑定后，TA 还在房间里时，用房间码加入；房间里只剩你时，房间会归档，记录还在；在绑定页点「我来建房间」恢复。'
    ]
  },
  {
    key: 'records',
    title: '记录经期与欢乐时光',
    paragraphs: [
      '经期有「进行中」「结束日期不详」「已结束」三种状态。',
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
    title: '数据同步与隐私',
    paragraphs: [
      '重新同步房间会重新从云端读取你所在的房间，不会删除任何记录。',
      '导出会包含全部经期和欢乐时光；目前还不能导入恢复。'
    ]
  }
]

// issue #114：首帧只读本机缓存。没有缓存时用中性「读取中…」，云端校验仍是最终依据。
// 必须在页面实例创建时读。写进 data 字面量会在模块求值时只跑一次，同一次进程里的下一次进入仍是那张快照。
function cachedRoomFirstFrame() {
  const roomCode = roomSession.getRoomCode()
  if (settingsFlow.isUsableRoomCode(roomCode)) return { roomCode, roomCodeDisplay: roomCode }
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
    calendarDensity: getSavedCalendarDensity(),
    // 使用说明弹层：closed → open → leaving → closed，与首页弹层同一生命周期（issue #154）
    helpOpen: false,
    helpMounted: false,
    helpPhase: 'closed',
    helpTopics: SETTINGS_HELP_TOPICS,
    helpDragClear: { token: 0, action: '', sheet: 'help' },
    pageObscured: false,
    sheetExitGuard: false,
    exportConfirmation: false,
    ...confirmationSheetData()
  }
}

function openSettingsConfirmation(page, panel, source) {
  // 导出流程还会询问重试分享或复制，只有开始导出的确认使用下载图标。
  const exportConfirmation = source === 'export' && panel.actions.some(action => action.id === 'confirm')
  if (page.data.exportConfirmation !== exportConfirmation) page.setData({ exportConfirmation })
  return confirmationSheet(page).open(panel)
}

Page(withPageVisibility({
  get data() {
    return settingsInitialData()
  },

  async onShow() {
    restoreTabBarOnShow(this)
    this.setData({ calendarDensity: getSavedCalendarDensity() })
    probeReducedMotion(this)
    if (!this.data.roomLoading) await this.resolveRoom(cachedRoomFirstFrame())
  },

  onReady() {
    probeReducedMotion(this)
  },

  onUnload() {
    this._activeExport = null
    confirmationSheet(this).unload()
  },

  // 房间码解析：同步失败或未绑定都停在这张卡上，由重试/去绑定操作接续（issue #79）
  async resolveRoom(firstFrame) {
    suspendInvitation(this, { ...firstFrame, roomLoading: true, roomCodeLoaded: false })
    const commit = beginSettingsLookup(this)
    if (commit(await settingsFlow.readSettingsRoom())) {
      wx.showToast({ title: 'TA 已加入', icon: 'none' })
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
    try {
      wx.setStorageSync(CALENDAR_DENSITY_STORAGE_KEY, density)
    } catch (e) {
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

  onShareAppMessage() {
    return buildRoomShareCard(this.data.roomCode === roomSession.getRoomCode() ? this.data : {})
  },

  // issue #102 / #139：解除绑定在页底危险区；二次确认仍走 leaveRoom，成功后 reLaunch 回绑定页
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
          suspendInvitation(this, { roomLoading: true, roomCodeLoaded: false, roomCode: '', roomCodeDisplay: '正在解除绑定…' })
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
      cloud,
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
    if (displayState && displayState.roomCode === currentRoom) suspendInvitation(this, displayState)
  },

  async clearData() {
    if (this.data.roomLoading || this.data.confirmationMounted) return
    const confirmation = await settingsFlow.confirmResync({
      confirm: panel => openSettingsConfirmation(this, panel, 'resync')
    })
    if (confirmation.kind !== 'confirmed') return confirmation
    suspendInvitation(this, { roomLoading: true, roomCodeLoaded: false, roomCode: '', roomCodeDisplay: '正在重新同步…' })
    const commit = beginSettingsLookup(this)
    const result = await settingsFlow.clearLocalCache({ roomSession })
    commit(result.room)
    return result
  },

  openHelp() {
    settingsHelpSheet(this).open(this)
  },

  closeHelp() {
    if (this.data.confirmationMounted) return
    settingsHelpSheet(this).leave(this)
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
    if (detail && detail.sheet === 'help') {
      if (this.data.confirmationMounted) return this.onSheetDragCancel(detail)
      settingsHelpSheet(this).dragRelease(this, detail)
      return
    }
    confirmationSheet(this).dragRelease(detail)
  },

  onSheetDragCancel(detail) {
    if (detail && detail.sheet === 'help') {
      settingsHelpSheet(this).dragCancel(this, detail)
      return
    }
    confirmationSheet(this).dragCancel(detail)
  },

  // 系统返回先关最上层面板，走同一条离场，不离开设置页。
  onSheetSystemBack() {
    if (this.data.confirmationMounted) {
      confirmationSheet(this).systemBack()
      return
    }
    settingsHelpSheet(this).systemBack(this)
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

function suspendInvitation(page, fields) {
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
  const waiting = canInviteToRoom({ roomStatus: room && room.status, roomCode: display.roomCode })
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
  if (waiting) {
    wx.showShareMenu({ menus: ['shareAppMessage'] })
  } else {
    wx.hideShareMenu()
  }
}

function membershipLabel(status) {
  if (status === 'waiting') return 'TA 还没加入'
  if (status === 'paired') return 'TA 已加入'
  return ''
}

function getSavedCalendarDensity() {
  try {
    const density = wx.getStorageSync(CALENDAR_DENSITY_STORAGE_KEY)
    if (density === 'compact' || density === 'full') return density
  } catch (e) {}
  return 'compact'
}
