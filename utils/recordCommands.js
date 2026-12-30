/**
 * Record-edit sessions own form state, drafts and mutation coordination.
 * Failure presentation belongs to roomAccessOutcome and is executed by wxPrompts.
 */
const cloud = require('./cloud')
const util = require('./util')
const cycle = require('./cycle')
const periodCoverage = require('./periodCoverage')
const recordPresentation = require('./recordPresentation')
const recordDraft = require('./recordDraft')
const recordEditRoute = require('./recordEditRoute')
const recordPageSync = require('./recordPageSync')
const roomAccessOutcome = require('./roomAccessOutcome')
const room = require('./room')
const { createRoomResolver } = require('./roomResolver')
const roomRecordsSync = require('./roomRecordsSync')
const wxPrompts = require('./wxPrompts')
const safeArea = require('./safeArea')
const { confirmationSheet, confirmationSheetData, nonHomeSheets } = require('./confirmationSheet')
const { datePickerSheet, datePickerSheetData } = require('./datePickerSheet')
const { probeReducedMotion } = require('./sheetLifecycle')
const { withPageVisibility } = require('./pageVisibility')

const MEMORY_COUNT_MIN = 1
const MEMORY_COUNT_MAX = 9

function normalizeMemoryCount(value) {
  const numeric = Number(value)
  if (!Number.isInteger(numeric) || numeric < MEMORY_COUNT_MIN || numeric > MEMORY_COUNT_MAX) {
    return MEMORY_COUNT_MIN
  }
  return numeric
}

// 编辑页字段错误：提交校验失败时滚动到顶栏下方的首个报错字段；编辑期间只重查已显错误，不提前报新错。
function scrollToFirstFieldError(fieldErrors, fieldOrder, navBarHeight = safeArea.getNavBarHeight()) {
  const first = fieldOrder.find(field => fieldErrors && fieldErrors[field])
  if (first) {
    wx.pageScrollTo({ selector: `#field-${first}`, offsetTop: -navBarHeight, duration: 0 })
  }
}

function retainShownFieldErrors(fieldErrors, currentErrors) {
  const current = currentErrors || {}
  const next = {}
  Object.keys(fieldErrors || {}).forEach(field => {
    if (current[field]) next[field] = current[field]
  })
  return next
}

const EDIT_KINDS = {
  period: {
    collection: 'periods',
    pageTitle(state, intent) {
      if (intent === 'complete') return '记结束'
      if (state.isEdit) return '编辑经期'
      return state.startDate < state.maxDate ? '补记经期' : '记经期'
    },
    dateField: 'startDate',
    draftFields: ['startDate', 'endDate', 'status', 'flow', 'symptoms'],
    fieldOrder: ['startDate', 'endDate'],
    parseRoute: recordEditRoute.parsePeriodEditOptions,
    normalizeForm(form) {
      const status = periodCoverage.getPeriodStatus(form)
      return { ...form, status, endDate: status === 'known-end' ? form.endDate : '' }
    },
    changeField(state, field, value, today) {
      const update = { [field]: value }
      if (field === 'status') {
        if (!cycle.isPeriodStatus(value) || value === state.status) return null
        // 只有完成进行中记录才把空结束日默认为今天；其他切换保持为空。
        if (value === 'known-end' && !state.endDate && state.status === 'ongoing'
          && (!state.startDate || today >= state.startDate)) update.endDate = today
      } else if (field === 'flow') {
        update.flow = state.flow === value ? '' : value
      } else if (field === 'symptoms') {
        update.symptoms = state.symptoms.includes(value)
          ? state.symptoms.filter(symptom => symptom !== value)
          : [...state.symptoms, value]
      }
      return update
    },
    validate({ startDate, endDate, status }, today) {
      const errors = {}
      if (!startDate) errors.startDate = '请选择开始日期'
      else if (!util.isValidDateString(startDate)) errors.startDate = '请选择有效的开始日期'
      else if (startDate > today) errors.startDate = '开始日期不能晚于今天'
      if (status === 'known-end') {
        if (!endDate) errors.endDate = '请选择结束日期；还没结束可以选「进行中」'
        else if (!util.isValidDateString(endDate)) errors.endDate = '请选择有效的结束日期'
        else if (!errors.startDate && startDate > endDate) errors.endDate = '结束日期不能早于开始'
        else if (endDate > today) errors.endDate = '结束日期不能晚于今天'
      }
      return Object.keys(errors).length ? errors : null
    },
    buildPayload: cycle.buildPeriodPayload,
    describeForm(state, today, periods) {
      const summary = cycle.describeKnownPeriodLength({
        startDate: state.startDate,
        endDate: state.status === 'known-end' ? state.endDate : '',
        periods
      })
      const owner = state.isEdit ? null : periodCoverage.getPeriodOnDate(periods, state.startDate, today)
      return {
        startDateLabel: util.formatDisplayDate(state.startDate, { today }),
        startDateOwnerText: owner
          ? `这一天已在 ${util.formatDisplayDate(owner.record.startDate, { today })} 开始的那次经期里`
          : '',
        endDateLabel: util.formatDisplayDate(state.endDate, { today }),
        selectedSymptoms: Object.fromEntries(state.symptoms.map(value => [value, true])),
        statusHint: cycle.periodStatusHint(state.status),
        periodDayCountText: summary.text,
        periodLengthHint: summary.hint
      }
    },
    overlapOwner: periodCoverage.getPeriodOnDate,
    successTitle: '保存成功',
    successIcon: 'none',
    mergedTitle: '已打开进行中的经期',
    mergedContent: '当前同步空间已有一条进行中的经期，已为你打开它',
    confirmName: '删除经期确认',
    confirmTitle: '删除这条经期？',
    confirmDate(state, today) {
      if (state.status === 'known-end' && state.endDate && state.endDate !== state.startDate) {
        return util.formatDisplayDateRange(state.startDate, state.endDate, { today })
      }
      return util.formatDisplayDate(state.startDate, { today })
    },
    confirmSummary(record, today) {
      const detail = cycle.decoratePeriod(record, { today })
      return [
        detail.durationText,
        detail.flowLabel ? `经量 ${detail.flowLabel}` : '',
        detail.symptomText
      ].filter(Boolean).join(' · ')
    }
  },
  memory: {
    collection: 'memories',
    pageTitle(state) {
      if (state.isEdit) return '编辑欢乐时光'
      return state.date < state.maxDate ? '补记欢乐时光' : '记欢乐时光'
    },
    dateField: 'date',
    draftFields: ['date', 'count'],
    editDraftFields: ['date'],
    fieldOrder: ['date'],
    parseRoute: recordEditRoute.parseMemoryEditOptions,
    normalizeForm(form) {
      if (form.isEdit) return form
      return { ...form, count: normalizeMemoryCount(form.count) }
    },
    changeField(state, field, value) {
      if (field === 'count') {
        if (state.isEdit) return null
        const numeric = Number(value)
        if (!Number.isInteger(numeric)) return null
        const clamped = Math.min(MEMORY_COUNT_MAX, Math.max(MEMORY_COUNT_MIN, numeric))
        if (clamped === state.count) return null
        return { count: clamped }
      }
      return { [field]: value }
    },
    validate({ date, count, isEdit }, today) {
      const errors = {}
      if (!date) errors.date = '请选择日期'
      else if (!util.isValidDateString(date)) errors.date = '请选择有效日期'
      else if (date > today) errors.date = '日期不能晚于今天'
      if (!isEdit && (!Number.isInteger(count) || count < MEMORY_COUNT_MIN || count > MEMORY_COUNT_MAX)) {
        errors.count = '次数需在 1 到 9 次之间'
      }
      return Object.keys(errors).length ? errors : null
    },
    buildPayload: ({ date }) => ({ date }),
    describeForm(state, today, _periods, baseline) {
      return {
        dateLabel: util.formatDisplayDate(state.date, { today }),
        dateJournalLabel: util.formatDisplayDate(state.date, { today, fullWeekday: true }),
        memorySequenceNotice: state.isEdit
          ? resolveMemorySequenceNotice(state.id, state.date, baseline && baseline.date)
          : ''
      }
    },
    successTitle: '已记录',
    successIcon: 'none',
    confirmName: '删除欢乐时光确认',
    confirmTitle: '删除这条欢乐时光？',
    confirmDate(record, today, id) {
      const formattedDate = util.formatDisplayDate(record.date, { today })
      const sequenceLabel = resolveMemorySameDaySequence(id, record.date)
      return sequenceLabel ? `${formattedDate} · ${sequenceLabel}` : formattedDate
    },
    confirmSummary: () => ''
  }
}

