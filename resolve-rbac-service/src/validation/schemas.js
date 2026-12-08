const { z } = require('zod');

const permissionFields = {
  permissionCodes: z.array(z.string()).optional(),
  permissionIds: z.array(z.string().uuid()).optional(),
};

const createRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().max(1000).optional(),
    ...permissionFields,
  })
  .refine((body) => !(body.permissionCodes !== undefined && body.permissionIds !== undefined), {
    message: 'Provide permissionCodes or permissionIds, not both.',
  });

const updateRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().max(1000).optional(),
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
  provisionOrganizationAdminSchema,
};
