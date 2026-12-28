import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

// Custom statements for worksheet authoring, learner data, and teacher flows.
const statements = {
  ...defaultStatements,
  worksheet: ["create", "read", "update", "delete"],
  question: ["create", "read", "update", "delete"],
  unit: ["create", "read", "update", "delete"],
  track: ["create", "read", "update", "delete"],
  submission: ["read"],
  badge: ["create", "read", "update", "delete"],
  badgeSetting: ["read", "update"],
  teacherStudent: ["request", "list", "approve", "reject"],
} as const;

export const ac = createAccessControl(statements);

// Admin has all admin-plugin actions and all custom actions.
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
});

// Teacher can author content, read submissions, and manage requests.
export const teacherAc = ac.newRole({
  worksheet: [...statements.worksheet],
  question: [...statements.question],
  unit: [...statements.unit],
  track: [...statements.track],
  submission: [...statements.submission],
  teacherStudent: [...statements.teacherStudent],
});

// User has no admin or authoring actions.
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
});

export const roles = {
  user: userAc,
  teacher: teacherAc,
  admin: adminAc,
};