const DELETE_CONSEQUENCE = '删除后各同步设备都将移除这条记录'
function deleteContent(summary) {
  return [summary, DELETE_CONSEQUENCE].filter(Boolean).join('；')
}
const DELETE_ACTIONS = [
  { id: 'confirm', text: '删除', kind: 'danger' },
  { id: 'cancel', text: '取消', kind: 'secondary' }
]

// 欢乐时光删除确认从共享记录派生同日次序，不触发额外云端列表读取（ADR-0008 / ADR-0010）。
function resolveMemorySameDaySequence(id, date) {
  const targetId = id != null ? String(id) : ''
  if (!targetId) return ''
  const memories = roomRecordsSync.readCurrentRoom().collections.memories.records
  const matched = memories.find(item => item && String(item._id || item.id || '') === targetId)
  if (!matched || (date && matched.date !== date)) return ''
  return recordPresentation.findMemorySameDaySequence(memories, targetId).sequenceLabel
}

// 欢乐时光编辑页同日次序提示：保持原日期时派生当前次序；修改到其他日期且未保存时按目标日已有其他记录数预览。
function resolveMemorySequenceNotice(id, date, originalDate) {
  const targetId = id != null ? String(id) : ''
  if (!targetId) return '单次日期打点'
  const memories = roomRecordsSync.readCurrentRoom().collections.memories.records
  const matched = memories.find(item => item && String(item._id || item.id || '') === targetId)
  if (matched && (!date || matched.date === date)) {
    const sequence = recordPresentation.findMemorySameDaySequence(memories, targetId).sequenceLabel
    return sequence ? `当天${sequence}` : '单次日期打点'
  }
  const movedToDifferentDate = matched ? matched.date !== date : Boolean(originalDate && date !== originalDate)
  if (movedToDifferentDate && util.isValidDateString(date)) {
    const otherCount = memories.filter(
      item => item && String(item._id || item.id || '') !== targetId && item.date === date
    ).length
    if (otherCount >= 1) return `保存后为当天第 ${util.formatQuantity(otherCount + 1, '次')}`
  }
  return '单次日期打点'
}

// 统一构造删除确认面板参数，供编辑会话与后续首页快捷删除复用。
function buildDeleteConfirmation({ kind, id, record, today }) {
  const config = EDIT_KINDS[kind]
  const targetId = id !== undefined ? id : (record && (record._id || record.id))
  return {
    name: config.confirmName,
    title: config.confirmTitle,
    dateText: config.confirmDate(record, today, targetId),
    content: deleteContent(config.confirmSummary(record, today)),
    actions: DELETE_ACTIONS
  }
}

// 仅在原请求尚未结束时，把离页写下的那份草稿关联到新增操作。
// 重开页面持有同一引用，迟到结果不影响用户主动新建的下一条。
const pendingDraftAdds = new Map()

