const { z } = require('zod');

const permissionFields = {
  permissionCodes: z.array(z.string()).optional(),
  permissionIds: z.array(z.string().uuid()).optional(),
};

const dataScopes = ['platform', 'organization', 'team', 'assigned', 'related', 'self'];
const dataScopesField = z
  .array(z.enum(dataScopes))
  .min(1)
  .max(dataScopes.length)
  .refine((scopes) => new Set(scopes).size === scopes.length, 'Data scopes must be unique.')
  .refine((scopes) => !scopes.includes('platform'), 'Platform scope is reserved for PLATFORM_ADMIN.')
  .optional();

const createRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().max(1000).optional(),
    dataScopes: dataScopesField,
    ...permissionFields,
  })
  .refine((body) => !(body.permissionCodes !== undefined && body.permissionIds !== undefined), {
    message: 'Provide permissionCodes or permissionIds, not both.',
  });

const updateRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().max(1000).optional(),
    dataScopes: dataScopesField,
    ...permissionFields,
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'At least one field is required.' })
  .refine((body) => !(body.permissionCodes !== undefined && body.permissionIds !== undefined), {
    message: 'Provide permissionCodes or permissionIds, not both.',
  });

const assignRoleSchema = z.object({
  roleId: z.string().uuid(),
  isPrimary: z.boolean().optional(),
});

const authzCheckSchema = z.object({
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  permission: z.string().min(1),
});

const authzCheckBulkSchema = z.object({
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  permissions: z.array(z.string().min(1)).min(1),
});
const roleMembersSchema = z.object({
  organizationId: z.string().uuid(),
  roleId: z.string().uuid(),
}).strict();

const recordSnapshotSchema = z.object({
  resourceType: z.string().min(1).max(80),
  resourceId: z.string().uuid().optional(),
  organizationId: z.string().uuid(),
  creatorUserId: z.string().uuid().optional(),
  ownerUserId: z.string().uuid().nullable().optional(),
  selfUserId: z.string().uuid().optional(),
  assignedUserIds: z.array(z.string().uuid()).max(100).optional(),
  assignedTeamIds: z.array(z.string().uuid()).max(100).optional(),
  assignedRoleIds: z.array(z.string().min(1).max(100)).max(100).optional(),
  relatedUserIds: z.array(z.string().uuid()).max(100).optional(),
  relatedRoleIds: z.array(z.string().min(1).max(100)).max(100).optional(),
});

const recordCheckSchema = z.object({
  teamIds: z.array(z.string().uuid()).max(100).optional(),
  permission: z.string().min(1).max(64),
  recordChain: z.array(recordSnapshotSchema).min(1).max(8),
});

const recordCheckBulkSchema = z.object({
  teamIds: z.array(z.string().uuid()).max(100).optional(),
  checks: z.array(
    z.object({
      permission: z.string().min(1).max(64),
      recordChain: z.array(recordSnapshotSchema).min(1).max(8),
    }),
  ).min(1).max(100),
});

const provisionOrganizationAdminSchema = z.object({
  userId: z.string().uuid(),
  organizationId: z.string().uuid(),
});

module.exports = {
  createRoleSchema,
  updateRoleSchema,
  assignRoleSchema,
  authzCheckSchema,
  authzCheckBulkSchema,
  roleMembersSchema,
  recordCheckSchema,
  recordCheckBulkSchema,
  provisionOrganizationAdminSchema,
};
