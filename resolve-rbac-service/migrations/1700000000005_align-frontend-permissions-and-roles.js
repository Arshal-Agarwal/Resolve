const PERMISSIONS = [
  ['DASHBOARD_READ', 'View the dashboard.'],
  ['ORG_READ', 'View organization profiles.'],
  ['ORG_CREATE', 'Create organizations.'],
  ['ORG_UPDATE', 'Update the current organization profile.'],
  ['ORG_ARCHIVE', 'Archive organizations.'],
  ['ORG_LIST', 'List organizations across the platform.'],
  ['ORG_READ_ALL', 'Read organization profiles across the platform.'],
  ['ORG_UPDATE_ALL', 'Update organization profiles across the platform.'],
  ['ORG_SUSPEND', 'Suspend or reactivate organizations.'],
  ['ORG_MEMBERSHIP_MANAGE', 'Manage explicit user access to this organization.'],
  ['USER_READ', 'View organization user details and lists.'],
  ['USER_CREATE', 'Create and invite organization users.'],
  ['USER_UPDATE', 'Update organization user profiles.'],
  ['USER_ARCHIVE', 'Deactivate or archive organization users.'],
  ['ROLE_READ', 'View roles, assignments, and the permission catalog.'],
  ['ROLE_MANAGE', 'Create, update, and delete custom roles and manage assignments.'],
  ['CASE_READ', 'View case details and case lists.'],
  ['CASE_CREATE', 'Create a new case.'],
  ['CASE_UPDATE', 'Update case fields.'],
  ['CASE_ASSIGN', 'Assign or reassign a case to a user or team.'],
  ['CASE_ARCHIVE', 'Archive a case without erasing its history.'],
  ['CASE_BLOCK', 'Block a case from advancing in its workflow.'],
  ['CASE_REOPEN', 'Reopen a resolved or archived case when authorized.'],
  ['TASK_READ', 'View task details and task lists.'],
  ['TASK_CREATE', 'Create a task under a case.'],
  ['TASK_UPDATE', 'Update task fields and completion state.'],
  ['TASK_DELETE', 'Delete or archive a task.'],
  ['TASK_ASSIGN', 'Assign or reassign a task to a user or team.'],
  ['WORKFLOW_READ', 'View workflow definitions and instances.'],
  ['WORKFLOW_CREATE', 'Create workflow definitions.'],
  ['WORKFLOW_UPDATE', 'Update workflow definitions.'],
  ['WORKFLOW_MANAGE', 'Manage workflow lifecycle and configuration.'],
  ['APPROVAL_READ', 'View approval requests and decisions.'],
  ['APPROVAL_REQUEST', 'Request an approval on a case.'],
  ['APPROVAL_APPROVE', 'Approve an assigned pending approval request.'],
  ['APPROVAL_REJECT', 'Reject an assigned pending approval request.'],
  ['DOCUMENT_READ', 'View document metadata and lists.'],
  ['DOCUMENT_UPLOAD', 'Upload a document.'],
  ['DOCUMENT_DOWNLOAD', 'Download a document.'],
  ['DOCUMENT_DELETE', 'Delete or archive a document.'],
  ['TEAM_READ', 'View team details and membership.'],
  ['TEAM_MANAGE', 'Create, update, or archive teams within a tenant.'],
  ['AUDIT_READ', 'Read immutable audit records.'],
  ['SECURITY_READ', 'View security operations and security events.'],
  ['NOTIFICATION_READ', 'View notifications.'],
  ['NOTIFICATION_MANAGE', 'Manage notification settings and delivery.'],
  ['AUTH_SETTINGS_MANAGE', 'Manage tenant-level authentication token settings.'],
  ['PLATFORM_ADMIN_ASSIGN', 'Assign the Platform Administrator role.'],
];