// Session internals never touch Page or page.data (the render callback is the only form output);
// withRecordEditPage below owns Page wiring.
function openRecordEditSession({ kind, route, render, confirm }) {
  const config = EDIT_KINDS[kind]
  if (!config) throw new Error(`Unsupported record kind: ${kind}`)
  const today = () => util.formatDate(new Date())
  const routeState = config.parseRoute(route, { today: today() })
  const storage = recordDraft.createWxDraftStorage(wx)
  const draftRoom = room.getRoomCode()
  let draftKey = recordDraft.buildDraftKey({ collection: config.collection, id: routeState.id })
  function activeDraftFields(isEdit) {
    return isEdit && config.editDraftFields ? config.editDraftFields : config.draftFields
  }
  function normalizedDraftFields(form) {
    const normalized = config.normalizeForm ? config.normalizeForm({ ...form }) : form
    return recordDraft.pickDraftFields(normalized, activeDraftFields(normalized.isEdit))
  }
  const initialDraftFields = activeDraftFields(routeState.isEdit)
  let baseline = normalizedDraftFields(routeState)
  let deleteBaseline = kind === 'period' && route.intent === 'complete'
    ? { ...baseline, status: 'ongoing', endDate: '' }
    : baseline
  const storedDraft = recordDraft.readDraft(storage, draftKey)
  const matchedDraft = storedDraft && (routeState.isEdit || (draftRoom && storedDraft.roomCode === draftRoom
    && storedDraft[config.dateField] === routeState[config.dateField]))
    ? storedDraft
    : null
  const candidateValues = matchedDraft ? recordDraft.pickDraftFields(matchedDraft, initialDraftFields) : {}
  if (kind === 'period' && route.intent === 'complete') {
    candidateValues.status = routeState.status
    candidateValues.endDate = routeState.endDate
  }
  const hasRetiredDraftField = matchedDraft && Object.keys(matchedDraft).some(
    key => key !== 'roomCode' && !initialDraftFields.includes(key)
  )
  // 忽略只含已退役字段（如旧版草稿中的 note）且结构化字段与初值一致的本地残留草稿。
  const restoredDraft = matchedDraft && (!hasRetiredDraftField || !sameDraftFields(normalizedDraftFields({ ...routeState, ...candidateValues }), baseline))
    ? matchedDraft
    : null
  const draftValues = restoredDraft ? candidateValues : {}
  // 新建表单共用一个存储键，只有本次恢复或写入的草稿才属于当前会话。
  let ownedDraft = restoredDraft
  // 新建空表单允许在换房后才开始输入；原稿、已有记录和首次输入都归属其来源房间。
  let formRoom = routeState.isEdit || restoredDraft || (!routeState.isEdit && routeState.count > MEMORY_COUNT_MIN) ? draftRoom : ''
  const pending = pendingDraftAdds.get(draftKey)
  let restoredAdd = pending && JSON.stringify(restoredDraft) === pending.draft ? pending : null
  let savingAdd = null
  let draftDiscarded = false
  let unloaded = false
  let deleteConfirming = false
  let savePreparing = false
  let state = {
    ...routeState,
    ...draftValues,
    pageTitle: config.pageTitle(routeState, route.intent),
    saving: false,
    deleting: false,
    submitted: false,
    draftRestored: !!restoredDraft,
    draftNoticeText: restoredDraft
      ? (routeState.isEdit
        ? '已恢复上次没保存的修改'
        : `已恢复 ${util.formatDisplayDate(restoredDraft[config.dateField], { today: today() })} 没填完的内容`)
      : '',
    draftDiscardText: routeState.isEdit ? '放弃修改' : '放弃',
    fieldErrors: {}
  }
  if (config.normalizeForm) state = config.normalizeForm(state)

  function publish(update = {}) {
    if (unloaded) return
    state = { ...state, ...update }
    render({
      ...state,
      ...config.describeForm(state, today(), heldPeriods(), baseline)
    })
  }

  // 时长提示和保存前的归属查询读共享记录里的经期，包括尚待确认的本地改动；欢乐时光会话不读。
  // 每次读都按本机当前的房间码核对归属：保存遇到 Room 修复换了房间时，上一个 Room 的经期先被清掉，不进提示
  function heldPeriods() {
    return config.overlapOwner ? roomRecordsSync.readCurrentRoom().collections[config.collection].records : []
  }

  // 经期未同步时请共享记录加载一次（与在途加载合并），结束后按那时持有的经期继续；
  // 读不到就没有历史：时长用默认值、不问归属。加载结果的提示归发起显示的页面，编辑页不提示
  async function loadUnsyncedPeriods() {
    if (!roomRecordsSync.readCurrentRoom().collections[config.collection].synced) await roomRecordsSync.load()
  }

  function busy() {
    return unloaded || savePreparing || state.saving || state.deleting || state.submitted
  }

  function matchesRestoredAdd() {
    return restoredAdd && !state.isEdit && sameDraftFields(normalizedDraftFields(state), restoredAdd.draftValues)
  }

  function persistDraft() {
    if (draftDiscarded || ((restoredAdd?.saved || restoredAdd?.savedCount > 0) && matchesRestoredAdd())) return
    const values = recordDraft.pickDraftFields(state, activeDraftFields(state.isEdit))
    if (!state.isEdit) {
      if (!formRoom || room.getRoomCode() !== formRoom) return
      values.roomCode = formRoom
    }
    const initial = state.isEdit ? baseline : { ...baseline, roomCode: formRoom }
    if (recordDraft.syncDraft(storage, draftKey, values, initial) !== 'written') return
    ownedDraft = values
    if (savingAdd) {
      savingAdd.draft = JSON.stringify(values)
      pendingDraftAdds.set(draftKey, savingAdd)
    } else if (!restoredAdd) {
      pendingDraftAdds.delete(draftKey)
    }
  }

  function clearOwnedDraft() {
    if (!ownedDraft) return
    // 放弃后重新输入同一段文字也属于下一条，不让先前的请求误删它。
    if (savingAdd?.draft && pendingDraftAdds.get(draftKey) !== savingAdd) return
    // 写入结果晚于离页时，同一个键可能已经被下一次编辑替换。
    const current = recordDraft.readDraft(storage, draftKey)
    if (JSON.stringify(current) === JSON.stringify(ownedDraft)) recordDraft.clearDraft(storage, draftKey)
    ownedDraft = null
  }

  function clearDraftAndStopPersistence() {
    draftDiscarded = true
    clearOwnedDraft()
  }

  function changedRoom() {
    const current = room.getRoomCode()
    return formRoom && current && current !== formRoom
  }

  function leaveStaleForm() {
    draftDiscarded = true
    if (!state.isEdit) resetForm()
    wx.navigateBack()
    return { kind: 'superseded' }
  }

  function resetForm() {
    restoredAdd = null
    const form = config.normalizeForm ? config.normalizeForm({ ...routeState }) : { ...routeState }
    publish({ ...form, draftRestored: false, fieldErrors: {} })
  }

  async function resolveNewPeriodOverlap() {
    if (state.isEdit || !config.overlapOwner) return 'save'
    await loadUnsyncedPeriods()
    if (unloaded) return { kind: 'cancelled' }
    const owner = config.overlapOwner(heldPeriods(), state.startDate, today())
    if (!owner) return 'save'
    const ownerRoom = room.getRoomCode()
    const choice = await confirm({
      name: '经期开始日归属确认',
      title: '这一天已有经期',
      content: `开始日落在 ${util.formatDisplayDate(owner.record.startDate, { today: today() })} 开始的那次经期里；仍然新建会另存一条，这几天会被两条经期覆盖`,
      actions: [
        { id: 'edit', text: '编辑那条', kind: 'primary' },
        { id: 'create', text: '仍然新建', kind: 'secondary' },
        { id: 'cancel', text: '取消', kind: 'secondary' }
      ]
    })
    if (unloaded || ownerRoom !== room.getRoomCode()) return { kind: 'cancelled' }
    if (choice === 'create') return 'save'
    if (choice !== 'edit') return { kind: 'cancelled' }
    return openPeriodOwner(owner)
  }

  function openPeriodOwner(owner) {
    persistDraft()
    wx.navigateTo({ url: recordEditRoute.buildPeriodEditUrl(owner.record) })
    return { kind: 'edit-existing' }
  }

  function applyReopenedRecord(record) {
    // 清掉被丢弃的新建草稿。只有仍在本页时，才切换到云端重开的记录。
    clearDraftAndStopPersistence()
    if (unloaded) return
    const form = config.normalizeForm({
      id: record._id,
      startDate: record.startDate || '',
      endDate: record.endDate || '',
      status: record.status,
      flow: record.flow || '',
      symptoms: Array.isArray(record.symptoms) ? record.symptoms : [],
      isEdit: true
    })
    formRoom = room.getRoomCode()
    draftKey = recordDraft.buildDraftKey({ collection: config.collection, id: form.id })
    baseline = normalizedDraftFields(form)
    deleteBaseline = baseline
    recordDraft.clearDraft(storage, draftKey)
    draftDiscarded = false
    publish({ ...form, pageTitle: config.pageTitle(form), draftRestored: false, fieldErrors: {} })
  }

  // 经期会话先订阅再画第一次：订阅时共享记录按本机当前的房间码核对归属，上一个 Room 的经期不进提示；
  // 之后经期有变化（加载结束、本地改动）就按新的经期重画时长提示
  const unsubscribe = config.overlapOwner
    ? roomRecordsSync.subscribe((_, { calendarChanged }) => { if (calendarChanged) publish() })
    : () => {}
  publish()
  if (config.overlapOwner) loadUnsyncedPeriods()

  function settleSavingAdd(entry, { saved, savedCount, outcome }) {
    if (!entry) return
    entry.saved = saved
    entry.savedCount = savedCount
    entry.settled = true
    entry.outcome = outcome
  }

  function releaseSavingAdd(entry) {
    if (entry && pendingDraftAdds.get(draftKey) === entry) pendingDraftAdds.delete(draftKey)
    if (savingAdd === entry) savingAdd = null
  }

  async function presentPartialMemorySaved({ outcome, savedCount, remaining }) {
    if (!outcome || outcome.kind === 'cancelled') {
      return wxPrompts.present({
        mode: 'acknowledge',
        title: '部分已记录',
        content: `已记录 ${savedCount} 次，剩余 ${remaining} 次未保存。再次点击保存可继续记录剩余次数`,
        result: { kind: 'partial', savedCount, remainingCount: remaining }
      }, {
        wx,
        navigateToBind: createNavigateToBind(wx)
      })
    }
    const basePresentation = roomAccessOutcome.presentRoomAccessFailure(outcome, 'save')
    const partialSummary = `已记录 ${savedCount} 次，剩余 ${remaining} 次未保存`
    return wxPrompts.present({
      ...basePresentation,
      mode: basePresentation.mode === 'navigate-to-bind' ? 'navigate-to-bind' : 'acknowledge',
      title: basePresentation.mode === 'navigate-to-bind' ? basePresentation.title : '部分已记录',
      content: `${partialSummary}。${basePresentation.content}`,
      result: { ...basePresentation.result, savedCount, remainingCount: remaining }
    }, {
      wx,
      navigateToBind: createNavigateToBind(wx)
    })
  }

  async function reconcilePartialOriginalAdd({ outcome, savedCount }) {
    const remaining = Math.max(0, state.count - savedCount)
    clearOwnedDraft()
    restoredAdd = null
    if (remaining === 0) {
      clearDraftAndStopPersistence()
      wx.navigateBack()
      return { kind: 'unchanged' }
    }
    publish({ count: remaining, draftRestored: false })
    return await presentPartialMemorySaved({ outcome, savedCount, remaining })
  }

  async function saveMultiMemory({ payload, targetCount, addEntry }) {
    const syncedIds = roomRecordsSync.getSyncedRecordIds(config.collection)
    const knownIds = syncedIds ? new Set(syncedIds) : null
    const { client, isCurrentRoom } = createMutationClient(formRoom)
    let savedCount = 0
    let stepOutcome = null
    for (let step = 0; step < targetCount; step += 1) {
      if (unloaded || changedRoom() || !isCurrentRoom()) {
        const roomChanged = changedRoom() || !isCurrentRoom()
        const result = { kind: roomChanged ? 'superseded' : 'cancelled', savedCount }
        settleSavingAdd(addEntry, { saved: false, savedCount, outcome: result })
        if (savedCount > 0) clearOwnedDraft()
        if (!unloaded && roomChanged) return leaveStaleForm()
        return result
      }
      stepOutcome = await executeSingleAddStep({
        client,
        collection: config.collection,
        payload,
        knownIds,
        isCurrentRoom
      })
      if (stepOutcome.kind !== 'success') {
        if (stepOutcome.kind !== 'room-repair' && !isCurrentRoom()) {
          const result = { kind: 'superseded', savedCount }
          settleSavingAdd(addEntry, { saved: false, savedCount, outcome: result })
          if (savedCount > 0) clearOwnedDraft()
          publish({ saving: false })
          return result
        }
        const failureResult = { ...stepOutcome, savedCount }
        settleSavingAdd(addEntry, { saved: false, savedCount, outcome: failureResult })
        if (unloaded) {
          if (savedCount > 0) clearOwnedDraft()
          return failureResult
        }
        if (savedCount > 0) {
          const remaining = targetCount - savedCount
          clearOwnedDraft()
          releaseSavingAdd(addEntry)
          restoredAdd = null
          publish({ count: remaining, draftRestored: false })
          return await presentPartialMemorySaved({ outcome: stepOutcome, savedCount, remaining })
        }
        publish({ saving: false })
        return handleFailureOutcome({
          outcome: stepOutcome,
          operation: 'save',
          wxApi: wx,
          navigateToBind: createNavigateToBind(wx)
        })
      }
      if (!isCurrentRoom()) {
        const result = { kind: 'superseded', savedCount }
        settleSavingAdd(addEntry, { saved: false, savedCount, outcome: result })
        if (savedCount > 0) clearOwnedDraft()
        publish({ saving: false })
        return result
      }
      savedCount += 1
      if (addEntry) addEntry.savedCount = savedCount
      const change = recordPageSync.savedRecordChange({ collection: config.collection, isEdit: false, outcome: stepOutcome })
      if (change) roomRecordsSync.applyRecordChange(change)
      const savedRecord = recordPageSync.getSavedRecord(stepOutcome)
      if (knownIds && savedRecord && savedRecord._id) knownIds.add(String(savedRecord._id))
    }
    const current = isCurrentRoom()
    const finalResult = current
      ? { kind: 'success', savedCount, result: stepOutcome && stepOutcome.result }
      : { kind: 'superseded', savedCount }
    settleSavingAdd(addEntry, { saved: current, savedCount, outcome: finalResult })
    if (!current) return finalResult
    clearDraftAndStopPersistence()
    if (!unloaded) {
      wx.vibrateShort({ type: 'light' })
      safeShowToast(wx, { title: `已记录 ${targetCount} 次`, ...(config.successIcon ? { icon: config.successIcon } : {}) })
      setTimeout(() => { if (!unloaded) wx.navigateBack() }, 1000)
      publish({ saving: false, submitted: true })
    }
    return finalResult
  }

  return {
    changeField(field, value) {
      if (busy() || !activeDraftFields(state.isEdit).includes(field)) return
      const update = config.changeField ? config.changeField(state, field, value, today()) : { [field]: value }
      if (!update) return
      const next = { ...state, ...update }
      if (!formRoom) formRoom = room.getRoomCode()
      publish({
        ...update,
        fieldErrors: retainShownFieldErrors(state.fieldErrors, config.validate(next, today()))
      })
    },

    openStartDateOwner() {
      if (state.isEdit || busy() || deleteConfirming || !config.overlapOwner) return
      const owner = config.overlapOwner(heldPeriods(), state.startDate, today())
      if (owner) return openPeriodOwner(owner)
    },

    discardDraft() {
      if (busy() || deleteConfirming) return
      clearOwnedDraft()
      resetForm()
    },

    async save() {
      if (busy() || deleteConfirming) return
      if (changedRoom()) return leaveStaleForm()
      const originalAdd = matchesRestoredAdd() ? restoredAdd : null
      if (originalAdd?.saved || (state.isEdit && route.intent !== 'complete'
        && sameDraftFields(normalizedDraftFields(state), baseline))) {
        clearDraftAndStopPersistence()
        wx.navigateBack()
        return { kind: 'unchanged' }
      }
      savePreparing = true
      publish({ saving: true })
      try {
        if (originalAdd) {
          let original = originalAdd.outcome
          if (!originalAdd.settled) {
            original = await originalAdd.request
            if (unloaded) return { kind: 'cancelled' }
            if (changedRoom()) return leaveStaleForm()
            if (original && original.kind === 'superseded') return original
            if (originalAdd.saved) {
              clearDraftAndStopPersistence()
              wx.navigateBack()
              return { kind: 'unchanged' }
            }
            const savedCount = Math.max(original?.savedCount || 0, originalAdd.savedCount || 0)
            if (kind === 'memory' && savedCount > 0) {
              return await reconcilePartialOriginalAdd({ outcome: original, savedCount })
            }
            return await handleFailureOutcome({ outcome: original, operation: 'save', wxApi: wx, navigateToBind: createNavigateToBind(wx) })
          }
          if (kind === 'memory' && originalAdd.savedCount > 0 && (!original || original.kind !== 'superseded')) {
            return await reconcilePartialOriginalAdd({ outcome: original, savedCount: originalAdd.savedCount })
          }
          restoredAdd = null
        }
        const overlap = await resolveNewPeriodOverlap()
        if (unloaded) return { kind: 'cancelled' }
        if (changedRoom()) return leaveStaleForm()
        if (overlap !== 'save') return overlap
        const fieldErrors = config.validate(state, today())
        if (fieldErrors) {
          publish({ fieldErrors })
          scrollToFirstFieldError(fieldErrors, config.fieldOrder)
          return { kind: 'validation', fieldErrors }
        }
        const { id, isEdit } = state
        const payload = config.buildPayload(state)
        const currentDraftValues = normalizedDraftFields(state)
        if (kind === 'memory' && !isEdit && state.count > MEMORY_COUNT_MIN) {
          const addEntry = {
            request: null,
            draftValues: currentDraftValues,
            saved: undefined,
            savedCount: 0,
            settled: false,
            outcome: null
          }
          savingAdd = addEntry
          const request = saveMultiMemory({ payload, targetCount: state.count, addEntry })
          addEntry.request = request
          return await request
        }
        // 只在新增前留本房间的身份快照。未同步时无法排除同日同内容的历史记录。
        const knownIds = isEdit ? null : roomRecordsSync.getSyncedRecordIds(config.collection)
        const { client, isCurrentRoom } = createMutationClient(formRoom)
        const request = runCommand({
          wxApi: wx,
          isActive: () => !unloaded,
          isCurrentRoom,
          render: publish,
          action: () => isEdit ? client.update(config.collection, id, payload) : client.add(config.collection, payload),
          refetch: () => client.list(config.collection),
          reconcile: { id: isEdit ? id : '', fields: payload, knownIds },
          operation: 'save',
          successTitle: config.successTitle,
          successIcon: config.successIcon,
          mergedTitle: config.mergedTitle,
          mergedContent: config.mergedContent,
          successDelay: 1000
        })
        if (!isEdit) {
          savingAdd = {
            request,
            draftValues: currentDraftValues,
            saved: undefined,
            savedCount: 0,
            settled: false,
            outcome: null
          }
        }
        const outcome = await request
        // 合并说明弹窗也可能跨过换房，交回共享记录前再核实一次。
        const current = isCurrentRoom()
        const saved = current && (outcome.kind === 'success' || outcome.kind === 'merged')
        settleSavingAdd(savingAdd, { saved, savedCount: saved ? 1 : 0, outcome })
        if (!current) return outcome
        if (outcome.kind === 'merged') {
          const record = recordPageSync.getSavedRecord(outcome)
          if (record) applyReopenedRecord(record)
        } else if (outcome.kind === 'success') {
          clearDraftAndStopPersistence()
        }
        // 保存成功后把记录变化交给共享记录一次：首页、记录 tab 和之后打开的编辑页都从那里读到，不找上一个页面转交
        const change = recordPageSync.savedRecordChange({ collection: config.collection, isEdit, outcome })
        if (change) roomRecordsSync.applyRecordChange(change)
        return outcome
      } finally {
        releaseSavingAdd(savingAdd)
        savePreparing = false
        if (state.saving) publish({ saving: false })
      }
    },

    async delete() {
      if (busy() || deleteConfirming) return
      if (changedRoom()) return leaveStaleForm()
      deleteConfirming = true
      try {
        const currentToday = today()
        const confirmed = await confirm(buildDeleteConfirmation({
          kind,
          id: state.id,
          record: deleteBaseline,
          today: currentToday
        }))
        if (unloaded || confirmed !== 'confirm') return { kind: 'cancelled' }
        if (changedRoom()) return leaveStaleForm()
        const { client, isCurrentRoom } = createMutationClient(formRoom)
        publish({ deleting: true })
        const outcome = await runCommand({
          wxApi: wx,
          isActive: () => !unloaded,
          isCurrentRoom,
          render: publish,
          action: () => client.remove(config.collection, state.id),
          refetch: () => client.list(config.collection),
          reconcile: { id: state.id },
          loadingKey: 'deleting',
          successTitle: '已删除',
          operation: 'delete'
        })
        if (outcome.kind === 'success' && isCurrentRoom()) {
          clearDraftAndStopPersistence()
          roomRecordsSync.applyRecordChange(recordPageSync.deletedRecordChange({ collection: config.collection, id: state.id }))
        }
        return outcome
      } finally {
        deleteConfirming = false
      }
    },

    onHide: persistDraft,
    onUnload() {
      unloaded = true
      persistDraft()
      unsubscribe()
    }
  }
}

