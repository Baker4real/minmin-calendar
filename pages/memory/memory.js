const safeArea = require('../../utils/safeArea')
const recordPageSync = require('../../utils/recordPageSync')

Page({
  data: {
    redirectFailed: false,
    safeTop: safeArea.getSafeTop(),
    safeBottom: safeArea.getSafeBottom(),
    navBarHeight: safeArea.getNavBarHeight(),
    capsuleRight: safeArea.getCapsuleRightInset(),
    ...safeArea.getNavTitlePadding('placeholder')
  },

  onShow() {
    this.openRecords()
  },

  openRecords() {
    if (this.data.redirectFailed) this.setData({ redirectFailed: false })
    recordPageSync.setRecordTabSegmentIntent('memory')
    wx.switchTab({
      url: '/pages/period/period',
      fail: () => {
        recordPageSync.consumeRecordTabSegmentIntent()
        this.setData({ redirectFailed: true })
      }
    })
  }
})
