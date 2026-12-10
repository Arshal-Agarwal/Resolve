jest.mock('../../src/db/pool', () => ({ getPool: jest.fn() }));
jest.mock('../../src/services/permissionService', () => ({
  permissionCodeExists: jest.fn(async () => true),
}));

const { getPool } = require('../../src/db/pool');
const { permissionCodeExists } = require('../../src/services/permissionService');
const {
  checkRecordAccessBulk,
  evaluateRecordChecks,
  filterAuthorizedRecords,
} = require('../../src/services/recordAccessService');

const tenantA = '11111111-1111-4111-8111-111111111111';
const tenantB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userA = '22222222-2222-4222-8222-222222222222';
const userB = '33333333-3333-4333-8333-333333333333';
const userC = '44444444-4444-4444-8444-444444444444';
const teamA = '55555555-5555-4555-8555-555555555555';
const teamB = '66666666-6666-4666-8666-666666666666';
const caseId = '77777777-7777-4777-8777-777777777777';
const taskId = '88888888-8888-4888-8888-888888888888';

function grant({
  roleId = '99999999-9999-4999-8999-999999999999',
  name = 'CASE_MANAGER',
  scopes = ['team', 'assigned', 'related'],
  permission = 'CASE_READ',
  assignmentOrganizationId = tenantA,
  isSystemRole = true,
} = {}) {
  return {
    role_id: roleId,
    name,
    is_system_role: isSystemRole,
    data_scopes: scopes,
    assignment_organization_id: assignmentOrganizationId,
    permission_code: permission,
  };
}

function caseRecord(overrides = {}) {
  return {
    resourceType: 'case',
    resourceId: caseId,
    organizationId: tenantA,
    creatorUserId: userA,
    assignedTeamIds: [teamA],
    ...overrides,
  };
}