// 首页当日快捷增删共用同一在途锁，按来源房间隔离：同房连点防重发，换房后旧请求不阻塞新房。
let activeQuickOperation = null

async function runQuickOperation({ originRoom, onBusyChange = () => {}, task }) {
  if (activeQuickOperation && activeQuickOperation.originRoom === originRoom) {
    return { kind: 'busy' }
  }
  const operation = { originRoom }
  activeQuickOperation = operation
  onBusyChange(true)
  try {
    return await task()
  } finally {
    if (activeQuickOperation === operation) {
      activeQuickOperation = null
      onBusyChange(false)
    }
  }
}

// 无表单快速记一次（ADR-0008 / ADR-0010）：原地直接写入一条当日欢乐时光打点，不跳转也不返回。
function quickAddMemory({ date, isActive = () => true, onBusyChange = () => {} } = {}) {
  const config = EDIT_KINDS.memory
  const fieldErrors = config.validate({ date, count: MEMORY_COUNT_MIN, isEdit: false }, util.formatDate(new Date()))
  if (fieldErrors) return Promise.resolve({ kind: 'validation', fieldErrors })
  const originRoom = room.getRoomCode()
  return runQuickOperation({
    originRoom,
    onBusyChange,
    async task() {
      const payload = config.buildPayload({ date })
      // 只在新增前留本房间的身份快照。未同步时无法排除同日同内容的历史记录。
      const knownIds = roomRecordsSync.getSyncedRecordIds(config.collection)
      const { client, isCurrentRoom } = createMutationClient(originRoom)
      const outcome = await runCommand({
        wxApi: wx,
        isActive,
        isCurrentRoom,
        action: () => client.add(config.collection, payload),
        refetch: () => client.list(config.collection),
        reconcile: { id: '', fields: payload, knownIds },
        operation: 'save',
        successTitle: config.successTitle,
        successIcon: config.successIcon,
        navigateBack: false
      })
      if (outcome.kind === 'success' && isCurrentRoom()) {
        const change = recordPageSync.savedRecordChange({ collection: config.collection, isEdit: false, outcome })
        if (change) roomRecordsSync.applyRecordChange(change)
      }
      return outcome
    }
  })
}