const FRONTEND_PERMISSION_MAP = [
  ['dashboard.view', 'DASHBOARD_READ'],
  ['organizations.view', 'ORG_READ'],
  ['organizations.create', 'ORG_CREATE'],
  ['organizations.edit', 'ORG_UPDATE'],
  ['organizations.delete', 'ORG_ARCHIVE'],
  ['users.view', 'USER_READ'],
  ['users.create', 'USER_CREATE'],
  ['users.edit', 'USER_UPDATE'],
  ['users.delete', 'USER_ARCHIVE'],
  ['roles.view', 'ROLE_READ'],
  ['roles.manage', 'ROLE_MANAGE'],
  ['cases.view', 'CASE_READ'],
  ['cases.create', 'CASE_CREATE'],
  ['cases.edit', 'CASE_UPDATE'],
  ['cases.assign', 'CASE_ASSIGN'],
  ['cases.delete', 'CASE_ARCHIVE'],
  ['case_tasks.view', 'TASK_READ'],
  ['case_tasks.create', 'TASK_CREATE'],
  ['case_tasks.edit', 'TASK_UPDATE'],
  ['case_tasks.delete', 'TASK_DELETE'],
  ['workflows.view', 'WORKFLOW_READ'],
  ['workflows.create', 'WORKFLOW_CREATE'],
  ['workflows.edit', 'WORKFLOW_UPDATE'],
  ['workflows.manage', 'WORKFLOW_MANAGE'],
  ['approvals.view', 'APPROVAL_READ'],
  ['approvals.request', 'APPROVAL_REQUEST'],
  ['approvals.approve', 'APPROVAL_APPROVE'],
  ['approvals.reject', 'APPROVAL_REJECT'],
  ['documents.view', 'DOCUMENT_READ'],
  ['documents.upload', 'DOCUMENT_UPLOAD'],
  ['documents.download', 'DOCUMENT_DOWNLOAD'],
  ['documents.delete', 'DOCUMENT_DELETE'],
  ['audit.view', 'AUDIT_READ'],
  ['security.view', 'SECURITY_READ'],
];

const LEGACY_PERMISSION_MAPPINGS = [
  ['CASE_DELETE', ['CASE_ARCHIVE']],
  ['CASE_APPROVE', ['APPROVAL_APPROVE', 'APPROVAL_REJECT']],
  ['TASK_COMPLETE', ['TASK_UPDATE']],
  ['APPROVAL_DECIDE', ['APPROVAL_APPROVE', 'APPROVAL_REJECT']],
  ['ORG_SETTINGS_MANAGE', ['ORG_UPDATE']],
  ['USER_MANAGE', ['USER_CREATE', 'USER_UPDATE', 'USER_ARCHIVE']],
  // The retired permission covered both listing and downloading documents.
  ['DOCUMENT_READ', ['DOCUMENT_DOWNLOAD']],
];

const BACKEND_ONLY_TENANT_PERMISSIONS = [
  'TEAM_READ',
  'TEAM_MANAGE',
  'TASK_ASSIGN',
  'CASE_BLOCK',
  'CASE_REOPEN',
  'NOTIFICATION_READ',
  'NOTIFICATION_MANAGE',
  'ORG_MEMBERSHIP_MANAGE',
  'AUTH_SETTINGS_MANAGE',
];

