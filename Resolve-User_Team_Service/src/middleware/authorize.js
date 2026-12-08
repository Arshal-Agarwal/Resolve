const { HttpError } = require('./errorHandler');
function hasPermission(req, permission) { return Array.isArray(req.permissions) && req.permissions.includes(permission); }
function authorize(...permissions) {
  return (req, res, next) => {
    if (permissions.some((permission) => hasPermission(req, permission))) return next();
    const team = permissions.some((permission) => permission.startsWith('TEAM_'));
    return next(new HttpError(403, team ? 'TEAM_FORBIDDEN' : 'USER_FORBIDDEN', 'Caller lacks the required permission'));
  };
}
function authorizeTeamManage(req, res, next) {
  return hasPermission(req, 'TEAM_MANAGE') ? next() : next(new HttpError(403, 'TEAM_FORBIDDEN', 'Caller lacks the required team-management permission'));
}
module.exports = { hasPermission, authorize, authorizeTeamManage };