// 无表单行内快捷删除（ADR-0008 / ADR-0009 / ADR-0010）：经应用内确认层核对后原地删除，复用对称删除回读。
function quickDeleteMemory({ record, confirm, isActive = () => true, onBusyChange = () => {} } = {}) {
  const config = EDIT_KINDS.memory
  const targetId = record && (record._id || record.id) ? String(record._id || record.id) : ''
  if (!targetId || typeof confirm !== 'function') return Promise.resolve({ kind: 'invalid' })
  const originRoom = room.getRoomCode()
  return runQuickOperation({
    originRoom,
    onBusyChange,
    async task() {
      const confirmed = await confirm(buildDeleteConfirmation({
        kind: 'memory',
        id: targetId,
        record,
        today: util.formatDate(new Date())
      }))
      if (!isActive() || confirmed !== 'confirm') return { kind: 'cancelled' }
      if (originRoom && room.getRoomCode() !== originRoom) {
        roomRecordsSync.readCurrentRoom()
        return { kind: 'superseded' }
      }
      const { client, isCurrentRoom } = createMutationClient(originRoom)
      const outcome = await runCommand({
        wxApi: wx,
        isActive,
        isCurrentRoom,
        action: () => client.remove(config.collection, targetId),
        refetch: () => client.list(config.collection),
        reconcile: { id: targetId },
        operation: 'delete',
        successTitle: '已删除',
        navigateBack: false
      })
      if (outcome.kind === 'success' && isCurrentRoom()) {
        recordDraft.clearDraft(
          recordDraft.createWxDraftStorage(wx),
          recordDraft.buildDraftKey({ collection: config.collection, id: targetId })
        )
        roomRecordsSync.applyRecordChange(recordPageSync.deletedRecordChange({ collection: config.collection, id: targetId }))
      } else if (roomAccessOutcome.isMissingRecordFailure(outcome) && isCurrentRoom()) {
        await roomRecordsSync.load()
      }
      return outcome
    }
  })
}

