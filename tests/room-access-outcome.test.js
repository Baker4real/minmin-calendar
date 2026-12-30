const assert = require('node:assert/strict')
const test = require('node:test')

const roomAccess = require('../utils/roomAccessOutcome')

test('buildRoomRepairAction maps repaired membership to retry and rebind actions', () => {
  assert.deepEqual(roomAccess.buildRoomRepairAction({
    kind: 'room-repair',
    repair: { kind: 'success', bound: true, roomCode: 'ROOM01' }
  }), {
    kind: 'room-repair',
    action: 'retry',
    message: '已重新连上同步空间，再试一次',
    roomCode: 'ROOM01'
  })

  assert.deepEqual(roomAccess.buildRoomRepairAction({
    kind: 'room-repair',
    roomCode: 'STALE1',
    repair: { kind: 'success', bound: false, roomCode: '' }
  }), {
    kind: 'room-repair',
    action: 'rebind',
    message: '当前设备已不在该同步空间中，记录没有删除。请重新连接或新建同步空间后再继续',
    roomCode: 'STALE1'
  })

  const errors = []
  const originalError = console.error
  console.error = (...args) => {
    errors.push(args.map(item => String(item)).join(' '))
  }
  try {
    assert.deepEqual(roomAccess.buildRoomRepairAction({
      kind: 'room-repair',
      repair: { kind: 'retryable-failure', message: '云函数超时' }
    }, { rebindMessage: '同步状态已变化，请重新绑定' }), {
      kind: 'room-repair',
      action: 'repair-retry',
      message: '网络不太稳定，请重试',
      roomCode: ''
    })
    assert.match(errors.join('\n'), /云函数超时/)
  } finally {
    console.error = originalError
  }
})

test('presentUserFailure keeps legacy cloud error classification and neutral sync copy stable', () => {
  assert.equal(typeof roomAccess.presentUserFailure, 'function')
  const errors = []
  const originalError = console.error
  console.error = (...args) => {
    errors.push(args.map(item => String(item)).join(' '))
  }
  try {
    assert.equal(
      roomAccess.presentUserFailure('云数据库查询超时 (15000ms)'),
      '网络不太稳定，请重试'
    )
    assert.equal(
      roomAccess.presentUserFailure('同步房间状态失败：network down'),
      '网络不太稳定，请重试'
    )
    assert.equal(
      roomAccess.presentUserFailure('同步状态获取失败：network down'),
      '网络不太稳定，请重试'
    )
    for (const message of ['无权访问该房间', '未加入任何房间', '未加入该房间', '房间不存在']) {
      assert.equal(
        roomAccess.presentUserFailure(message),
        '当前设备已不在该同步空间中，记录没有删除。请重新连接或新建同步空间后再继续'
      )
    }
    for (const copy of [
      '同步状态已变化，请重新绑定',
      '同步状态已更新，请重试',
      '当前设备已不在该同步空间中，记录没有删除。请重新连接或新建同步空间后再继续',
      '已重新连上同步空间，再试一次'
    ]) {
      assert.equal(roomAccess.presentUserFailure(copy), copy)
    }
    assert.equal(
      roomAccess.presentUserFailure('记录不存在或无权修改'),
      '这条记录已经不在了，请返回列表查看'
    )
    assert.equal(
      roomAccess.presentUserFailure('加入失败：disk full'),
      '这次没有完成，请重试'
    )
    assert.equal(
      roomAccess.presentUserFailure('你已加入其他房间，请先解除绑定后再创建新房间'),
      '当前设备已连接其他同步空间，请先解除绑定后再新建'
    )
    assert.equal(
      roomAccess.presentUserFailure('房间不存在，请检查房间码'),
      '同步空间不存在，请检查同步码'
    )
    assert.equal(
      roomAccess.presentUserFailure('这是你自己的房间'),
      '不能重复加入当前设备所在的同步空间'
    )
    assert.equal(
      roomAccess.presentUserFailure('房间已满'),
      '该同步空间已达到两台设备上限'
    )
    assert.equal(
      roomAccess.presentUserFailure('房间码生成失败，请重试'),
      '同步码生成失败，请重试'
    )
    assert.equal(roomAccess.presentUserFailure('参数错误'), '参数错误')
    assert.equal(roomAccess.presentUserFailure('服务器忙'), '服务器忙')
    assert.match(errors.join('\n'), /云数据库查询超时 \(15000ms\)/)
    assert.match(errors.join('\n'), /network down/)
    assert.doesNotMatch(errors.join('\n'), /参数错误/)
    assert.doesNotMatch(errors.join('\n'), /请先解除绑定/)
  } finally {
    console.error = originalError
  }
})

