const bcrypt = require('bcryptjs');
const { HttpError } = require('../middleware/errorHandler');
const usersRepository = require('../users/users.repository');
const teamsRepository = require('../teams/teams.repository');
const SALT_ROUNDS = 12;
function userNotFoundError() { return new HttpError(404, 'USER_NOT_FOUND', 'User not found'); }
async function lookupUser(req, res) {
  const user = await usersRepository.findForInternalLookup(req.validatedQuery);
  if (!user) throw userNotFoundError();
  return res.status(200).json({ userId: user.id, status: user.status });
}
async function provisionInitialAdmin(req, res) {
  if (req.serviceName !== 'organization-service') {
    throw new HttpError(403, 'INTERNAL_AUTH_FORBIDDEN', 'Only Organization Service may provision tenant administrators');
  }
  const { organizationId, email, fullName } = req.validatedBody;
  const user = await usersRepository.provisionInitialAdmin({
    organizationId,
    email,
    fullName: fullName || email.split('@')[0],
  });
  return res.status(user.created ? 201 : 200).json(user.profile);
}
async function verifyCredentials(req, res) {
  const user = await usersRepository.findCredentialRecordById(req.params.id);
  if (!user) throw userNotFoundError();
  const valid = Boolean(user.passwordHash) && await bcrypt.compare(req.validatedBody.plaintextPassword, user.passwordHash);
  return res.status(200).json({ valid, status: user.status, organizationId: user.organizationId });
}
async function patchPasswordHash(req, res) {
  const hash = await bcrypt.hash(req.validatedBody.newPlaintextPassword, SALT_ROUNDS);
  if (!await usersRepository.updatePasswordHash(req.params.id, hash)) throw userNotFoundError();
  return res.status(204).send();
}
async function getInternalUser(req, res) {
  const user = await usersRepository.findInternalStatusById(req.params.id);
  if (!user) throw userNotFoundError();
  return res.status(200).json(user);
}
async function resolveAssignmentTargets(req, res) {
  if (!['case-management-service', 'workflow-service'].includes(req.serviceName)) {
    throw new HttpError(403, 'INTERNAL_AUTH_FORBIDDEN', 'Only Case Management or Workflow Service may resolve case assignment targets');
  }
  const { organizationId, userIds, teamIds } = req.validatedBody;
  const [users, teams] = await Promise.all([
    usersRepository.findAssignmentTargets(organizationId, userIds),
    teamsRepository.findAssignmentTargets(organizationId, teamIds),
  ]);
  return res.status(200).json({ users, teams });
}
async function listTeamMemberIds(req, res) {
  if (req.serviceName !== 'notification-service') {
    throw new HttpError(403, 'INTERNAL_AUTH_FORBIDDEN', 'Only Notification Service may resolve team recipients');
  }
  const userIds = await teamsRepository.listActiveMemberIds(
    req.params.id,
    req.validatedQuery.organizationId,
  );
  return res.status(200).json({ userIds });
}
module.exports = { lookupUser, provisionInitialAdmin, verifyCredentials, patchPasswordHash, getInternalUser, resolveAssignmentTargets, listTeamMemberIds };