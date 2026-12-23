import { test as base, expect } from '@playwright/test'
import {
  closeSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ADMIN_URL, API_URL } from './urls'

// Badges are shared across admins, so badge tests require an empty badge
// catalog. A file lock serializes only the badge tests across workers,
// while the other tests keep running in parallel.
const lockPath = join(tmpdir(), 'icb-admin-badge-e2e.lock')
const lockTimeoutMs = 150_000
const staleLockMs = 300_000

function lockOwnerIsAlive() {
  try {
    const pid = Number(readFileSync(lockPath, 'utf8').trim())
    if (!Number.isInteger(pid) || pid <= 0) {
      return true
    }
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code !== 'ESRCH'
  }
}

async function acquireLock() {
  const deadline = Date.now() + lockTimeoutMs
  while (Date.now() <= deadline) {
    try {
      const fd = openSync(lockPath, 'wx')
      writeSync(fd, String(process.pid))
      closeSync(fd)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EEXIST') {
        throw error
      }
      try {
        if (
          !lockOwnerIsAlive() ||
          Date.now() - statSync(lockPath).mtimeMs > staleLockMs
        ) {
          unlinkSync(lockPath)
          continue
        }
      } catch {
        // The lock may be released between the checks and the unlink.
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  throw new Error('Timed out waiting for the badge e2e lock')
}

function releaseLock() {
  try {
    unlinkSync(lockPath)
  } catch {
    // Another worker may already remove a stale lock.
  }
}

// Test fixture with an automatic reset of the badge tables before each
// test. Use it in every spec that creates or reads badges.
export const test = base.extend<{ _resetBadges: void }>({
  _resetBadges: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await acquireLock()
      try {
        const res = await fetch(`${API_URL}/api/dev/reset-badges`, {
          method: 'POST',
          headers: { Origin: ADMIN_URL },
        })
        expect(res.status).toBe(204)
        await use()
      } finally {
        releaseLock()
      }
    },
    { auto: true },
  ],
})

export { expect }
