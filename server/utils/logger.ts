import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs'
import { redactCredentialPath } from '../../shared/credential-paths'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
// The logs API moved into @opentelemetry/api with the 3.0 SDK.
import { logs, SeverityNumber } from '@opentelemetry/api'
import type { Attributes } from '@opentelemetry/api'
import { resourceFromAttributes } from '@opentelemetry/resources'
import type { H3Event } from 'h3'
import { version as APP_VERSION } from '../../package.json'

interface LogContext {
  posthog_distinct_id?: string
  org_id?: string
  [key: string]: string | number | boolean | null | undefined
}

let loggerProvider: LoggerProvider | null = null

// ─────────────────────────────────────────────
// stdout sink — the on-prem log path
// ─────────────────────────────────────────────
//
// Until this existed, every structured log in the app went to exactly one
// place: PostHog, over OTLP, and only when POSTHOG_PUBLIC_KEY was set. On a
// customer's own deployment that means the logs went *nowhere* — there was no
// way to get them into Splunk, Loki or a file shipper, and a regulated shop
// will not accept "our analytics vendor has them" as an answer. Diagnosing an
// on-prem instance without application logs is guesswork.
//
// LOG_FORMAT=json writes one JSON object per line to stdout, which is where
// every container log pipeline already looks. The OTLP export is unchanged and
// independent: hosted keeps sending to PostHog, on-prem writes to stdout, and
// a deployment that wants both gets both.

const SEVERITY_ORDER = { debug: 10, info: 20, warn: 30, error: 40 } as const
type LogLevel = keyof typeof SEVERITY_ORDER

let stdoutSink: { enabled: boolean, minLevel: number } | null = null

function getStdoutSink(): { enabled: boolean, minLevel: number } {
  if (stdoutSink) return stdoutSink
  // Read through the validated schema, but tolerate the pre-boot case where
  // env parsing has not happened yet: logging must never be the thing that
  // prevents a server from starting up enough to tell you why it failed.
  let format = 'pretty'
  let level: LogLevel = 'info'
  try {
    format = env.LOG_FORMAT
    level = env.LOG_LEVEL
  }
  catch {
    format = process.env.LOG_FORMAT === 'json' ? 'json' : 'pretty'
  }
  stdoutSink = {
    enabled: format === 'json',
    minLevel: SEVERITY_ORDER[level] ?? SEVERITY_ORDER.info,
  }
  return stdoutSink
}

/** @internal Test seam — forces the sink to be re-read from the environment. */
export function resetLogSinkCache(): void {
  stdoutSink = null
}

function writeStdout(level: LogLevel, body: string, attributes?: LogContext): void {
  const sink = getStdoutSink()
  if (!sink.enabled) return
  if (SEVERITY_ORDER[level] < sink.minLevel) return

  try {
    // Field names follow the widely-supported subset (ts/level/msg) so this
    // parses in Loki, Elastic and Splunk without a custom pipeline.
    process.stdout.write(`${JSON.stringify({
      ts: new Date().toISOString(),
      level,
      msg: body,
      service: 'reqcore',
      version: APP_VERSION,
      ...attributes,
    })}\n`)
  }
  catch {
    // Logging must never break the primary operation.
  }
}

/**
 * Initialize the OpenTelemetry LoggerProvider that sends structured logs to
 * PostHog via OTLP HTTP. Independent of the stdout sink above — this is the
 * hosted path, that one is the on-prem path, and either can be off.
 *
 * Call once during server startup (Nitro plugin). Subsequent calls are no-ops.
 */
