// Stand-in Room harness for WeChat DevTools (first written for epic #148): drive the real app on a fake Room.
//
// Public façade over three cohesive internal modules:
//   - ./standinAutomator.mjs  (bounded automator connection, runtime probe, screenshots & captures.jsonl)
//   - ./standinStub.mjs       (wx.cloud & storage stub injection, scenario resolution, snapshot hashing)
//   - ./standinSession.mjs    (StandinSession lifecycle, recovery/replay, process guards & CLI)
//
//   import { withStandin } from './devtoolsStandin.mjs'
//   await withStandin({ scenario: { listFailure: 'periods' } }, async h => {
//     await h.goto('pages/index/index')
//     await h.screenshot('home-periods-failed')                         // full viewport
//     await h.screenshot('home-calendar', { crop: '.calendar-swipe' })  // element crop
//   })
//
// CLI:  npm run devtools:standin -- --demo [--simulate-reset] [--runtime-proof <file>] [--out <dir>] [--ws ws://127.0.0.1:9420]
//       npm run devtools:standin -- --restore   (after a hard kill: puts the saved storage snapshot back)

import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { runStandinCli } from './standinSession.mjs'

export { StandinAbort } from './standinAutomator.mjs'
export { FAKE_ROOM_CODE, assertStandinRestored, defaultRecords } from './standinStub.mjs'
export { StandinSession, openStandin, withStandin, recoverStaleRun } from './standinSession.mjs'

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStandinCli(process.argv.slice(2)).then(() => process.exit(process.exitCode || 0), error => {
    console.error(`[standin] ${error.message}`)
    process.exit(1)
  })
}