test('presentRoomAccessFailure emits neutral multi-device sync copy without shared-room wording', () => {
  const outcomes = [
    { kind: 'no-room' },
    { kind: 'room-repair', repair: { kind: 'success', bound: false, roomCode: '' } },
    { kind: 'room-repair', repair: { kind: 'success', bound: true, roomCode: 'ROOM01' } },
    { kind: 'room-repair', repair: { kind: 'retryable-failure', message: 'network down' } }
  ]
  for (const operation of ['home', 'list', 'save', 'delete', 'export']) {
    for (const outcome of outcomes) {
      const presentation = roomAccess.presentRoomAccessFailure(outcome, operation)
      const userCopy = `${presentation.title}\n${presentation.content}\n${presentation.actionText}`
      assert.doesNotMatch(userCopy, /共享房间|对方|TA|房间/, `${operation} ${outcome.kind}: ${userCopy}`)
    }
  }
  const homeNoRoom = roomAccess.presentRoomAccessFailure({ kind: 'no-room' }, 'home')
  assert.equal(homeNoRoom.title, '还没连接同步空间')
  assert.equal(homeNoRoom.content, '需要先新建同步空间或输入同步码\n即可开始记录与同步日历')
})

// Room failure presentation is covered through real pages in room-failure-presentation.test.js.

test('presentRoomAccessFailure maps delete-not-applied symmetrically with save-not-applied', () => {
  assert.deepEqual(
    roomAccess.presentRoomAccessFailure({ kind: 'delete-not-applied' }, 'delete'),
    {
      mode: 'acknowledge',
      title: '删除失败',
      content: '没有删除成功，请重试',
      action: 'refresh-check',
      result: {
        kind: 'retryable-failure',
        action: 'refresh-check',
        message: '没有删除成功，请重试'
      }
    }
  )
  assert.equal(roomAccess.presentUserFailure('没有删除成功，请重试'), '没有删除成功，请重试')
})

test('buildRoomDisplayState maps active room and repair results for settings', () => {
  assert.deepEqual(roomAccess.buildRoomDisplayState({
    kind: 'success',
    bound: true,
    roomCode: 'ROOM01'
  }), {
    roomCode: 'ROOM01',
    roomCodeDisplay: 'ROOM01'
  })

  assert.deepEqual(roomAccess.buildRoomDisplayState({
    kind: 'retryable-failure',
    errorMsg: '同步失败'
  }), {
    roomCode: '',
    roomCodeDisplay: '同步失败，请重试'
  })

  assert.deepEqual(roomAccess.buildRoomDisplayState({
    kind: 'success',
    bound: false,
    roomCode: ''
  }), {
    roomCode: '',
    roomCodeDisplay: '未绑定'
  })
})

test('buildRoomDisplayStateFromAccessOutcome maps export outcomes that should resync settings display', () => {
  assert.deepEqual(roomAccess.buildRoomDisplayStateFromAccessOutcome({
    kind: 'room-repair',
    roomCode: 'STALE1',
    repair: {
      kind: 'success',
      bound: true,
      roomCode: 'ROOM02'
    }
  }), {
    roomCode: 'ROOM02',
    roomCodeDisplay: 'ROOM02'
  })

  assert.deepEqual(roomAccess.buildRoomDisplayStateFromAccessOutcome({
    kind: 'room-repair',
    roomCode: 'STALE1',
    repair: {
      kind: 'success',
      bound: false,
      roomCode: ''
    }
  }), {
    roomCode: '',
    roomCodeDisplay: '未绑定'
  })

  assert.deepEqual(roomAccess.buildRoomDisplayStateFromAccessOutcome({ kind: 'no-room' }), {
    roomCode: '',
    roomCodeDisplay: '未绑定'
  })

  assert.equal(roomAccess.buildRoomDisplayStateFromAccessOutcome({
    kind: 'room-repair',
    roomCode: 'STALE1',
    repair: {
      kind: 'retryable-failure',
      message: '同步失败'
    }
  }), null)
})

// Stale room classification
test('isStaleRoomFailure recognizes structured room access failures', () => {
  assert.equal(roomAccess.isStaleRoomFailure({
    code: -1,
    errorCode: 'ROOM_ACCESS_DENIED',
    msg: '无权访问该房间'
  }), true)
  assert.equal(roomAccess.isStaleRoomFailure({
    code: -1,
    errorCode: 'ROOM_NOT_FOUND',
    msg: '房间不存在'
  }), true)
  assert.equal(roomAccess.isStaleRoomFailure({
    code: -1,
    errorCode: 'NO_ACTIVE_ROOM',
    msg: '当前没有绑定房间'
  }), true)
})

test('isStaleRoomFailure lets structured non-room errors override legacy message matching', () => {
  assert.equal(roomAccess.isStaleRoomFailure({
    code: -1,
    errorCode: 'VALIDATION_ERROR',
    msg: '备注里不能填写“无权访问该房间”'
  }), false)
})

