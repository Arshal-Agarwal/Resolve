jest.mock('../src/users/users.repository', () => ({
  findAssignmentTargets: jest.fn(),
}));
jest.mock('../src/teams/teams.repository', () => ({
  findAssignmentTargets: jest.fn(),
  listActiveMemberIds: jest.fn(),
}));

const usersRepository = require('../src/users/users.repository');
const teamsRepository = require('../src/teams/teams.repository');
const {
  resolveAssignmentTargets,
  listTeamMemberIds,
} = require('../src/internal/internal.controller');

describe('internal case assignment target lookup', () => {
  beforeEach(() => jest.clearAllMocks());

  test('returns only targets resolved in the requested tenant', async () => {
    const organizationId = '11111111-1111-4111-8111-111111111111';
    const userIds = ['22222222-2222-4222-8222-222222222222'];
    const teamIds = ['33333333-3333-4333-8333-333333333333'];
    usersRepository.findAssignmentTargets.mockResolvedValue([
      { id: userIds[0], organizationId, status: 'ACTIVE' },
    ]);
    teamsRepository.findAssignmentTargets.mockResolvedValue([
      { id: teamIds[0], organizationId, status: 'ACTIVE' },
    ]);
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await resolveAssignmentTargets({
      serviceName: 'case-management-service',
      validatedBody: { organizationId, userIds, teamIds },
    }, response);

    expect(usersRepository.findAssignmentTargets).toHaveBeenCalledWith(organizationId, userIds);
    expect(teamsRepository.findAssignmentTargets).toHaveBeenCalledWith(organizationId, teamIds);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      users: [{ id: userIds[0], organizationId, status: 'ACTIVE' }],
      teams: [{ id: teamIds[0], organizationId, status: 'ACTIVE' }],
    });
  });

  test('allows Workflow Service to validate runtime task assignments', async () => {
    const organizationId = '11111111-1111-4111-8111-111111111111';
    const userIds = ['22222222-2222-4222-8222-222222222222'];
    usersRepository.findAssignmentTargets.mockResolvedValue([
      { id: userIds[0], organizationId, status: 'ACTIVE' },
    ]);
    teamsRepository.findAssignmentTargets.mockResolvedValue([]);
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await resolveAssignmentTargets({
      serviceName: 'workflow-service',
      validatedBody: { organizationId, userIds, teamIds: [] },
    }, response);

    expect(usersRepository.findAssignmentTargets).toHaveBeenCalledWith(organizationId, userIds);
    expect(response.status).toHaveBeenCalledWith(200);
  });

  test('refuses target lookup from services without assignment authority', async () => {
    await expect(resolveAssignmentTargets({
      serviceName: 'authentication-service',
      validatedBody: { organizationId: '11111111-1111-4111-8111-111111111111', userIds: [], teamIds: [] },
    }, {})).rejects.toMatchObject({ status: 403, code: 'INTERNAL_AUTH_FORBIDDEN' });
    expect(usersRepository.findAssignmentTargets).not.toHaveBeenCalled();
    expect(teamsRepository.findAssignmentTargets).not.toHaveBeenCalled();
  });

  test('returns active team member IDs to Notification Service within the requested tenant', async () => {
    const organizationId = '11111111-1111-4111-8111-111111111111';
    const teamId = '33333333-3333-4333-8333-333333333333';
    const userIds = ['22222222-2222-4222-8222-222222222222'];
    teamsRepository.listActiveMemberIds.mockResolvedValue(userIds);
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await listTeamMemberIds({
      serviceName: 'notification-service',
      params: { id: teamId },
      validatedQuery: { organizationId },
    }, response);

    expect(teamsRepository.listActiveMemberIds).toHaveBeenCalledWith(teamId, organizationId);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ userIds });
  });

  test('refuses team recipient lookup from other services', async () => {
    await expect(listTeamMemberIds({
      serviceName: 'case-management-service',
      params: { id: '33333333-3333-4333-8333-333333333333' },
      validatedQuery: { organizationId: '11111111-1111-4111-8111-111111111111' },
    }, {})).rejects.toMatchObject({ status: 403, code: 'INTERNAL_AUTH_FORBIDDEN' });
    expect(teamsRepository.listActiveMemberIds).not.toHaveBeenCalled();
  });
});
