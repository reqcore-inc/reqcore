import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown) => Promise<unknown>

let handler: Handler

beforeAll(async () => {
  vi.stubGlobal('defineEventHandler', (value: Handler) => value)
  handler = (await import('../../server/api/applications/[id].delete')).default as Handler
})

function httpError(input: { statusCode: number, statusMessage: string }) {
  return Object.assign(new Error(input.statusMessage), input)
}

function makeDb(options: {
  applicationExists?: boolean
  interviews?: Array<{
    id: string
    status: 'scheduled' | 'completed' | 'cancelled' | 'no_show'
    invitationSentAt: Date | null
    googleCalendarEventId: string | null
    createdById: string
  }>
  attachmentKeys?: string[]
  /** Comment / property / activity-log rows the pre-scan should report. */
  comments?: unknown[]
  properties?: unknown[]
  activityLogs?: unknown[]
  chatbotMessages?: Array<{ id: string, conversationId: string }>
} = {}) {
  const txDelete = vi.fn(() => ({
    where: vi.fn(() => Object.assign(Promise.resolve(), {
      returning: vi.fn(async () => [{ id: 'application-1' }]),
    })),
  }))
  const txUpdateWhere = vi.fn(async () => {})
  const txUpdateSet = vi.fn(() => ({ where: txUpdateWhere }))
  const txUpdate = vi.fn(() => ({ set: txUpdateSet }))
  const txExecute = vi.fn(async () => {})
  const txQuery = {
    chatbotMessageEntityReference: {
      findMany: vi.fn(async () => (options.chatbotMessages ?? []).map(row => ({ messageId: row.id }))),
    },
    chatbotMessage: {
      findMany: vi.fn(async () => options.chatbotMessages ?? []),
    },
  }
  const transaction = vi.fn(async (callback: (tx: unknown) => Promise<void>) => {
    await callback({ delete: txDelete, update: txUpdate, query: txQuery, execute: txExecute })
  })

  // Pre-scan order in eraseApplication: comments, properties, activity logs.
  const selectResults = [options.comments ?? [], options.properties ?? [], options.activityLogs ?? []]
  let selectIdx = 0
  const select = vi.fn(() => ({
    from: vi.fn(() => ({
      where: vi.fn(async () => selectResults[selectIdx++] ?? []),
    })),
  }))

  return {
    txDelete,
    txUpdate,
    transaction,
    db: {
      query: {
        application: {
          findFirst: vi.fn(async () => options.applicationExists === false ? undefined : { id: 'application-1' }),
        },
        // No award on the application: the award guard and the award-file
        // sweep in eraseApplication both find nothing.
        award: {
          findFirst: vi.fn(async () => undefined),
          findMany: vi.fn(async () => []),
        },
        interview: {
          findMany: vi.fn(async () => options.interviews ?? []),
        },
        candidateConversation: {
          findMany: vi.fn(async () => options.attachmentKeys?.length ? [{ id: 'conversation-1' }] : []),
        },
        candidateMessage: {
          findMany: vi.fn(async () => options.attachmentKeys?.length ? [{ id: 'message-1' }] : []),
        },
        candidateMessageAttachment: {
          findMany: vi.fn(async () => (options.attachmentKeys ?? []).map(storageKey => ({ storageKey }))),
        },
        chatbotMessageEntityReference: {
          findMany: vi.fn(async () => (options.chatbotMessages ?? []).map(row => ({ messageId: row.id }))),
        },
        chatbotMessage: {
          findMany: vi.fn(async () => options.chatbotMessages ?? []),
        },
      },
      select,
      transaction,
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('requirePermission', vi.fn(async () => ({
    session: { activeOrganizationId: 'org-1' },
    user: { id: 'user-1' },
  })))
  vi.stubGlobal('getValidatedRouterParams', vi.fn(async () => ({ id: 'application-1' })))
  // Row-level reach is covered by tests/unit/access-rules.test.ts and the
  // route guard; here it resolves so the deletion path itself is exercised.
  vi.stubGlobal('requireApplicationAccess', vi.fn(async () => ({
    application: { id: 'application-1', jobId: 'job-1', candidateId: 'candidate-1', status: 'new' },
    job: { id: 'job-1', organizationId: 'org-1', departmentId: null, title: 'Job', status: 'open' },
    actions: new Set(['view', 'decide']),
  })))
  vi.stubGlobal('createError', httpError)
  vi.stubGlobal('setResponseStatus', vi.fn())
  vi.stubGlobal('recordActivity', vi.fn())
  vi.stubGlobal('deleteFromS3', vi.fn(async () => {}))
  vi.stubGlobal('logInfo', vi.fn())
  vi.stubGlobal('logWarn', vi.fn())
  vi.stubGlobal('logError', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('DELETE /api/applications/:id', () => {
  it('requires application delete permission and removes the dependent graph transactionally', async () => {
    const mock = makeDb()
    vi.stubGlobal('db', mock.db)

    await expect(handler({})).resolves.toBeNull()

    expect(requirePermission).toHaveBeenCalledWith({}, { application: ['delete'] })
    expect(mock.transaction).toHaveBeenCalledOnce()
    // comments, property values, activity logs, and the application itself.
    // The activity-log delete is the one the route used to omit, leaving the
    // deleted application visible on the timeline (C4).
    expect(mock.txDelete).toHaveBeenCalledTimes(4)
    expect(setResponseStatus).toHaveBeenCalledWith({}, 204)
    expect(recordActivity).toHaveBeenCalledWith(expect.objectContaining({
      organizationId: 'org-1',
      action: 'deleted',
      resourceType: 'application',
      resourceId: 'application-1',
    }))
  })

  it('returns 404 without deleting when the application is outside the organization', async () => {
    const mock = makeDb({ applicationExists: false })
    vi.stubGlobal('db', mock.db)

    await expect(handler({})).rejects.toMatchObject({ statusCode: 404 })
    expect(mock.transaction).not.toHaveBeenCalled()
  })

  it('requires an invited scheduled interview to be cancelled first', async () => {
    const mock = makeDb({
      interviews: [{
        id: 'interview-1',
        status: 'scheduled',
        invitationSentAt: new Date(),
        googleCalendarEventId: null,
        createdById: 'user-1',
      }],
    })
    vi.stubGlobal('db', mock.db)

    await expect(handler({})).rejects.toMatchObject({ statusCode: 409 })
    expect(mock.transaction).not.toHaveBeenCalled()
  })

  it('deletes attachments from S3 BEFORE the database rows', async () => {
    const mock = makeDb({ attachmentKeys: ['applications/message.txt'] })
    vi.stubGlobal('db', mock.db)

    await expect(handler({})).resolves.toBeNull()

    expect(deleteFromS3).toHaveBeenCalledWith('applications/message.txt')
    expect(vi.mocked(deleteFromS3).mock.invocationCallOrder[0]!)
      .toBeLessThan(mock.transaction.mock.invocationCallOrder[0]!)
  })

  it('leaves the database intact when an attachment cannot be deleted from S3', async () => {
    // `storageKey` is the only handle on the object, so committing the delete
    // after a failed S3 call would orphan a file containing candidate data with
    // no way to ever find it again — an Art. 17 failure. Matches the ordering
    // invariant documented in server/utils/erasure.ts.
    const mock = makeDb({ attachmentKeys: ['applications/message.txt'] })
    vi.stubGlobal('db', mock.db)
    vi.mocked(deleteFromS3).mockRejectedValueOnce(new Error('storage unavailable'))

    await expect(handler({})).rejects.toMatchObject({ statusCode: 502 })

    expect(logWarn).toHaveBeenCalledWith(
      'application.attachment_delete_failed',
      expect.objectContaining({ application_id: 'application-1' }),
    )
    expect(mock.transaction).not.toHaveBeenCalled()
  })

  it('redacts chatbot messages that referenced the deleted application', async () => {
    const mock = makeDb({ chatbotMessages: [{ id: 'chat-1', conversationId: 'conv-1' }] })
    vi.stubGlobal('db', mock.db)

    await expect(handler({})).resolves.toBeNull()

    // Message content redacted, plus the conversation's cached preview cleared.
    expect(mock.txUpdate).toHaveBeenCalledTimes(2)
  })
})
