/**
 * Private notes: a comment visible to its author only — not teammates, not
 * admins or owners, and not the assistant when someone else is asking.
 *
 * Pins the rule itself, the SQL it compiles to, and that every read path
 * goes through it (so a new route cannot quietly skip the filter).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import {
  PRIVATE_NOTE_ACTIVITY_FLAG,
  activityHidesPrivateNotesFrom,
  canSeeComment,
  commentVisibleTo,
} from '../../server/utils/commentVisibility'
import { createCommentSchema, updateCommentSchema } from '../../server/utils/schemas/comment'
import { inThisEdition } from '../edition'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')
const dialect = new PgDialect()

const targetId = '3f2b8e9a-1c4d-4e5f-8a6b-7c8d9e0f1a2b'

describe('canSeeComment', () => {
  it('shows shared comments to everyone', () => {
    expect(canSeeComment({ isPrivate: false, authorId: 'alice' }, 'bob')).toBe(true)
  })

  it('shows a private note to its author', () => {
    expect(canSeeComment({ isPrivate: true, authorId: 'alice' }, 'alice')).toBe(true)
  })

  it('hides a private note from everyone else, whatever their role', () => {
    // There is no role parameter on purpose: admins and owners get no bypass.
    expect(canSeeComment({ isPrivate: true, authorId: 'alice' }, 'bob')).toBe(false)
  })
})

describe('comment visibility SQL', () => {
  it('filters to shared notes or the caller\'s own', () => {
    const { sql, params } = dialect.sqlToQuery(commentVisibleTo('user-1'))
    expect(sql).toContain('"comment"."is_private"')
    expect(sql).toContain('"comment"."author_id"')
    expect(sql).toMatch(/ or /i)
    expect(params).toEqual([false, 'user-1'])
  })

  it('drops other people\'s private-note activity, keeps everything else', () => {
    const { sql, params } = dialect.sqlToQuery(activityHidesPrivateNotesFrom('user-1'))
    expect(sql).toContain('"activity_log"."action" <>')
    expect(sql).toContain('is distinct from \'true\'')
    expect(sql).toContain('"activity_log"."actor_id"')
    expect(params).toEqual(['comment_added', PRIVATE_NOTE_ACTIVITY_FLAG, 'user-1'])
  })
})

describe('comment schemas', () => {
  it('creates shared notes by default', () => {
    const parsed = createCommentSchema.parse({ targetType: 'application', targetId, body: 'Strong fit' })
    expect(parsed.isPrivate).toBe(false)
  })

  it('accepts a private note', () => {
    const parsed = createCommentSchema.parse({ targetType: 'application', targetId, body: 'My take', isPrivate: true })
    expect(parsed.isPrivate).toBe(true)
  })

  it('leaves visibility untouched on edit unless asked', () => {
    expect(updateCommentSchema.parse({ body: 'edited' }).isPrivate).toBeUndefined()
    expect(updateCommentSchema.parse({ body: 'edited', isPrivate: false }).isPrivate).toBe(false)
  })

  it('rejects a non-boolean flag', () => {
    expect(() => createCommentSchema.parse({ targetType: 'job', targetId, body: 'x', isPrivate: 'yes' })).toThrow()
  })
})

describe('every read path applies the rule', () => {
  it('list endpoint filters by visibility', () => {
    expect(read('server/api/comments/index.get.ts')).toContain('commentVisibleTo(session.user.id)')
  })

  it('edit and delete treat someone else\'s private note as not found', () => {
    for (const route of ['server/api/comments/[id].patch.ts', 'server/api/comments/[id].delete.ts']) {
      const src = read(route)
      expect(src, route).toContain('!canSeeComment(existing, session.user.id)')
      expect(src, route).toContain('isPrivate: true')
    }
  })

  it('creation flags the activity row so timelines can hide it', () => {
    expect(read('server/api/comments/index.post.ts')).toContain('[PRIVATE_NOTE_ACTIVITY_FLAG]: true')
  })

  it('both timelines hide other people\'s private-note activity', () => {
    for (const route of inThisEdition(['ee/server/api/activity-log/timeline.get.ts', 'server/api/activity-log/candidate-timeline.get.ts'])) {
      expect(read(route), route).toContain('activityHidesPrivateNotesFrom(session.user.id)')
    }
  })

  it('the assistant only sees notes the asking member can see', () => {
    expect(read('server/utils/ai/chatTools.ts')).toContain('commentVisibleTo(ctx.access.userId)')
  })

  it('no other server code reads comment rows unfiltered', () => {
    // Allow-list of files that read `comment` on purpose: the routes above,
    // the GDPR export (includes private notes by design) and erasure (deletes all).
    const allowed = new Set([
      'server/api/comments/index.get.ts',
      'server/api/comments/[id].patch.ts',
      'server/api/comments/[id].delete.ts',
      'server/utils/ai/chatTools.ts',
      'server/api/candidates/[id]/export.get.ts',
      'server/utils/erasure.ts',
    ])
    const root = resolve(__dirname, '../..')
    const readers = inThisEdition(['server', 'ee/server'])
      .flatMap(dir => readdirSync(resolve(root, dir), { recursive: true, encoding: 'utf8' })
        .map(file => `${dir}/${file}`))
      .filter(file => file.endsWith('.ts') && !file.startsWith('server/scripts/'))
      .filter(file => /db\.query\.comment\b|\.from\(comment\)/.test(read(file)))

    expect(readers.length).toBeGreaterThan(0)
    for (const file of readers) {
      expect(allowed, `${file} reads comments: filter it with commentVisibleTo or add it here deliberately`).toContain(file)
    }
    expect(read('server/api/candidates/[id]/export.get.ts')).toContain('Includes private notes on purpose')
  })
})

describe('notes UI contract', () => {
  it('note authors carry their org portrait, not just the account image', () => {
    const src = read('server/api/comments/index.get.ts')
    expect(src).toContain('.leftJoin(memberProfile')
    expect(src).toContain('resolveMemberImage(')
  })

  it('sharing or un-sharing a note is not an edit', () => {
    expect(read('server/api/comments/[id].patch.ts'))
      .toContain('...(body.body !== existing.body && { updatedAt: new Date() })')
  })

  it('private notes are tinted amber, team notes are not', async () => {
    const { noteSurfaceClass } = await import('../../app/utils/notes')
    expect(noteSurfaceClass(true)).toContain('warning')
    expect(noteSurfaceClass(false)).not.toContain('warning')
  })

  it('the editor never lets a label wrap into the button', () => {
    const src = read('app/components/NoteEditor.vue')
    expect(src).toContain('class="@container"')
    // The full label only appears once the card is wide enough.
    expect(src).toContain('<span class="@md:hidden">')
    expect(src.match(/whitespace-nowrap/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it('both notes panels use the shared editor, author header and amber surface', () => {
    for (const file of ['app/components/ApplicationDetail.vue', 'app/pages/dashboard/jobs/[id]/index.vue']) {
      const src = read(file)
      expect(src, file).toContain('v-model:private="noteDraftPrivate"')
      expect(src, file).toContain('mode="edit"')
      expect(src, file).toContain('<NoteAuthor')
      expect(src, file).toContain('noteSurfaceClass(note.isPrivate)')
    }
  })

  it('every dashboard.notes key used in the app exists in en and nb', () => {
    const used = new Set<string>()
    for (const file of [
      'app/components/ApplicationDetail.vue',
      'app/pages/dashboard/jobs/[id]/index.vue',
      'app/components/NoteVisibilityToggle.vue',
      'app/components/NoteAuthor.vue',
      'app/components/NoteEditor.vue',
    ]) {
      for (const m of read(file).matchAll(/dashboard\.notes\.([a-zA-Z]+)/g)) used.add(m[1]!)
    }
    expect(used.size).toBeGreaterThan(5)
    for (const locale of ['en', 'nb']) {
      const notes = JSON.parse(read(`i18n/locales/${locale}.json`)).dashboard.notes
      for (const key of used) expect(notes?.[key], `${locale}: dashboard.notes.${key}`).toBeTruthy()
    }
  })
})
