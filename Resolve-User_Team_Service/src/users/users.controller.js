const { HttpError } = require('../middleware/errorHandler');
const { parsePagination, paginatedResponse } = require('../utils/pagination');
const usersRepository = require('./users.repository');
const { assertOrganizationActive } = require('../organization/organizationClient');
const { hasPermission } = require('../middleware/authorize');
const rbacClient = require('../security/rbacClient');
const authClient = require('../clients/authClient');

function userUniqueError(err) {
  const constraint = String((err && err.constraint) || '').toLowerCase();
  if (constraint.includes('email')) {
    return new HttpError(409, 'USER_EMAIL_TAKEN', 'A user with this email already exists in this organization');
  }
  return new HttpError(409, 'USER_USERNAME_TAKEN', 'A user with this username already exists in this organization');
}

function notFound() {
  return new HttpError(404, 'USER_NOT_FOUND', 'User not found');
}

function canUpdate(req) {
  return hasPermission(req, 'USER_UPDATE');
}

function requestContext(req) {
  return {
    actorId: req.userId,
    requestId: req.requestId,
    traceId: req.traceId,
  };
}

function accessToken(req) {
  const match = (req.get('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  if (!match) throw new HttpError(401, 'AUTH_MISSING_TOKEN', 'Authentication required');
  return match[1];
}

function canonicalStatus(status) {
  if (status === 'active') return 'ACTIVE';
  if (status === 'disabled') return 'INACTIVE';
  return status;
}

async function createUser(req, res) {
  await assertOrganizationActive(req.organizationId);
  try {
    const user = await usersRepository.insertUser({
      organizationId: req.organizationId,
      email: req.validatedBody.email,
      username: req.validatedBody.username,
      fullName: req.validatedBody.fullName,
      status: canonicalStatus(req.validatedBody.status || 'ACTIVE'),
      teamId: req.validatedBody.teamId || null,
      ...requestContext(req),
    });
    return res.status(201).json(user);
  } catch (err) {
    if (usersRepository.isUniqueViolation(err)) throw userUniqueError(err);
    throw err;
  }
}

const USER_SORT_COLUMNS = new Set(['created_at', 'updated_at', 'email', 'username', 'full_name', 'status']);

async function listUsers(req, res) {
  const pagination = parsePagination(req.query);
  const sortColumn = USER_SORT_COLUMNS.has(pagination.sortColumn) ? pagination.sortColumn : 'created_at';
  const { rows, totalElements } = await usersRepository.listUsers({
    organizationId: req.organizationId,
    email: req.validatedQuery.email,
    username: req.validatedQuery.username,
    q: req.validatedQuery.q,
    status: req.validatedQuery.status,
    teamId: req.validatedQuery.teamId,
    limit: pagination.size,
    offset: pagination.offset,
    sortColumn,
    sortDirection: pagination.sortDirection,
  });
  return res.status(200).json(paginatedResponse({
    content: rows,
    page: pagination.page,
    size: pagination.size,
    totalElements,
  }));
}

async function listApprovalApprovers(req, res) {
  const pagination = parsePagination(req.query);
  const { rows, totalElements } = await usersRepository.listApprovalApprovers({
    organizationId: req.organizationId,
    limit: pagination.size,
    offset: pagination.offset,
  });
  return res.status(200).json(paginatedResponse({
    content: rows,
    page: pagination.page,
    size: pagination.size,
    totalElements,
  }));
}

async function getUserById(req, res) {
  const user = await usersRepository.findByIdInOrg(req.params.id, req.organizationId);
  if (!user) throw notFound();
  if (!hasPermission(req, 'USER_READ') && req.userId !== req.params.id) {
    throw new HttpError(403, 'USER_FORBIDDEN', 'Caller may not view this user');
  }
  return res.status(200).json(user);
}

async function patchUser(req, res) {
  const existing = await usersRepository.findByIdInOrg(req.params.id, req.organizationId);
  if (!existing) throw notFound();
  const isSelfNameUpdate =
    req.userId === req.params.id &&
    Object.keys(req.validatedBody).length === 1 &&
    Object.hasOwn(req.validatedBody, 'fullName');
  const canEditFields = Object.entries(req.validatedBody).every(([field, value]) => {
    if (field !== 'status') return canUpdate(req);
    return canonicalStatus(value) === 'ACTIVE'
      ? canUpdate(req)
      : hasPermission(req, 'USER_ARCHIVE');
  });
  if (!isSelfNameUpdate && !canEditFields) {
    throw new HttpError(403, 'USER_FORBIDDEN', 'Caller lacks permission to update this field');
  }
  const fields = { ...req.validatedBody };
  if (fields.status !== undefined) fields.status = canonicalStatus(fields.status);
  try {
    const user = await usersRepository.updateUser(
      req.params.id,
      req.organizationId,
      fields,
      requestContext(req),
    );
    if (!user) throw notFound();
    return res.status(200).json(user);
  } catch (err) {
    if (usersRepository.isUniqueViolation(err)) throw userUniqueError(err);
    throw err;
  }
}

async function getUserRoles(req, res) {
  const user = await usersRepository.findByIdInOrg(req.params.id, req.organizationId);
  if (!user) throw notFound();
  if (
    req.userId !== req.params.id &&
    !hasPermission(req, 'USER_READ') &&
    !hasPermission(req, 'ROLE_MANAGE')
  ) {
    throw new HttpError(403, 'USER_FORBIDDEN', 'Caller may not view this user role');
  }
  const roles = await rbacClient.getUserRoles(accessToken(req), req.params.id);
  return res.status(200).json({ userId: req.params.id, roles });
}

async function assignUserRole(req, res) {
  const user = await usersRepository.findByIdInOrg(req.params.id, req.organizationId);
  if (!user) throw notFound();
  if (!hasPermission(req, 'ROLE_MANAGE')) {
    throw new HttpError(403, 'RBAC_FORBIDDEN', 'Caller may not manage user roles');
  }
  const assignment = await rbacClient.assignUserRole(
    accessToken(req),
    req.params.id,
    req.validatedBody.roleId,
    req.validatedBody.isPrimary,
  );
  return res.status(201).json(assignment);
}

async function revokeUserRole(req, res) {
  const user = await usersRepository.findByIdInOrg(req.params.id, req.organizationId);
  if (!user) throw notFound();
  if (!hasPermission(req, 'ROLE_MANAGE')) {
    throw new HttpError(403, 'RBAC_FORBIDDEN', 'Caller may not manage user roles');
  }
  await rbacClient.revokeUserRole(accessToken(req), req.params.id, req.params.roleId);
  return res.status(204).send();
}

async function inviteUser(req, res) {
  const user = await usersRepository.findByIdInOrg(req.params.id, req.organizationId);
  if (!user) throw notFound();
  if (user.status !== 'ACTIVE') {
    throw new HttpError(409, 'USER_INACTIVE', 'An invitation cannot be sent to an inactive user');
  }
  if (!hasPermission(req, 'USER_CREATE')) {
    throw new HttpError(403, 'USER_FORBIDDEN', 'Caller may not invite users');
  }

  const invitation = await authClient.createInvitation(accessToken(req), req.params.id, {
    origin: req.get('origin'),
    client: req.get('x-resolve-client'),
    requestId: req.requestId,
    traceId: req.traceId,
  });
  await usersRepository.recordInvitationRequested({
    organizationId: req.organizationId,
    userId: req.params.id,
    deliveryStatus: invitation.status,
    ...requestContext(req),
  });
  return res.status(202).json({
    userId: req.params.id,
    status: invitation.status,
    expiresIn: invitation.expiresIn,
  });
}

module.exports = {
  createUser,
  listUsers,
  listApprovalApprovers,
  getUserById,
  patchUser,
  getUserRoles,
  assignUserRole,
  revokeUserRole,
  inviteUser,
};