// 缓存缺失时可能异步解析到另一房间。发送前核对来源，回读复用同一次解析。
function createMutationClient(formRoom) {
  const resolver = createRoomResolver()
  let resolution
  const client = cloud.createRoomDataClient({
    requireListData: true,
    resolver: {
      async resolveActiveRoom() {
        if (!resolution) resolution = await resolver.resolveActiveRoom()
        if (resolution.kind === 'resolved' && formRoom && formRoom !== resolution.roomCode) return { kind: 'no-room' }
        return resolution
      }
    }
  })
  return {
    client,
    isCurrentRoom() {
      if (!resolution || resolution.kind !== 'resolved') return true
      if ((!formRoom || formRoom === resolution.roomCode) && resolution.roomCode === room.getRoomCode()) return true
      // 旧页可能已经卸载，换房回执也要立即通知仍显示旧记录的页面。
      roomRecordsSync.readCurrentRoom()
      return false
    }
  }
}

// 单条串行新增步骤（供欢乐时光多次打点按步执行并复用对称未确认回读核对）。
async function executeSingleAddStep({ client, collection, payload, knownIds, isCurrentRoom }) {
  let outcome
  try {
    outcome = await client.add(collection, payload)
  } catch (error) {
    outcome = {
      kind: 'retryable-failure',
      message: roomAccessOutcome.presentUserFailure(getErrorMessage(error))
    }
  }
  if (outcome.kind === 'retryable-failure' && isCurrentRoom()) {
    const resolved = await reconcileUnconfirmedMutation({
      operation: 'save',
      outcome,
      refetch: () => client.list(collection),
      reconcile: { id: '', fields: payload, knownIds }
    })
    outcome = resolved.outcome
  }
  if (outcome.kind === 'room-repair' || outcome.kind === 'no-room') {
    roomRecordsSync.readCurrentRoom()
  }
  return outcome
}

