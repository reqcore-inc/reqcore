import { z } from 'zod'
import { DEPARTMENT_NAME_MAX_LENGTH, DEPARTMENT_ROLES, JOB_ROLES } from '../../../shared/access'
import { ASSIGNABLE_ORG_ROLES } from '../../../shared/permissions'

// Better Auth user ids are not UUIDs, so they are validated as opaque strings.
const userIdSchema = z.string().trim().min(1).max(64)
const departmentIdSchema = z.string().uuid()

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(DEPARTMENT_NAME_MAX_LENGTH),
  parentId: departmentIdSchema.nullable().optional().default(null),
})

export const updateDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(DEPARTMENT_NAME_MAX_LENGTH).optional(),
  parentId: departmentIdSchema.nullable().optional(),
})

const granteeFields = {
  userId: userIdSchema.optional(),
  email: z.string().trim().email().max(255).optional(),
  /** Org role for someone who has to be invited first. Defaults per grant role. */
  orgRole: z.enum(ASSIGNABLE_ORG_ROLES).optional(),
}

export const addDepartmentMemberSchema = z.object({
  ...granteeFields,
  role: z.enum(DEPARTMENT_ROLES),
}).refine(v => v.userId || v.email, { message: 'A member or an email address is required' })

export const addJobMemberSchema = z.object({
  ...granteeFields,
  role: z.enum(JOB_ROLES),
}).refine(v => v.userId || v.email, { message: 'A member or an email address is required' })

export const grantIdParamSchema = z.object({
  memberId: z.string().uuid(),
})

export const departmentIdParamSchema = z.object({
  id: departmentIdSchema,
})
