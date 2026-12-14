const util = require('../../utils/util')
const roomSession = require('../../utils/room')
const { buildRoomShareCard, canInviteToRoom } = require('../../utils/roomShare')
const roomPresence = require('../../utils/roomPresence')
const settingsFlow = require('../../utils/settingsFlow')
const cloud = require('../../utils/cloud')
const roomRecordsSync = require('../../utils/roomRecordsSync')
const safeArea = require('../../utils/safeArea')
const { getWindowWidth } = require('../../utils/wxWindow')
const { withPageVisibility } = require('../../utils/pageVisibility')
const { confirmationSheet, confirmationSheetData } = require('../../utils/confirmationSheet')
const { probeReducedMotion } = require('../../utils/sheetLifecycle')

const ROOM_CODE_LENGTH = 6
// 原生 cursor-spacing 接收 px。提交行、输入下间距和键盘上留白共 140rpx。
const JOIN_ACTION_SPACE_RPX = 140
const ROOM_CODE_PLACEHOLDER = '输入\xA06\xA0位码'
const ROOM_CODE_INPUT_ARIA_LABEL = '输入\xA06\xA0位房间码'
const ROOM_CODE_REQUIRED_TEXT = '请输入\xA06\xA0位房间码'
const OPENING_CALENDAR_HINT_DELAY = 800

function normalizeRoomCode(value) {
  return String(value || '').replace(/\s/g, '').toUpperCase()
}

function inviteCodeFromLaunchQuery(options) {
  const raw = options && options.roomCode
  if (typeof raw !== 'string') return ''
  const code = normalizeRoomCode(raw)
  return code.length === ROOM_CODE_LENGTH ? code : ''
}

async function restoredRoomNotice() {
  try {
    const client = cloud.createRoomDataClient()
    const [periods, memories] = await Promise.all([
      client.list('periods'),
      client.list('memories')
    ])
    if (!periods || periods.kind !== 'success' || !memories || memories.kind !== 'success') return ''
    const count = (periods.data || []).length + (memories.data || []).length
    if (count <= 0) return ''
    return `已恢复原来的房间和 ${util.formatQuantity(count, '条')}记录`
  } catch (error) {
    return ''
  }
}

function consumeRoomLeaveOutcome(page) {
  const outcome = settingsFlow.consumeRoomLeaveOutcome()
  if (outcome) page.setData({ leaveRecoveryNotice: outcome.recoveryText })
}