async function runCommand(options) {
  const {
    render = () => {},
    wxApi,
    isActive,
    isCurrentRoom,
    action,
    loadingKey = 'saving',
    successTitle,
    successIcon,
    mergedTitle,
    mergedContent,
    successDelay,
    navigateBack = true,
    operation,
    refetch,
    reconcile
  } = options

  let outcome
  try {
    outcome = await action()
  } catch (error) {
    outcome = {
      kind: 'retryable-failure',
      message: roomAccessOutcome.presentUserFailure(getErrorMessage(error))
    }
  }

  let title = successTitle
  if (outcome.kind === 'retryable-failure' && typeof refetch === 'function' && isCurrentRoom()) {
    const resolved = await reconcileUnconfirmedMutation({ operation, outcome, refetch, reconcile })
    outcome = resolved.outcome
    if (resolved.title) title = resolved.title
  }

  if (outcome.kind === 'room-repair' || outcome.kind === 'no-room') {
    roomRecordsSync.readCurrentRoom()
  }
  if (outcome.kind !== 'room-repair' && !isCurrentRoom()) {
    render({ [loadingKey]: false })
    return { kind: 'superseded' }
  }
  // 离页后仍交回已确认的记录变化，但不再打扰或退出当前页面。
  if (outcome.kind === 'success' && outcome.result && outcome.result.reopened === true) {
    const merged = { kind: 'merged', result: outcome.result }
    if (!isActive()) return merged
    render({ [loadingKey]: false })
    return wxPrompts.present({ mode: 'acknowledge', title: mergedTitle, content: mergedContent }, {
      wx: wxApi, fallback: merged
    })
  }
  if (!isActive()) return outcome
  if (outcome.kind === 'success') {
    if (operation === 'save') wxApi.vibrateShort({ type: 'light' })
    safeShowToast(wxApi, { title, ...(successIcon ? { icon: successIcon } : {}) })
    if (navigateBack) {
      setTimeout(() => { if (isActive()) wxApi.navigateBack() }, successDelay)
      // 已提交、等待返回：清掉「保存中/删除中」，但保持不可点，直到 navigateBack
      render({ [loadingKey]: false, submitted: true })
    } else {
      render({ [loadingKey]: false })
    }
    return outcome
  }

  render({ [loadingKey]: false })
  return handleFailureOutcome({
    outcome,
    wxApi,
    operation,
    navigateToBind: createNavigateToBind(wxApi)
  })
}

function handleFailureOutcome({ outcome, operation, wxApi, navigateToBind }) {
  return wxPrompts.present(roomAccessOutcome.presentRoomAccessFailure(outcome, operation), {
    wx: wxApi,
    navigateToBind
  })
}

// 保存与删除遇可重试网络失败时共用对称回读核对入口（供编辑会话与后续首页快捷增删复用）。
async function reconcileUnconfirmedMutation({ operation, outcome, refetch, reconcile }) {
  if (operation !== 'save' && operation !== 'delete') return { outcome }
  if (outcome.message) console.error(`[recordCommands] unconfirmed ${operation}:`, outcome.message)
  const reconciled = operation === 'save'
    ? await confirmUnconfirmedSave({ refetch, reconcile })
    : await confirmUnconfirmedDelete({ refetch, id: reconcile && reconcile.id })
  if (reconciled.refetchFailed) {
    const refetchMessage = reconciled.error && reconciled.error.message
    if (refetchMessage) console.error(`[recordCommands] unconfirmed ${operation} refetch failed:`, refetchMessage)
  }
  if (operation === 'save') {
    if (reconciled.confirmed && reconciled.record) {
      return { outcome: { kind: 'success', result: { record: reconciled.record } }, title: '已保存' }
    }
    if (reconciled.confirmed) return { outcome: { kind: 'save-not-applied' } }
    return { outcome }
  }
  if (reconciled.confirmed && reconciled.deleted) return { outcome: { kind: 'success' } }
  if (reconciled.confirmed) return { outcome: { kind: 'delete-not-applied' } }
  return { outcome }
}

async function confirmUnconfirmedDelete({ refetch, id }) {
  let listed
  try {
    listed = await refetch()
  } catch (error) {
    return { confirmed: false, deleted: false, refetchFailed: true, error }
  }
  if (!listed || listed.kind !== 'success' || !Array.isArray(listed.data)) {
    return { confirmed: false, deleted: false, refetchFailed: true, error: listed }
  }
  const targetId = id != null ? String(id) : ''
  if (!targetId) return { confirmed: false, deleted: false, refetchFailed: false }
  const stillPresent = listed.data.some(item => item && String(item._id || item.id || '') === targetId)
  return { confirmed: true, deleted: !stillPresent, refetchFailed: false }
}

