import { createAccessControl } from 'better-auth/plugins/access'
import { defaultStatements } from 'better-auth/plugins/admin/access'

// Mirror apps/api/src/auth/permissions.ts so client permission checks match the API.
const statements = {
  ...defaultStatements,
  worksheet: ['create', 'read', 'update', 'delete'],
  question: ['create', 'read', 'update', 'delete'],
  unit: ['create', 'read', 'update', 'delete'],
  track: ['create', 'read', 'update', 'delete'],
  submission: ['read'],
  badge: ['create', 'read', 'update', 'delete'],
  badgeSetting: ['read', 'update'],
  teacherStudent: ['request', 'list', 'approve', 'reject'],
} as const

export const ac = createAccessControl(statements)

export const adminAc = ac.newRole({
  ...defaultStatements,
  worksheet: [...statements.worksheet],
  question: [...statements.question],
  unit: [...statements.unit],
  track: [...statements.track],
  submission: [...statements.submission],
  badge: [...statements.badge],
  badgeSetting: [...statements.badgeSetting],
  teacherStudent: [...statements.teacherStudent],
})

export const teacherAc = ac.newRole({
  worksheet: [...statements.worksheet],
  question: [...statements.question],
  unit: [...statements.unit],
  track: [...statements.track],
  submission: [...statements.submission],
  teacherStudent: [...statements.teacherStudent],
})

export const userAc = ac.newRole({
  user: [],
  session: [],
  worksheet: [],
  question: [],
  unit: [],
  track: [],
  submission: [],
  badge: [],
  badgeSetting: [],
  teacherStudent: [],
})

export const roles = {
  user: userAc,
  teacher: teacherAc,
  admin: adminAc,
}