export function initLoggerProvider(): void {
  if (loggerProvider) return

  // isTelemetryEnabled() rather than a bare key check: OFFLINE_MODE must win
  // over a POSTHOG_PUBLIC_KEY inherited from a copied .env, or an air-gapped
  // instance would sit there retrying OTLP exports to the internet forever.
  if (!isTelemetryEnabled()) return

  const token = process.env.POSTHOG_PUBLIC_KEY
  if (!token) return

  const host = process.env.POSTHOG_HOST || 'https://eu.i.posthog.com'

  loggerProvider = new LoggerProvider({
    resource: resourceFromAttributes({
      'service.name': 'reqcore',
      'service.version': APP_VERSION,
      'deployment.environment': process.env.RAILWAY_ENVIRONMENT_NAME || 'development',
    }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host}/i/v1/logs`,
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }),
      }),
    ],
  })

  logs.setGlobalLoggerProvider(loggerProvider)
}

/**
 * Flush pending logs and shut down the provider.
 * Call during server shutdown so buffered logs aren't lost.
 */
export async function shutdownLoggerProvider(): Promise<void> {
  if (!loggerProvider) return
  await loggerProvider.forceFlush()
  await loggerProvider.shutdown()
  loggerProvider = null
}

// ─────────────────────────────────────────────
// Convenience logger — wraps the OTel API
// ─────────────────────────────────────────────

function getLogger() {
  return logs.getLogger('reqcore')
}

/**
 * Emit an INFO-level structured log to every configured sink: the JSON
 * stdout sink (LOG_FORMAT=json) and/or PostHog via OTLP.
 */
export function logInfo(body: string, attributes?: LogContext): void {
  writeStdout('info', body, attributes)
  try {
    getLogger().emit({
      severityNumber: SeverityNumber.INFO,
      severityText: 'INFO',
      body,
      attributes: attributes as Attributes,
    })
  }
  catch {
    // Logging must never break the primary operation
  }
}

/** Emit a WARN-level structured log to every configured sink. */
export function logWarn(body: string, attributes?: LogContext): void {
  writeStdout('warn', body, attributes)
  try {
    getLogger().emit({
      severityNumber: SeverityNumber.WARN,
      severityText: 'WARN',
      body,
      attributes: attributes as Attributes,
    })
  }
  catch {
    // Logging must never break the primary operation
  }
}

/** Emit an ERROR-level structured log to every configured sink. */
export function logError(body: string, attributes?: LogContext): void {
  writeStdout('error', body, attributes)
  try {
    getLogger().emit({
      severityNumber: SeverityNumber.ERROR,
      severityText: 'ERROR',
      body,
      attributes: attributes as Attributes,
    })
  }
  catch {
    // Logging must never break the primary operation
  }
}

/**
 * Emit a DEBUG-level structured log to every configured sink.
 *
 * Suppressed unless LOG_LEVEL=debug. Available in production on purpose: on
 * an air-gapped instance we cannot attach a debugger or read a dashboard, so
 * "turn the log level up and send me a doctor bundle" is often the only
 * diagnostic channel that exists.
 */
export function logDebug(body: string, attributes?: LogContext): void {
  writeStdout('debug', body, attributes)
  try {
    getLogger().emit({
      severityNumber: SeverityNumber.DEBUG,
      severityText: 'DEBUG',
      body,
      attributes: attributes as Attributes,
    })
  }
  catch {
    // Logging must never break the primary operation
  }
}

// ─────────────────────────────────────────────
// Path redaction
// ─────────────────────────────────────────────
//
// Some routes carry a bearer credential as a path segment. `/api/invite-links/
// info/<token>` is the worst case: that 64-hex token is valid for up to 30
// days, may carry the `admin` role, and the /join/<token> page fetches it on
// every load. Logging the path verbatim ships a live workspace credential to
// PostHog Logs, where anyone with project read access can lift it.
//
// Every log site that records a request path goes through redactRequestPath().
// Note this only covers *our* logs — the token is still a path segment, so it
// also lands in reverse-proxy access logs. Fixing that means moving the token
// out of the URL entirely.


// Backstop for anything not on the list above. Our own identifiers are UUIDs
// (hyphenated, so they never match) while generated secrets in this codebase
// are long unbroken hex strings — randomBytes(32).toString('hex') and friends.
const TOKEN_SHAPED_SEGMENT = /\/[0-9a-f]{32,}(?=\/|$)/gi

/**
 * Replace credential path segments with a placeholder before a path is logged.
 * Shape is preserved so routes stay distinguishable in log search.
 */
export function redactRequestPath(path: string): string {
  // Known credential routes first (manage, talent-bank, referral, invite
  // links — see shared/credential-paths.ts), then the token-shaped backstop.
  const known = redactCredentialPath(path)
  if (known !== path) return known
  return path.replace(TOKEN_SHAPED_SEGMENT, '/[redacted]')
}

/**
 * Extract common request attributes from an H3 event for wide-event logging.
 * Includes PostHog session_id for Session Replay linking when available.
 */
export function requestAttributes(event: H3Event): Record<string, string | undefined> {
  const headers = getHeaders(event)
  // Extract PostHog session_id from the cookie for Session Replay linking.
  // The ph_<project>_posthog cookie stores a JSON blob; $sesid contains the
  // active session ID.  We also extract the distinct_id for identity linking.
  let sessionId: string | undefined
  let cookieDistinctId: string | undefined
  try {
    const phCookie = getCookie(event, 'ph_reqcore_posthog')
    if (phCookie) {
      const parsed = JSON.parse(phCookie)
      sessionId = parsed?.$sesid?.[1]
      cookieDistinctId = parsed?.distinct_id
    }
  }
  catch {
    // Cookie may be missing or malformed — non-critical
  }
  return {
    http_method: getMethod(event),
    http_path: redactRequestPath(getRequestURL(event).pathname),
    user_agent: headers['user-agent'],
    ...(sessionId ? { '$session_id': sessionId } : {}),
    ...(cookieDistinctId ? { posthog_distinct_id: cookieDistinctId } : {}),
  }
}

interface SessionInfo {
  user: { id: string }
  session: { activeOrganizationId: string }
}

/**
 * Build a wide-event log for a completed API request.
 * Follows PostHog best practices: one structured log per request with full context.
 */
export function logApiRequest(
  event: H3Event,
  session: SessionInfo | null,
  body: string,
  extra?: Record<string, unknown>,
): void {
  logInfo(body, {
    ...requestAttributes(event),
    posthog_distinct_id: session?.user?.id,
    org_id: session?.session?.activeOrganizationId,
    ...extra,
  })
}

/**
 * Log an API error as a wide event with full request context.
 */
export function logApiError(
  event: H3Event,
  session: SessionInfo | null,
  body: string,
  extra?: Record<string, unknown>,
): void {
  logError(body, {
    ...requestAttributes(event),
    posthog_distinct_id: session?.user?.id,
    org_id: session?.session?.activeOrganizationId,
    ...extra,
  })
}
