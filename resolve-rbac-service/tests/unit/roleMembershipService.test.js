jest.mock('../../src/services/roleService', () => ({
  resolveAssignmentRoleReferences: jest.fn(),
}));
jest.mock('../../src/services/userRoleService', () => ({
  listUserRoles: jest.fn(),
}));

const roleService = require('../../src/services/roleService');
const userRoleService = require('../../src/services/userRoleService');
const { isUserAssignedToRole } = require('../../src/services/roleMembershipService');

describe('role membership service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('matches a resolved tenant role against the current user assignments', async () => {
    roleService.resolveAssignmentRoleReferences.mockResolvedValue([{
      id: '33333333-3333-4333-8333-333333333333',
    }]);
    userRoleService.listUserRoles.mockResolvedValue([{
      id: '33333333-3333-4333-8333-333333333333',
    }]);

    await expect(isUserAssignedToRole({
      organizationId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      roleId: '33333333-3333-4333-8333-333333333333',
    })).resolves.toBe(true);
  });

  test('does not report membership for an unresolved or unassigned role', async () => {
    roleService.resolveAssignmentRoleReferences.mockResolvedValue([{ id: null }]);
    await expect(isUserAssignedToRole({
      organizationId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      roleId: '33333333-3333-4333-8333-333333333333',
    })).resolves.toBe(false);
    expect(userRoleService.listUserRoles).not.toHaveBeenCalled();

    roleService.resolveAssignmentRoleReferences.mockResolvedValue([{
      id: '33333333-3333-4333-8333-333333333333',
    }]);
    userRoleService.listUserRoles.mockResolvedValue([]);
    await expect(isUserAssignedToRole({
      organizationId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      roleId: '33333333-3333-4333-8333-333333333333',
    })).resolves.toBe(false);
  });
});
