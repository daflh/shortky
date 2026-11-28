/**
 * Logging for shortky (auto-imported in server code as `log`).
 *
 *   2026-11-27T10:15:30.123Z INFO  [shortky:links] created {"alias":"abc"}
 *
 * Env: LOG_LEVEL = debug (default) | info | warn | error.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const
export type LogLevel = keyof typeof LEVELS

const SENSITIVE_KEY = /token|password|secret|authorization|cookie|api[-_]?key|private/i
const MAX_STRING = 2000

function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') {
    const clean = value.replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [redacted]')
    return clean.length > MAX_STRING ? `${clean.slice(0, MAX_STRING)}…(+${clean.length - MAX_STRING} chars)` : clean
  }
  if (typeof value !== 'object') return value
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack }
  if (Buffer.isBuffer(value)) return `[Buffer ${value.byteLength} bytes]`
  if (depth >= 5) return '[max depth]'
  if (Array.isArray(value)) return value.slice(0, 50).map(v => sanitize(v, depth + 1))

  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEY.test(k) && v ? '[redacted]' : sanitize(v, depth + 1)])
  )
}

export function log(level: LogLevel, scope: string, message: string, data?: unknown) {
  const min = LEVELS[(process.env.LOG_LEVEL ?? 'debug').toLowerCase() as LogLevel] ?? LEVELS.debug
  if (LEVELS[level] < min) return

  let tail = ''
  if (data !== undefined) {
    try {
      tail = ` ${JSON.stringify(sanitize(data))}`
    } catch {
      tail = ' [unserializable]'
    }
  }

  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${message}${tail}`
  if (level === 'warn' || level === 'error') console.error(line)
  else console.log(line)
}