test('isStaleRoomFailure still supports legacy room access messages without an errorCode', () => {
  assert.equal(roomAccess.isStaleRoomFailure({ code: -1, msg: '无权访问该房间' }), true)
  assert.equal(roomAccess.isStaleRoomFailure({ code: -1, msg: '房间不存在' }), true)
  assert.equal(roomAccess.isStaleRoomFailure({ code: -1, msg: '不支持的字段: 无权访问该房间' }), false)
  assert.equal(roomAccess.isStaleRoomFailure({ code: -1, msg: '普通业务失败' }), false)
})

test('shouldClearCachedRoom centralizes getMyRoom stale-cache decisions', () => {
  assert.equal(roomAccess.shouldClearCachedRoom({ code: 1, msg: '未加入任何房间' }, ''), true)
  assert.equal(roomAccess.shouldClearCachedRoom({ code: 0, room: null }, ''), true)
  assert.equal(roomAccess.shouldClearCachedRoom({
    code: -1,
    errorCode: 'ROOM_ACCESS_DENIED',
    msg: '无权访问该房间'
  }, ''), true)
  assert.equal(roomAccess.shouldClearCachedRoom({
    code: -1,
    errorCode: 'VALIDATION_ERROR',
    msg: '备注里不能填写“无权访问该房间”'
  }, ''), false)
  assert.equal(roomAccess.shouldClearCachedRoom({
    code: 1,
    errorCode: 'VALIDATION_ERROR',
    msg: '临时业务失败'
  }, ''), false)
})

test('isMissingRecordFailure classifies structured, raw and translated missing-record failures without logging', () => {
  const errors = []
  const originalError = console.error
  console.error = (...args) => errors.push(args.join(' '))
  try {
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'business-failure',
      errorCode: 'RECORD_NOT_FOUND',
      message: 'missing'
    }), true)
    assert.equal(roomAccess.isMissingRecordFailure({
      code: -1,
      errorCode: 'RECORD_NOT_FOUND',
      msg: 'missing'
    }), true)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'business-failure',
      errorCode: 'VALIDATION_ERROR',
      message: '备注里包含“记录不存在”'
    }), false)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'business-failure',
      message: '记录不存在'
    }), true)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'business-failure',
      message: '记录不存在或无权删除'
    }), true)
    assert.equal(roomAccess.isMissingRecordFailure({
      code: -1,
      msg: '记录不存在或无权修改'
    }), true)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'business-failure',
      message: '这条记录已经不在了，请返回列表查看'
    }), true)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'retryable-failure',
      message: '记录不存在'
    }), false)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'success',
      message: '记录不存在'
    }), false)
    assert.equal(roomAccess.isMissingRecordFailure({
      kind: 'business-failure',
      message: '参数错误'
    }), false)
    assert.equal(roomAccess.isMissingRecordFailure(null), false)
    assert.equal(roomAccess.isMissingRecordFailure({}), false)
    assert.deepEqual(errors, [])
  } finally {
    console.error = originalError
  }
})

test('presentRoomAccessFailure maps structured RECORD_NOT_FOUND to canonical missing-record copy even when server copy changes, while keeping legacy fallback', () => {
  const reworded = roomAccess.presentRoomAccessFailure({
    kind: 'business-failure',
    errorCode: 'RECORD_NOT_FOUND',
    message: '目标已被同伴移走'
  }, 'delete')
  assert.deepEqual(reworded, {
    mode: 'toast',
    title: '删除失败',
    content: '这条记录已经不在了，请返回列表查看',
    action: 'none',
    actionText: '',
    result: {
      kind: 'business-failure',
      errorCode: 'RECORD_NOT_FOUND',
      message: '这条记录已经不在了，请返回列表查看'
    }
  })
  assert.equal(roomAccess.isMissingRecordFailure(reworded.result), true)

  const opaque = roomAccess.presentRoomAccessFailure({
    kind: 'business-failure',
    errorCode: 'RECORD_NOT_FOUND',
    message: '这次没有完成，请重试'
  }, 'save')
  assert.equal(opaque.content, '这条记录已经不在了，请返回列表查看')
  assert.equal(opaque.result.errorCode, 'RECORD_NOT_FOUND')
  assert.equal(roomAccess.isMissingRecordFailure(opaque.result), true)

  const legacy = roomAccess.presentRoomAccessFailure({
    kind: 'business-failure',
    message: '记录不存在或无权删除'
  }, 'delete')
  assert.equal(legacy.content, '这条记录已经不在了，请返回列表查看')
  assert.equal(roomAccess.isMissingRecordFailure(legacy.result), true)

  const validation = roomAccess.presentRoomAccessFailure({
    kind: 'business-failure',
    errorCode: 'VALIDATION_ERROR',
    message: '参数错误'
  }, 'save')
  assert.equal(validation.content, '参数错误')
  assert.equal(roomAccess.isMissingRecordFailure(validation.result), false)
})