async function confirmUnconfirmedSave({ refetch, reconcile }) {
  let listed
  try {
    listed = await refetch()
  } catch (error) {
    return { confirmed: false, record: null, refetchFailed: true, error }
  }
  if (!listed || listed.kind !== 'success') {
    return { confirmed: false, record: null, refetchFailed: true, error: listed }
  }
  const { id, fields, knownIds } = reconcile
  const list = Array.isArray(listed.data) ? listed.data : []
  if (!Object.keys(fields).length) return { confirmed: true, record: null }
  if (id) {
    const record = list.find(item => item && String(item._id) === String(id))
    return { confirmed: true, record: record && fieldsMatch(record, fields) ? record : null }
  }
  if (!knownIds) return { confirmed: false }
  // 旧版列表可能没有作者标记。若多个新身份都匹配，不能猜测哪条属于这次提交。
  let candidate = null
  for (const record of list) {
    if (!record || !record._id || record.createdByMe === false || knownIds.has(String(record._id))) continue
    if (!fieldsMatch(record, fields)) continue
    if (candidate && String(candidate._id) !== String(record._id)) return { confirmed: false }
    candidate = record
  }
  return { confirmed: true, record: candidate }
}

function fieldsMatch(record, fields) {
  return Object.keys(fields).every(key => sameFieldValue(record[key], fields[key]))
}

function sameDraftFields(actual, expected) {
  return Object.keys(expected).every(key => {
    if (!Array.isArray(actual[key]) && !Array.isArray(expected[key])) {
      return sameFieldValue(actual[key], expected[key])
    }
    const left = new Set((Array.isArray(actual[key]) ? actual[key] : []).map(value => String(value)))
    const right = new Set((Array.isArray(expected[key]) ? expected[key] : []).map(value => String(value)))
    return left.size === right.size && [...left].every(value => right.has(value))
  })
}

function sameFieldValue(actual, expected) {
  if (Array.isArray(expected) || Array.isArray(actual)) {
    const left = (Array.isArray(actual) ? actual : []).map(value => String(value)).sort()
    const right = (Array.isArray(expected) ? expected : []).map(value => String(value)).sort()
    return left.length === right.length && left.every((value, index) => value === right[index])
  }
  return String(actual == null ? '' : actual) === String(expected == null ? '' : expected)
}

function createNavigateToBind(wxApi) {
  if (wxApi && typeof wxApi.navigateTo === 'function') {
    return () => wxApi.navigateTo({ url: '/pages/bind/bind' })
  }
  return () => {}
}

function safeShowToast(wxApi, options) {
  if (wxApi && typeof wxApi.showToast === 'function') {
    wxApi.showToast(options)
  }
}

function getErrorMessage(error) {
  return error && error.message ? error.message : String(error || '未知错误')
}

// 统一经期与欢乐时光两个编辑页的共享适配接线：顶栏与安全区、会话创建、减弱动效探测、
// 日期选择器、应用内确认与防误触时间戳、保存/删除防重入与返回。
function withRecordEditPage({
  kind,
  data = {},
  datePickers = {},
  methods = {}
}) {
  const pickerHandlers = {}
  Object.entries(datePickers).forEach(([handlerName, resolvePicker]) => {
    pickerHandlers[handlerName] = function openEditDatePicker(event) {
      if (this.data.pageHidden || this.data.saving || this.data.deleting || this.data.submitted) return
      const pickerConfig = resolvePicker(this)
      if (!pickerConfig) return
      datePickerSheet(this).open({
        openedAt: event && Number.isFinite(event.timeStamp) ? event.timeStamp : null,
        maxDate: this.data.maxDate,
        ...pickerConfig
      })
    }
  })

  const boundMethods = {}
  Object.entries(methods).forEach(([handlerName, fn]) => {
    boundMethods[handlerName] = function recordEditPageMethod(event) {
      return fn.call(this, event, this._editSession)
    }
  })

  return withPageVisibility({
    data: {
      safeTop: safeArea.getSafeTop(),
      safeBottom: safeArea.getSafeBottom(),
      navBarHeight: safeArea.getNavBarHeight(),
      capsuleRight: safeArea.getCapsuleRightInset(),
      ...safeArea.getNavTitlePadding('back'),
      ...data,
      ...confirmationSheetData(),
      ...datePickerSheetData()
    },

    onLoad(options) {
      this._editSession = openRecordEditSession({
        kind,
        route: options,
        render: state => this.setData(state),
        confirm: confirmation => confirmationSheet(this).open(confirmation)
      })
    },

    onHide() {
      this._editSession.onHide()
    },

    onUnload() {
      this._editSession.onUnload()
      confirmationSheet(this).unload()
      datePickerSheet(this).unload()
    },

    onReady() {
      probeReducedMotion(this)
    },

    ...pickerHandlers,

    onDatePickerChange(e) {
      datePickerSheet(this).change(e.detail.value, e)
    },

    onDatePickerPickStart(e) {
      datePickerSheet(this).pickStart(e)
    },

    onDatePickerPickEnd(e) {
      datePickerSheet(this).pickEnd(e)
    },

    onDatePickerConfirm(event) {
      datePickerSheet(this).confirm(event)
    },

    discardDraft() {
      this._editSession.discardDraft()
    },

    goBack() {
      wx.navigateBack()
    },

    save(event) {
      if (
        this.data.pageHidden ||
        this.data.confirmationMounted ||
        this.data.saving ||
        this.data.deleting ||
        this.data.datePickerMounted
      ) return
      this._confirmationStartedAt = event?.timeStamp
      return this._editSession.save()
    },

    delete(event) {
      if (
        this.data.pageHidden ||
        this.data.confirmationMounted ||
        this.data.saving ||
        this.data.deleting ||
        this.data.datePickerMounted
      ) return
      this._confirmationStartedAt = event?.timeStamp
      return this._editSession.delete()
    },

    onDatePickerMask() {
      datePickerSheet(this).cancel()
    },

    onDatePickerClose() {
      datePickerSheet(this).cancel()
    },

    onConfirmationAction(e) {
      const { action } = e.currentTarget.dataset
      if (this.data.pageHidden && action !== 'cancel') return
      const startedAt = this._confirmationStartedAt
      if (Number.isFinite(startedAt) && Number.isFinite(e.timeStamp) && e.timeStamp < startedAt) return
      confirmationSheet(this).action(action)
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

    onSheetSystemBack() {
      nonHomeSheets(this).systemBack()
    },

    noop() {},

    ...boundMethods
  })
}

module.exports = {
  withRecordEditPage,
  quickAddMemory,
  quickDeleteMemory
}