const ROLE_DEFINITIONS = [
  {
    frontendRoleId: 'role-platform-admin',
    name: 'PLATFORM_ADMIN',
    description: 'Platform-wide administration and oversight.',
    dataScopes: ['platform'],
    permissionCodes: PERMISSIONS.map(([code]) => code).filter((code) =>
      !['WORKFLOW_CREATE', 'WORKFLOW_UPDATE', 'WORKFLOW_MANAGE'].includes(code),
    ),
  },
  {
    frontendRoleId: 'role-org-admin',
    name: 'ORG_ADMIN',
    description: 'Administers users, teams, roles, and operations in one organization.',
    dataScopes: ['organization', 'team'],
    permissionCodes: [
      'DASHBOARD_READ',
      'USER_READ', 'USER_CREATE', 'USER_UPDATE', 'USER_ARCHIVE',
      'ROLE_READ', 'ROLE_MANAGE',
      'CASE_READ', 'CASE_CREATE', 'CASE_UPDATE', 'CASE_ASSIGN', 'CASE_ARCHIVE',
      'TASK_READ', 'TASK_CREATE', 'TASK_UPDATE', 'TASK_DELETE',
      'WORKFLOW_READ', 'WORKFLOW_CREATE', 'WORKFLOW_UPDATE', 'WORKFLOW_MANAGE',
      'APPROVAL_READ', 'APPROVAL_REQUEST', 'APPROVAL_APPROVE', 'APPROVAL_REJECT',
      'DOCUMENT_READ', 'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD', 'DOCUMENT_DELETE',
      'AUDIT_READ', 'SECURITY_READ',
      ...BACKEND_ONLY_TENANT_PERMISSIONS,
    ],
  },
  {
    frontendRoleId: 'role-security-analyst',
    name: 'SECURITY_ANALYST',
    description: 'Works assigned security cases and supporting evidence.',
    dataScopes: ['team', 'assigned'],
    permissionCodes: [
      'DASHBOARD_READ', 'CASE_READ',
      'TASK_READ', 'TASK_CREATE', 'TASK_UPDATE',
      'USER_READ', 'ROLE_READ',
      'WORKFLOW_READ', 'DOCUMENT_READ', 'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD',
      'APPROVAL_READ', 'APPROVAL_REQUEST', 'AUDIT_READ',
    ],
  },
  {
    frontendRoleId: 'role-case-manager',
    name: 'CASE_MANAGER',
    description: 'Creates and manages cases and related tasks.',
    dataScopes: ['organization', 'team', 'assigned', 'related'],
    permissionCodes: [
      'DASHBOARD_READ', 'CASE_READ', 'CASE_CREATE', 'CASE_UPDATE', 'CASE_ASSIGN',
      'TASK_READ', 'TASK_CREATE', 'TASK_UPDATE', 'TASK_DELETE',
      'USER_READ', 'ROLE_READ',
      'WORKFLOW_READ', 'DOCUMENT_READ', 'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD',
      'APPROVAL_READ', 'APPROVAL_REQUEST', 'AUDIT_READ',
    ],
  },
  {
    frontendRoleId: 'role-workflow-manager',
    name: 'WORKFLOW_MANAGER',
    description: 'Views workflow definitions and workflow tasks.',
    dataScopes: ['organization', 'related'],
    permissionCodes: [
      'DASHBOARD_READ', 'CASE_READ',
      'WORKFLOW_READ',
      'TASK_READ', 'DOCUMENT_READ', 'DOCUMENT_DOWNLOAD', 'AUDIT_READ',
    ],
  },
  {
    frontendRoleId: 'role-approval-manager',
    name: 'APPROVAL_MANAGER',
    description: 'Approves or rejects requests assigned to the user or approval role.',
    dataScopes: ['assigned', 'related'],
    permissionCodes: [
      'DASHBOARD_READ', 'CASE_READ', 'APPROVAL_READ', 'APPROVAL_APPROVE', 'APPROVAL_REJECT',
      'DOCUMENT_READ', 'DOCUMENT_DOWNLOAD', 'AUDIT_READ',
    ],
  },
  {
    frontendRoleId: 'role-compliance-analyst',
    name: 'COMPLIANCE_ANALYST',
    description: 'Reviews compliance cases, documents, and reports.',
    dataScopes: ['organization', 'team', 'assigned', 'related'],
    permissionCodes: [
      'DASHBOARD_READ', 'CASE_READ', 'CASE_UPDATE',
      'TASK_READ', 'TASK_UPDATE', 'WORKFLOW_READ',
      'DOCUMENT_READ', 'DOCUMENT_UPLOAD', 'DOCUMENT_DOWNLOAD', 'AUDIT_READ',
    ],
  },
  {
    frontendRoleId: 'role-auditor',
    name: 'AUDITOR',
    description: 'Read-only access to permitted operational and audit records.',
    dataScopes: ['organization', 'team', 'related'],
    permissionCodes: [
      'DASHBOARD_READ', 'CASE_READ', 'TASK_READ', 'WORKFLOW_READ', 'APPROVAL_READ',
      'DOCUMENT_READ', 'DOCUMENT_DOWNLOAD', 'AUDIT_READ',
    ],
  },
  {
    frontendRoleId: 'role-standard-user',
    name: 'STANDARD_USER',
    description: 'Access limited to self-service, assigned, and explicitly related records.',
    dataScopes: ['self', 'assigned', 'related'],
    permissionCodes: ['DASHBOARD_READ', 'CASE_READ', 'TASK_READ', 'DOCUMENT_READ', 'DOCUMENT_DOWNLOAD'],
  },
];

const ROLLBACK_PERMISSION_DEFINITIONS = [
  ['CASE_APPROVE', 'Approve or reject a case at the REVIEW stage.'],
  ['CASE_DELETE', 'Archive (soft-delete) a case.'],
  ['TASK_COMPLETE', 'Mark a task as completed.'],
  ['APPROVAL_DECIDE', 'Approve or reject a pending approval request.'],
  ['ORG_SETTINGS_MANAGE', 'Manage tenant-level organization settings.'],
];

const ROLLBACK_NEW_PERMISSION_CODES = [
  'DASHBOARD_READ',
  'ORG_READ',
  'ORG_ARCHIVE',
  'ROLE_READ',
  'CASE_ARCHIVE',
  'CASE_BLOCK',
  'CASE_REOPEN',
  'TASK_DELETE',
  'WORKFLOW_READ',
  'WORKFLOW_CREATE',
  'WORKFLOW_UPDATE',
  'WORKFLOW_MANAGE',
  'APPROVAL_READ',
  'APPROVAL_APPROVE',
  'APPROVAL_REJECT',
  'DOCUMENT_DOWNLOAD',
  'SECURITY_READ',
  'NOTIFICATION_READ',
  'NOTIFICATION_MANAGE',
];

