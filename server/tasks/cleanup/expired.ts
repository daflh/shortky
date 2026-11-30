import fs from 'node:fs/promises'
import { and, isNotNull, lt, eq } from 'drizzle-orm'
import { db } from '../../db/client'
import { links } from '../../db/schema'
import { log } from '../../utils/log'

const SCOPE = 'shortky:cleanup'

// Used when CLEANUP_RETENTION_DAYS is unset or invalid
const DEFAULT_RETENTION_DAYS = 60
const DAY_MS = 24 * 60 * 60 * 1000
const BATCH_SIZE = 500

function isEnabled(): boolean {
  return ['1', 'true', 'yes', 'on'].includes((process.env.CLEANUP_ENABLED ?? '').trim().toLowerCase())
}

function retentionDays(): number {
  const raw = (process.env.CLEANUP_RETENTION_DAYS ?? '').trim()
  if (raw === '') return DEFAULT_RETENTION_DAYS
  const parsed = Number(raw)
  // 0 is valid (delete right after expiry); negative or non-numeric falls back to the default
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_RETENTION_DAYS
  return parsed
}

export default defineTask({
  meta: {
    name: 'cleanup:expired',
    description: 'Delete links (and their files) that expired more than the retention period ago'
  },
  async run() {
    // Opt-in: the schedule is always registered, but does nothing unless enabled
    if (!isEnabled()) {
      log('debug', SCOPE, 'cleanup disabled, skipping (set CLEANUP_ENABLED=true to enable)')
      return { result: { skipped: true } }
    }

    const days = retentionDays()
    const cutoff = new Date(Date.now() - days * DAY_MS)
    log('debug', SCOPE, 'cleanup started', { retentionDays: days, cutoff })
    let deletedLinks = 0
    let deletedFiles = 0
    let failed = 0

    while (true) {
      const batch = await db
        .select({ id: links.id, filePath: links.filePath })
        .from(links)
        .where(and(isNotNull(links.expiresAt), lt(links.expiresAt, cutoff)))
        .limit(BATCH_SIZE)

      if (batch.length === 0) break

      let progressed = false
      for (const row of batch) {
        if (row.filePath) {
          try {
            await fs.unlink(row.filePath)
            deletedFiles++
          } catch (err) {
            // A file that is already gone is fine; anything else keeps the row so it is retried next run
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
              log('error', SCOPE, 'failed to delete file, will retry next run', { id: row.id, filePath: row.filePath, error: err })
              failed++
              continue
            }
            log('warn', SCOPE, 'file already missing, removing link anyway', { id: row.id, filePath: row.filePath })
          }
        }
        await db.delete(links).where(eq(links.id, row.id))
        log('debug', SCOPE, 'expired link deleted', { id: row.id, hadFile: !!row.filePath })
        deletedLinks++
        progressed = true
      }

      // Every row in the batch failed: stop instead of looping on the same rows
      if (!progressed) break
    }

    const summary = { deletedLinks, deletedFiles, failed }
    if (failed > 0) log('warn', SCOPE, 'cleanup finished with failures', summary)
    else log(deletedLinks > 0 ? 'info' : 'debug', SCOPE, 'cleanup finished', summary)
    return { result: { deletedLinks, deletedFiles, failed } }
  }
})
