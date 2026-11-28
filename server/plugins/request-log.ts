/**
 * Request/response logging for shortky (see utils/log.ts).
 *
 * Bodies: uploads are multipart (files, pasted text, passwords), so the request
 * body is only described, never printed - the handlers log the fields they care
 * about themselves, minus content. JSON responses are logged in full, except
 * those that carry the shared content itself (fetching or unlocking a link).
 */
import { log } from '../utils/log'

const startTimes = new WeakMap<object, number>()

// Fetching or unlocking a link returns the content a visitor asked for.
const carriesContent = (method: string, path: string) =>
  (method === 'GET' && /^\/api\/links\/[^/]+(\/file)?$/.test(path) && path !== '/api/links/recent')
  || path.endsWith('/unlock')

export default defineNitroPlugin((nitroApp) => {
  log('info', 'shortky', 'shortky server starting', { logLevel: process.env.LOG_LEVEL ?? 'debug', pid: process.pid })

  nitroApp.hooks.hook('request', (event) => {
    const path = getRequestURL(event).pathname
    if (!path.startsWith('/api/')) return

    startTimes.set(event, performance.now())

    const query = getQuery(event)
    log('info', 'shortky:http', `→ ${event.method} ${path}`, {
      query: Object.keys(query).length ? query : undefined,
      ip: getRequestIP(event, { xForwardedFor: true }),
      contentType: getRequestHeader(event, 'content-type'),
      contentLength: getRequestHeader(event, 'content-length'),
      userAgent: getRequestHeader(event, 'user-agent')
    })
  })

  nitroApp.hooks.hook('afterResponse', (event, response) => {
    const path = getRequestURL(event).pathname
    if (!path.startsWith('/api/')) return

    const status = getResponseStatus(event)
    const started = startTimes.get(event)
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info'

    log(level, 'shortky:http', `← ${event.method} ${path} ${status}`, {
      ms: started === undefined ? undefined : Math.round(performance.now() - started),
      body: carriesContent(event.method, path) ? '[omitted: link content]' : response?.body
    })
  })

  nitroApp.hooks.hook('error', (error, context) => {
    const event = context?.event
    log('error', 'shortky', `unhandled error${event ? ` in ${event.method} ${getRequestURL(event).pathname}` : ''}`, error)
  })
})