const ROLLBACK_PERMISSION_CODES = [
  'CASE_CREATE', 'CASE_READ', 'CASE_UPDATE', 'CASE_ASSIGN', 'CASE_APPROVE', 'CASE_DELETE',
  'TASK_CREATE', 'TASK_READ', 'TASK_UPDATE', 'TASK_ASSIGN', 'TASK_COMPLETE',
  'DOCUMENT_UPLOAD', 'DOCUMENT_READ', 'DOCUMENT_DELETE',
  'APPROVAL_REQUEST', 'APPROVAL_DECIDE', 'TEAM_MANAGE', 'TEAM_READ',
  'USER_READ', 'USER_CREATE', 'USER_UPDATE', 'USER_ARCHIVE', 'AUDIT_READ',
  'ORG_SETTINGS_MANAGE', 'AUTH_SETTINGS_MANAGE', 'ROLE_MANAGE',
  'ORG_CREATE', 'ORG_LIST', 'ORG_READ_ALL', 'ORG_UPDATE_ALL', 'ORG_SUSPEND',
  'ORG_UPDATE', 'ORG_MEMBERSHIP_MANAGE', 'PLATFORM_ADMIN_ASSIGN',
];

const ROLLBACK_ORG_ADMIN_CODES = [
  'CASE_CREATE', 'CASE_READ', 'CASE_UPDATE', 'CASE_ASSIGN', 'CASE_APPROVE', 'CASE_DELETE',
  'TASK_CREATE', 'TASK_READ', 'TASK_UPDATE', 'TASK_ASSIGN', 'TASK_COMPLETE',
  'DOCUMENT_UPLOAD', 'DOCUMENT_READ', 'DOCUMENT_DELETE',
  'APPROVAL_REQUEST', 'APPROVAL_DECIDE', 'TEAM_MANAGE', 'TEAM_READ',
  'USER_READ', 'USER_CREATE', 'USER_UPDATE', 'USER_ARCHIVE', 'AUDIT_READ',
  'ORG_SETTINGS_MANAGE', 'AUTH_SETTINGS_MANAGE', 'ROLE_MANAGE',
  'ORG_UPDATE', 'ORG_MEMBERSHIP_MANAGE',
];

const ROLLBACK_CASE_MANAGER_CODES = [
  'CASE_CREATE', 'CASE_READ', 'CASE_UPDATE', 'CASE_ASSIGN', 'CASE_APPROVE', 'CASE_DELETE',
  'TASK_CREATE', 'TASK_READ', 'TASK_UPDATE', 'TASK_ASSIGN', 'TASK_COMPLETE',
  'DOCUMENT_READ', 'APPROVAL_DECIDE',
];

exports.PERMISSION_DEFINITIONS = PERMISSIONS;
exports.FRONTEND_PERMISSION_MAP = FRONTEND_PERMISSION_MAP;
exports.BACKEND_ONLY_TENANT_PERMISSIONS = BACKEND_ONLY_TENANT_PERMISSIONS;
exports.ROLE_DEFINITIONS = ROLE_DEFINITIONS;

exports.up = async (pgm) => {
  for (const [code, description] of PERMISSIONS) {
    await pgm.db.query(
      `INSERT INTO permissions (code, description)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description`,
      [code, description],
    );
  }

  for (const [legacyCode, canonicalCodes] of LEGACY_PERMISSION_MAPPINGS) {
    for (const canonicalCode of canonicalCodes) {
      await pgm.db.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT legacy_role_permission.role_id, canonical_permission.id
           FROM role_permissions legacy_role_permission
           JOIN permissions legacy_permission
             ON legacy_permission.id = legacy_role_permission.permission_id
           JOIN permissions canonical_permission
             ON canonical_permission.code = $2
          WHERE legacy_permission.code = $1
         ON CONFLICT DO NOTHING`,
        [legacyCode, canonicalCode],
      );
    }

    if (legacyCode !== 'DOCUMENT_READ') {
      await pgm.db.query(
        `DELETE FROM role_permissions
          WHERE permission_id = (SELECT id FROM permissions WHERE code = $1)`,
        [legacyCode],
      );
    }
  }

  const legacyCodes = LEGACY_PERMISSION_MAPPINGS
    .map(([code]) => code)
    .filter((code) => code !== 'DOCUMENT_READ');
  await pgm.db.query('DELETE FROM permissions WHERE code = ANY($1::text[])', [legacyCodes]);

  for (const roleDefinition of ROLE_DEFINITIONS) {
    const {
      rows: [role],
    } = await pgm.db.query(
      `INSERT INTO roles (organization_id, name, description, is_system_role)
       VALUES (NULL, $1, $2, TRUE)
       ON CONFLICT (name) WHERE organization_id IS NULL
       DO UPDATE SET description = EXCLUDED.description, is_system_role = TRUE
       RETURNING id`,
      [roleDefinition.name, roleDefinition.description],
    );

    await pgm.db.query('DELETE FROM role_permissions WHERE role_id = $1', [role.id]);
    await pgm.db.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions WHERE code = ANY($2::text[])
       ON CONFLICT DO NOTHING`,
      [role.id, roleDefinition.permissionCodes],
    );
  }
};

