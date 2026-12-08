jest.mock('../../src/services/permissionService', () => ({}));
jest.mock('../../src/services/userRoleService', () => ({}));
jest.mock('../../src/services/recordAccessService', () => ({
  checkRecordAccess: jest.fn(async () => false),
  checkRecordAccessBulk: jest.fn(async () => []),
}));

const recordAccessService = require('../../src/services/recordAccessService');
const controller = require('../../src/controllers/authz.controller');

const tokenUserId = '11111111-1111-4111-8111-111111111111';
const tokenTenantId = '22222222-2222-4222-8222-222222222222';
const spoofedUserId = '33333333-3333-4333-8333-333333333333';
const spoofedTenantId = '44444444-4444-4444-8444-444444444444';

function response() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
}

describe('record authorization controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('uses the verified token identity instead of request-supplied identity fields', async () => {
    const res = response();
    const req = {
      auth: { sub: tokenUserId, tenantId: tokenTenantId },
      body: {
        userId: spoofedUserId,
        organizationId: spoofedTenantId,
        permission: 'CASE_READ',
        recordChain: [{ resourceType: 'case', organizationId: tokenTenantId }],
      },
    };

    await controller.checkRecord(req, res, jest.fn());

    expect(recordAccessService.checkRecordAccess).toHaveBeenCalledWith({
      userId: tokenUserId,
      organizationId: tokenTenantId,
      permission: 'CASE_READ',
      recordChain: req.body.recordChain,
    });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('binds every bulk decision to the same verified caller context', async () => {
    const res = response();
    const req = {
      auth: { sub: tokenUserId, tenantId: tokenTenantId },
      body: {
        organizationId: spoofedTenantId,
        userId: spoofedUserId,
        teamIds: [],
        checks: [{ permission: 'CASE_READ', recordChain: [] }],
      },
    };

    await controller.checkRecordBulk(req, res, jest.fn());

    expect(recordAccessService.checkRecordAccessBulk).toHaveBeenCalledWith({
      userId: tokenUserId,
      organizationId: tokenTenantId,
      teamIds: [],
      checks: req.body.checks,
    });
  });
});
