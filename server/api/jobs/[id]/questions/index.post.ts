import { jobQuestion } from '../../../../database/schema'
import { jobIdParamSchema, createQuestionSchema } from '../../../../utils/schemas/jobQuestion'
import { normalizeFileKinds } from '../../../../../shared/applicant-file-kinds'

export default defineEventHandler(async (event) => {
  const session = await requirePermission(event, { job: ['update'] })
  const orgId = session.session.activeOrganizationId

  const { id: jobId } = await getValidatedRouterParams(event, jobIdParamSchema.parse)
  const body = await readValidatedBody(event, createQuestionSchema.parse)
  await requireJobAccess(event, session, jobId, 'manage')

  const showIf = body.showIf
    ? await validateQuestionCondition(orgId, jobId, null, body.showIf)
    : null

  const [created] = await db.insert(jobQuestion).values({
    organizationId: orgId,
    jobId,
    type: body.type,
    label: body.label,
    description: body.description,
    required: body.required,
    options: body.options,
    displayOrder: body.displayOrder,
    showIf,
    fileKinds: body.type === 'file_upload' ? normalizeFileKinds(body.fileKinds) : null,
  }).returning({
    id: jobQuestion.id,
    jobId: jobQuestion.jobId,
    type: jobQuestion.type,
    label: jobQuestion.label,
    description: jobQuestion.description,
    required: jobQuestion.required,
    options: jobQuestion.options,
    displayOrder: jobQuestion.displayOrder,
    showIf: jobQuestion.showIf,
    fileKinds: jobQuestion.fileKinds,
    createdAt: jobQuestion.createdAt,
    updatedAt: jobQuestion.updatedAt,
  })

  setResponseStatus(event, 201)
  return created
})
