const config = require('../config');
const logger = require('../utils/logger');
const { fromCode } = require('../errors/AppError');
const { createInternalHttpClient } = require('./internalHttp');

const http = createInternalHttpClient(config.dependencies.organizationServiceUrl);

function isOrganizationMembership(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof value.profileUserId === 'string' &&
      value.organization &&
      typeof value.organization.id === 'string' &&
      typeof value.organization.name === 'string' &&
      typeof value.organization.slug === 'string' &&
      ['ACTIVE', 'SUSPENDED'].includes(value.organization.status),
  );
}

/**
 * GET /internal/v1/organizations/by-slug/{slug} — Contract §14.0
 * Returns the org object on success, or null on 404 (unknown slug).
 *
 * Any other failure (network, 5xx, timeout) throws DEPENDENCY_UNAVAILABLE
 * (503) — Schema §12's edge-case table requires "Organization Service
 * unavailable → Return controlled 503" specifically so an outage is never
 * conflated with invalid credentials. This used to just rethrow the raw
 * axios error, which fell through to the generic error handler as a plain
 * 500 — same underlying cause, wrong signal to whoever's monitoring this.
 */
async function findOrganizationBySlug(slug) {
  try {
    const res = await http.get(`/internal/v1/organizations/by-slug/${encodeURIComponent(slug)}`);
    return res.data; // { id, name, slug, status }
  } catch (err) {
    if (err.response?.status === 404) return null;
    logger.error({ err: err.message, slug }, 'Organization Service call failed');
    throw fromCode('DEPENDENCY_UNAVAILABLE', 'Organization Service is temporarily unavailable.');
  }
}

async function findOrganizationById(organizationId) {
  try {
    const res = await http.get(`/internal/v1/organizations/${encodeURIComponent(organizationId)}`);
    return res.data;
  } catch (err) {
    if (err.response?.status === 404) return null;
    logger.error({ err: err.message, organizationId }, 'Organization Service lookup failed');
    throw fromCode('DEPENDENCY_UNAVAILABLE', 'Organization Service is temporarily unavailable.');
  }
}

async function findMembership(principalUserId, organizationId) {
  try {
    const res = await http.get(
      `/internal/v1/organizations/${encodeURIComponent(organizationId)}/memberships/${encodeURIComponent(principalUserId)}`,
    );
    if (!isOrganizationMembership(res.data)) {
      throw new Error('Invalid membership response');
    }
    return res.data;
  } catch (err) {
    if (err.response?.status === 404) return null;
    logger.error({ err: err.message, principalUserId, organizationId }, 'Organization membership lookup failed');
    throw fromCode('DEPENDENCY_UNAVAILABLE', 'Organization Service is temporarily unavailable.');
  }
}

async function listMemberships(principalUserId) {
  try {
    const res = await http.get(
      `/internal/v1/organizations/memberships/${encodeURIComponent(principalUserId)}`,
    );
    if (
      !Array.isArray(res.data?.memberships) ||
      !res.data.memberships.every(isOrganizationMembership)
    ) {
      throw new Error('Invalid membership response');
    }
    return res.data.memberships;
  } catch (err) {
    logger.error({ err: err.message, principalUserId }, 'Organization memberships lookup failed');
    throw fromCode('DEPENDENCY_UNAVAILABLE', 'Organization Service is temporarily unavailable.');
  }
}

module.exports = {
  findOrganizationBySlug,
  findOrganizationById,
  findMembership,
  listMemberships,
};