describe('record-level authorization policy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('allows the creator and an assigned team member but denies an unrelated user', () => {
    const checks = [{ permission: 'CASE_READ', recordChain: [caseRecord()] }];
    const callerGrant = grant();

    expect(
      evaluateRecordChecks(
        { userId: userA, organizationId: tenantA, checks },
        [callerGrant],
      ),
    ).toEqual([true]);
    expect(
      evaluateRecordChecks(
        { userId: userB, organizationId: tenantA, teamIds: [teamA], checks },
        [callerGrant],
      ),
    ).toEqual([true]);
    expect(
      evaluateRecordChecks(
        { userId: userC, organizationId: tenantA, teamIds: [teamB], checks },
        [callerGrant],
      ),
    ).toEqual([false]);
  });

  test('requires every related child and parent record to be visible', () => {
    const task = {
      resourceType: 'task',
      resourceId: taskId,
      organizationId: tenantA,
      assignedTeamIds: [teamA],
    };

    const relatedParent = caseRecord({ assignedTeamIds: [teamA] });
    const unrelatedParent = caseRecord({ assignedTeamIds: [teamB], creatorUserId: userC });
    const actor = { userId: userB, organizationId: tenantA, teamIds: [teamA] };
    const callerGrant = grant();

    expect(
      evaluateRecordChecks(
        { ...actor, checks: [{ permission: 'TASK_READ', recordChain: [task, relatedParent] }] },
        [{ ...callerGrant, permission_code: 'TASK_READ' }],
      ),
    ).toEqual([true]);
    expect(
      evaluateRecordChecks(
        { ...actor, checks: [{ permission: 'TASK_READ', recordChain: [task, unrelatedParent] }] },
        [{ ...callerGrant, permission_code: 'TASK_READ' }],
      ),
    ).toEqual([false]);
  });

  test('does not combine a permission from one role with another role scope', () => {
    const checks = [{ permission: 'CASE_READ', recordChain: [caseRecord({ creatorUserId: userC })] }];
    const permissionOnly = grant({ scopes: [], permission: 'CASE_READ' });
    const scopeOnly = grant({
      roleId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      scopes: ['team'],
      permission: 'CASE_UPDATE',
    });

    expect(
      evaluateRecordChecks(
        { userId: userB, organizationId: tenantA, teamIds: [teamA], checks },
        [permissionOnly, scopeOnly],
      ),
    ).toEqual([false]);
  });

  test('matches role assignments against any current role held by the actor', () => {
    const assignedRoleId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const checks = [{
      permission: 'CASE_READ',
      recordChain: [caseRecord({ creatorUserId: userC, assignedTeamIds: [], assignedRoleIds: [assignedRoleId] })],
    }];
    const permissionGrant = {
      ...grant({
      scopes: ['assigned'],
      }),
      actor_role_ids: [assignedRoleId],
      actor_role_names: ['WORKFLOW_MANAGER'],
    };

    expect(
      evaluateRecordChecks(
        { userId: userB, organizationId: tenantA, checks },
        [permissionGrant],
      ),
    ).toEqual([true]);
  });

  test('allows standard users to read records directly assigned to them', () => {
    const checks = [{
      permission: 'CASE_READ',
      recordChain: [caseRecord({
        creatorUserId: userC,
        assignedUserIds: [userB],
        assignedTeamIds: [],
      })],
    }];
    const standardUserGrant = grant({
      name: 'STANDARD_USER',
      scopes: ['self', 'assigned', 'related'],
    });

    expect(
      evaluateRecordChecks(
        { userId: userB, organizationId: tenantA, checks },
        [standardUserGrant],
      ),
    ).toEqual([true]);
    expect(
      evaluateRecordChecks(
        { userId: userA, organizationId: tenantA, checks },
        [{ ...standardUserGrant, data_scopes: ['self', 'related'] }],
      ),
    ).toEqual([false]);
  });

  test('keeps tenant isolation and permits cross-tenant access only through platform scope', () => {
    const otherTenantRecord = caseRecord({ organizationId: tenantB });
    const checks = [{ permission: 'CASE_READ', recordChain: [otherTenantRecord] }];
    const actor = { userId: userB, organizationId: tenantA, checks };

    expect(evaluateRecordChecks(actor, [grant()])).toEqual([false]);
    expect(
      evaluateRecordChecks(actor, [
        grant({
          name: 'PLATFORM_ADMIN',
          scopes: ['platform'],
          assignmentOrganizationId: tenantB,
        }),
      ]),
    ).toEqual([true]);

    expect(
      evaluateRecordChecks(
        {
          userId: userB,
          organizationId: tenantA,
          checks: [{
            permission: 'CASE_READ',
            recordChain: [caseRecord(), { ...caseRecord(), organizationId: tenantB }],
          }],
        },
        [grant({ scopes: ['organization', 'related'] })],
      ),
    ).toEqual([false]);
  });

  test('auditor scope grants read visibility only when its assigned role has the requested permission', () => {
    const checks = [{ permission: 'CASE_READ', recordChain: [caseRecord()] }];
    const auditor = grant({ name: 'AUDITOR', scopes: ['organization', 'team', 'related'] });

    expect(
      evaluateRecordChecks(
        { userId: userC, organizationId: tenantA, checks },
        [auditor],
      ),
    ).toEqual([true]);
    expect(
      evaluateRecordChecks(
        {
          userId: userC,
          organizationId: tenantA,
          checks: [{ permission: 'CASE_UPDATE', recordChain: [caseRecord()] }],
        },
        [auditor],
      ),
    ).toEqual([false]);
  });

  test('filters list and search candidates before callers compute totals', () => {
    const records = [caseRecord(), caseRecord({ resourceId: taskId }), caseRecord({ resourceId: userA })];
    const visible = filterAuthorizedRecords(records, [true, false, false]);

    expect(visible).toEqual([records[0]]);
    expect(visible.length).toBe(1);
    expect(() => filterAuthorizedRecords(records, [true])).toThrow(
      'Record authorization decisions must align with the candidate records.',
    );
  });

  test('evaluates a bulk batch with one tenant-scoped role lookup', async () => {
    const grants = [grant()];
    const pool = { query: jest.fn().mockResolvedValue({ rows: grants }) };
    getPool.mockReturnValue(pool);

    const results = await checkRecordAccessBulk({
      userId: userB,
      organizationId: tenantA,
      teamIds: [teamA],
      checks: [
        { permission: 'CASE_READ', recordChain: [caseRecord()] },
        { permission: 'CASE_READ', recordChain: [caseRecord({ assignedTeamIds: [teamB] })] },
      ],
    });

    expect(results).toEqual([true, false]);
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][1]).toEqual([userB, ['CASE_READ'], tenantA]);
    expect(permissionCodeExists).toHaveBeenCalledWith('CASE_READ');
  });
});
