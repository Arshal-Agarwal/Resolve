const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {
  BACKEND_ONLY_TENANT_PERMISSIONS,
  FRONTEND_PERMISSION_MAP,
  PERMISSION_DEFINITIONS,
  ROLE_DEFINITIONS,
} = require('../../migrations/1700000000005_align-frontend-permissions-and-roles');

describe('frontend permission mapping', () => {
  test('covers every permission declared by the frontend catalog', () => {
    const frontendCatalogPath = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      'resolve-web',
      'src',
      'auth',
      'config',
      'permissions.config.ts',
    );
    const source = fs.readFileSync(frontendCatalogPath, 'utf8');
    const frontendPermissions = [...source.matchAll(/"([a-z_]+\.[a-z]+)"/g)].map((match) => match[1]);

    expect(FRONTEND_PERMISSION_MAP.map(([permission]) => permission).sort()).toEqual(
      frontendPermissions.sort(),
    );
  });

  test('matches the canonical mapping published in the architecture contract', () => {
    const contractPath = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      'Resolve_Documentation',
      'Contracts',
      'Backend_Architecture_and_API_Contracts.md',
    );
    const contract = fs.readFileSync(contractPath, 'utf8');
    const section = contract
      .split('## 9. Canonical permissions and frontend mapping')[1]
      .split('Backend-only permissions required')[0];
    const contractMappings = [...section.matchAll(/\| `([^`]+)` \| `([^`]+)` \|/g)].map((match) => [
      match[1],
      match[2],
    ]);

    expect(FRONTEND_PERMISSION_MAP).toEqual(contractMappings);
  });

  test('matches all nine frontend role permission arrays', () => {
    const roleCatalogPath = path.resolve(
      __dirname,
      '..',
      '..',
      '..',
      'resolve-web',
      'src',
      'auth',
      'config',
      'roles.config.ts',
    );
    const source = fs.readFileSync(roleCatalogPath, 'utf8');
    const runnableSource = source
      .split('export function getRoleDefinition')[0]
      .replace('import type { Permission, RoleDefinition, RoleId } from "@/auth/types/auth.types";', '')
      .replace('const allAdminPermissions: Permission[] =', 'const allAdminPermissions =')
      .replace('export const ROLE_CATALOG: readonly RoleDefinition[] =', 'const ROLE_CATALOG =')
      .replace('] as const;', '];');
    const frontendRoles = vm.runInNewContext(`${runnableSource}\nROLE_CATALOG`);
    const permissionMap = new Map(FRONTEND_PERMISSION_MAP);

    expect(frontendRoles.map((role) => role.id).sort()).toEqual(
      ROLE_DEFINITIONS.map((role) => role.frontendRoleId).sort(),
    );

    for (const roleDefinition of ROLE_DEFINITIONS) {
      const frontendRole = frontendRoles.find((role) => role.id === roleDefinition.frontendRoleId);
      const mappedCodes = frontendRole.permissions.map((permission) => permissionMap.get(permission));
      const expectedCodes =
        roleDefinition.name === 'PLATFORM_ADMIN'
          ? PERMISSION_DEFINITIONS.map(([code]) => code).filter(
              (code) => !['WORKFLOW_CREATE', 'WORKFLOW_UPDATE', 'WORKFLOW_MANAGE'].includes(code),
            )
          : roleDefinition.name === 'ORG_ADMIN'
            ? [...mappedCodes, ...BACKEND_ONLY_TENANT_PERMISSIONS]
            : mappedCodes;

      expect(mappedCodes.every(Boolean)).toBe(true);
      expect([...roleDefinition.permissionCodes].sort()).toEqual(expectedCodes.sort());
      expect(roleDefinition.dataScopes).toEqual(frontendRole.dataScopes);
    }
  });
});