Page(withPageVisibility({
  data: {
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('placeholder'),
    tab: '',
    bound: false,
    roomCode: '',
    roomStatus: '',
    joinCode: '',
    joinActionSpace: Math.ceil(JOIN_ACTION_SPACE_RPX * (getWindowWidth() || 375) / 750),
    roomCodePlaceholder: ROOM_CODE_PLACEHOLDER,
    roomCodeInputAriaLabel: ROOM_CODE_INPUT_ARIA_LABEL,
    roomCodeRequiredText: ROOM_CODE_REQUIRED_TEXT,
    codeFocused: false,
    keyboardHeight: 0,
    loading: false,
    unbinding: false,
    errorMsg: '',
    needUnbind: false,
    checkFailed: false,
    checkingRoom: false,
    justCreated: false,
    restoredNotice: '',
    leaveRecoveryNotice: '',
    homeJumpFailed: false,
    // issue #115/#220：第一次校验结果前只留品牌心；慢校验 800ms 后追加打开提示
    verifying: true,
    revealed: false,
    openingCalendarHint: false,
    ...confirmationSheetData()
  },

  onLoad(options) {
    this.pendingInviteCode = inviteCodeFromLaunchQuery(options)
  },

  onReady() {
    probeReducedMotion(this)
  },

  onHide() {
    if (this.data.codeFocused) this.onCodeBlur()
  },

  onUnload() {
    confirmationSheet(this).unload()
  },

  onShow() {
    consumeRoomLeaveOutcome(this)
    const returningFromShare = this.inviteSharePending === true
    this.inviteSharePending = false
    return this.checkRoom({ returningFromShare })
  },

  async checkRoom(options = {}) {
    if (this.data.checkingRoom || this.data.loading || this.data.unbinding) return
    this.setData({ checkingRoom: true })
    const returningFromShare = options.returningFromShare === true
    const firstCheck = this.data.verifying
    if (firstCheck && !this._openingCalendarHintTimer && !this.data.openingCalendarHint) {
      this._openingCalendarHintTimer = setTimeout(() => {
        this._openingCalendarHintTimer = null
        if (this.data.verifying) this.setData({ openingCalendarHint: true })
      }, OPENING_CALENDAR_HINT_DELAY)
    }
    const cachedRoom = roomSession.getRoomCode()
    const checking = roomSession.getVerifiedActiveRoom()
    const confirmLaunch = cachedRoom && roomRecordsSync.beginLaunchCheck({ preload: firstCheck })
    const room = await checking
    if (this._openingCalendarHintTimer) {
      clearTimeout(this._openingCalendarHintTimer)
      this._openingCalendarHintTimer = null
    }
    if (cachedRoom && firstCheck && !room.bound) roomRecordsSync.discard()
    const inviteCode = this.pendingInviteCode || ''
    this.pendingInviteCode = ''
    if (room.bound) {
      const accepted = confirmLaunch && confirmLaunch(room)
      // 同房已重新等候，撤销上一次加入留下的欢迎。邀请仍要等列表确认。
      if (accepted && room.status === 'waiting' && roomPresence.isPartnerWelcomePending()) {
        roomPresence.rememberRoomStatus('waiting')
      }
      // issue #102：已绑定冷启动直达首页，不再停在绑定页多点一次「进入应用」
      // 分享返回不自动跳走；原房间仍在等待时才保留邀请与恢复提示。
      const justCreated = returningFromShare && this.data.justCreated &&
        this.data.roomCode === room.roomCode && room.status === 'waiting'
      this.setData({
        bound: true, roomCode: room.roomCode, roomStatus: room.status || '',
        justCreated, restoredNotice: justCreated ? this.data.restoredNotice : '',
        errorMsg: '', needUnbind: false, checkingRoom: false, checkFailed: false,
        homeJumpFailed: false, leaveRecoveryNotice: '', verifying: false, openingCalendarHint: false
      })
      if (!returningFromShare) this.goHome()
      return
    }

    const data = {
      bound: false,
      roomCode: '',
      roomStatus: '',
      errorMsg: room.errorMsg || '',
      needUnbind: false,
      justCreated: false,
      restoredNotice: '',
      homeJumpFailed: false,
      // 校验失败（网络/云端异常）时给出可点重试；未绑定没有错误文案，不出重试
      checkFailed: Boolean(room.errorMsg),
      checkingRoom: false,
      verifying: false,
      revealed: true,
      openingCalendarHint: false
    }
    if (inviteCode) {
      data.tab = 'join'
      data.joinCode = inviteCode
    }
    this.setData(data)
  },

  // issue #102：校验失败的可点重试——重跑 onShow 同款校验，停留在本页，不导向重新绑定
  retryCheck() {
    return this.checkRoom()
  },

  switchTab(e) {
    if (this.data.loading || this.data.unbinding) return
    const tab = e.currentTarget.dataset.tab
    if (tab !== 'join' && this.data.codeFocused) this.onCodeBlur()
    this.setData({ tab, errorMsg: '', needUnbind: false })
  },

  onCodeInput(e) {
    if (this.data.loading || this.data.unbinding) return
    this.setData({ joinCode: normalizeRoomCode(e.detail.value), errorMsg: '', needUnbind: false })
  },

  onCodeFocus(e) {
    if (this.data.tab !== 'join') return
    this.setData({ codeFocused: true, keyboardHeight: e.detail?.height || 0 })
  },

  onCodeKeyboardHeightChange(e) {
    if (this.data.codeFocused) this.setData({ keyboardHeight: e.detail.height })
  },

  onCodeBlur() {
    this.setData({ codeFocused: false, keyboardHeight: 0 })
  },

  async createRoom() {
    if (this.data.loading || this.data.checkingRoom || this.data.bound || this.data.unbinding) return
    this.setData({ loading: true, errorMsg: '', checkFailed: false, needUnbind: false })
    const res = await roomSession.createRoom()
    if (res.code === 0) {
      // 创建也可能返回已有房间。只有确认仍在等待时才显示建房邀请卡。
      const roomStatus = roomPresence.acceptedPairingStatus(res.room.status)
      const justCreated = canInviteToRoom({ roomStatus, roomCode: res.roomCode })
      this.setData({ bound: true, roomCode: res.roomCode, roomStatus, needUnbind: false, justCreated, leaveRecoveryNotice: '', loading: false })
      if (roomStatus === 'paired') return this.goHome()
      if (!justCreated) return
      roomPresence.rememberRoomStatus(roomStatus)
      wx.vibrateShort({ type: 'light' })
      const restoredNotice = await restoredRoomNotice()
      if (restoredNotice && this.data.justCreated && this.data.roomCode === res.roomCode) {
        this.setData({ restoredNotice })
      }
    } else {
      this.setData({ errorMsg: res.msg, needUnbind: res.reason === 'already-in-other-room', loading: false })
    }
  },

  async joinRoom() {
    if (this.data.loading || this.data.checkingRoom || this.data.bound || this.data.unbinding) return
    const code = normalizeRoomCode(this.data.joinCode)
    if (code.length !== 6) return
    this.setData({ loading: true, errorMsg: '', checkFailed: false, needUnbind: false })
    const res = await roomSession.joinRoom(code)
    if (res.code === 0) {
      this.setData({ bound: true, roomCode: res.roomCode, roomStatus: 'paired', needUnbind: false, leaveRecoveryNotice: '', loading: false })
      this.goHome()
    } else {
      this.setData({ errorMsg: res.msg, needUnbind: res.reason === 'already-in-other-room', loading: false })
    }
  },

  async copyRoomCode() {
    await settingsFlow.copyRoomCode({
      roomCode: this.data.roomCode
    })
  },

  // issue #140 / #218：静态邀请图不含页面内容；只有等待中的有效 Room 在路径里带房间码
  onShareAppMessage() {
    // R8：分享返回后的那次 onShow 仍校验房间，但保留建房卡，不自动离开；下一次显示恢复正常。
    if (this.data.checkingRoom || !this.data.justCreated || !canInviteToRoom(this.data)) return buildRoomShareCard()
    this.inviteSharePending = true
    return buildRoomShareCard(this.data)
  },

  goHome() {
    wx.switchTab({
      url: '/pages/index/index',
      fail: () => {
        roomRecordsSync.cancelLaunchHandoff()
        // 跳转失败时停留在已绑定卡，竖起旗标让「进入应用」成为用户可见的最小兜底
        this.setData({ bound: true, homeJumpFailed: true, revealed: true, verifying: false })
      }
    })
  },

  async unbind() {
    if (this.data.loading || this.data.checkingRoom || this.data.confirmationMounted || this.data.unbinding) return
    try {
      return await settingsFlow.leaveRoom({
        // This recovery entry never reuses Settings' pairing answer.
        roomStatus: '',
        roomCode: this.data.roomCode || roomSession.getRoomCode(),
        confirm: async panel => {
          const action = await confirmationSheet(this).open(panel)
          if (action === 'confirm') {
            if (this.data.loading || this.data.checkingRoom || this.data.unbinding) return null
            this.setData({ unbinding: true })
          }
          return action
        },
        onResult: result => {
          if (result.kind === 'success') {
            this.setData({ unbinding: false, bound: false, roomCode: '', roomStatus: '', joinCode: '', errorMsg: '', needUnbind: false })
            consumeRoomLeaveOutcome(this)
          } else if (result.kind === 'failure') {
            this.setData({ unbinding: false, errorMsg: result.message })
          } else if (this.data.unbinding) {
            this.setData({ unbinding: false })
          }
        }
      })
    } finally {
      if (this.data.unbinding) this.setData({ unbinding: false })
    }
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
    confirmationSheet(this).dragRelease(detail)
  },

  onSheetDragCancel(detail) {
    confirmationSheet(this).dragCancel(detail)
  },

  onSheetSystemBack() {
    confirmationSheet(this).systemBack()
  },

  noop() {}
}))