exports.down = async (pgm) => {
  const newlySeededRoles = ROLE_DEFINITIONS
    .map(({ name }) => name)
    .filter((name) => !['PLATFORM_ADMIN', 'ORG_ADMIN', 'CASE_MANAGER'].includes(name));
  const { rows: assignedSeedRoles } = await pgm.db.query(
    `SELECT roles.name
       FROM user_roles
       JOIN roles ON roles.id = user_roles.role_id
      WHERE roles.organization_id IS NULL
        AND roles.name = ANY($1::text[])
      LIMIT 1`,
    [newlySeededRoles],
  );
  if (assignedSeedRoles.length > 0) {
    throw new Error(
      `Cannot roll back RBAC role seeds while ${assignedSeedRoles[0].name} has user assignments.`,
    );
  }

  for (const [code, description] of ROLLBACK_PERMISSION_DEFINITIONS) {
    await pgm.db.query(
      `INSERT INTO permissions (code, description)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description`,
      [code, description],
    );
  }

  for (const [legacyCode, canonicalCodes] of LEGACY_PERMISSION_MAPPINGS) {
    if (legacyCode === 'DOCUMENT_READ') continue;
    await pgm.db.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT DISTINCT legacy_assignment.role_id, legacy_permission.id
         FROM role_permissions canonical_assignment
         JOIN permissions canonical_permission
           ON canonical_permission.id = canonical_assignment.permission_id
         JOIN permissions legacy_permission
           ON legacy_permission.code = $1
        WHERE canonical_permission.code = ANY($2::text[])
       ON CONFLICT DO NOTHING`,
      [legacyCode, canonicalCodes],
    );
  }

  await pgm.db.query(
    `DELETE FROM roles
      WHERE organization_id IS NULL AND name = ANY($1::text[])`,
    [newlySeededRoles],
  );

  for (const roleName of ['ORG_ADMIN', 'CASE_MANAGER', 'PLATFORM_ADMIN']) {
    await pgm.db.query(
      `DELETE FROM role_permissions
        WHERE role_id = (
          SELECT id FROM roles WHERE organization_id IS NULL AND name = $1
        )`,
      [roleName],
    );
  }

  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT role.id, permission.id
       FROM roles role
       JOIN permissions permission ON permission.code = ANY($2::text[])
      WHERE role.organization_id IS NULL AND role.name = $1
     ON CONFLICT DO NOTHING`,
    ['ORG_ADMIN', ROLLBACK_ORG_ADMIN_CODES],
  );
  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT role.id, permission.id
       FROM roles role
       JOIN permissions permission ON permission.code = ANY($2::text[])
      WHERE role.organization_id IS NULL AND role.name = $1
     ON CONFLICT DO NOTHING`,
    ['CASE_MANAGER', ROLLBACK_CASE_MANAGER_CODES],
  );
  await pgm.db.query(
    `INSERT INTO role_permissions (role_id, permission_id)
     SELECT role.id, permission.id
       FROM roles role
       JOIN permissions permission ON permission.code = ANY($2::text[])
      WHERE role.organization_id IS NULL AND role.name = $1
     ON CONFLICT DO NOTHING`,
    ['PLATFORM_ADMIN', ROLLBACK_PERMISSION_CODES],
  );

  await pgm.db.query(
    `DELETE FROM role_permissions
      WHERE permission_id IN (SELECT id FROM permissions WHERE code = ANY($1::text[]))`,
    [ROLLBACK_NEW_PERMISSION_CODES],
  );
  await pgm.db.query(
    'DELETE FROM permissions WHERE code = ANY($1::text[])',
    [ROLLBACK_NEW_PERMISSION_CODES],
  );
};
