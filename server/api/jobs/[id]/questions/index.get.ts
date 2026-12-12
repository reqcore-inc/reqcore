import { eq, and, asc, count } from 'drizzle-orm'
import { jobQuestion, questionResponse } from '../../../../database/schema'
import { jobIdParamSchema } from '../../../../utils/schemas/jobQuestion'
import { protectedTraitCategoriesIn } from '~~/shared/protected-traits'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['read'] })
  const orgId = session.session.activeOrganizationId

  const { id: jobId } = await getValidatedRouterParams(event, jobIdParamSchema.parse)
  await requireJobAccess(event, session, jobId, 'view')

  const questions = await db.query.jobQuestion.findMany({
    where: and(eq(jobQuestion.jobId, jobId), eq(jobQuestion.organizationId, orgId)),
    orderBy: [asc(jobQuestion.displayOrder), asc(jobQuestion.createdAt)],
    columns: {
      id: true,
      jobId: true,
      type: true,
      label: true,
      description: true,
      required: true,
      options: true,
      displayOrder: true,
      showIf: true,
      fileKinds: true,
      createdAt: true,
      updatedAt: true,
    },
  })

  // Applicant answers cascade when a question is deleted, so the builder needs
  // the real count to warn about what a bulk replace would destroy.
  const answerCounts = await db
    .select({ questionId: questionResponse.questionId, total: count() })
    .from(questionResponse)
    .innerJoin(jobQuestion, eq(questionResponse.questionId, jobQuestion.id))
    .where(and(eq(jobQuestion.jobId, jobId), eq(jobQuestion.organizationId, orgId)))
    .groupBy(questionResponse.questionId)

  const answerCountByQuestion = new Map(answerCounts.map(row => [row.questionId, row.total]))

  // Derived on read, like responseCount: a question imported or generated
  // before this check existed has to warn when the builder next opens it, and
  // storing the verdict would leave it stale the moment the label is edited.
  return questions.map(question => ({
    ...question,
    responseCount: answerCountByQuestion.get(question.id) ?? 0,
    protectedTraitCategories: protectedTraitCategoriesIn(
      `${question.label}\n${question.description ?? ''}`,
    ),
  }))
})
