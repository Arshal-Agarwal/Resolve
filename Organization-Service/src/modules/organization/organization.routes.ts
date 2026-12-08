import { Router } from 'express';
import type { OrganizationRepository } from './organization.repository.js';
import { createOrganizationController } from './organization.controller.js';
import {
  createOrganizationRequestSchema,
  createOrganizationMembershipRequestSchema,
  listOrganizationsQuerySchema,
  organizationIdParamsSchema,
  organizationMembershipParamsSchema,
  updateOrganizationRequestSchema,
  updateOrganizationStatusRequestSchema,
} from './organization.schemas.js';
import { OrganizationService, type OrganizationServiceIntegrations } from './organization.service.js';
import { validateRequest } from '../../middleware/validate.js';
import type { JwtVerifier } from '../../security/jwt.js';
import type { AuthorizationService } from '../../security/auth.types.js';
import { authenticate } from '../../middleware/authentication.js';
import { requireOrganizationPermission } from '../../middleware/authorization.js';
import { requireIdempotencyKey } from '../../middleware/idempotency.js';
import type { IdempotencyStore } from '../../infrastructure/redis/idempotency.js';

/**
 * Public organization routes.
 *
 * Authorization is enforced twice, deliberately: `requireSystemAdministrator`
 * keeps the canonical 403 precedence ahead of body validation, and
 * `OrganizationService` itself re-checks every operation so the boundary cannot
 * be bypassed by a future endpoint that forgets the middleware.
 */
export function createOrganizationRouter(
  repository: OrganizationRepository,
  verifier: JwtVerifier,
  authorization: AuthorizationService,
  idempotency: IdempotencyStore,
  integrations: OrganizationServiceIntegrations,
): Router {
  const router = Router();
  const service = new OrganizationService(repository, authorization, integrations);
  const controller = createOrganizationController(service, idempotency);
  const authenticated = authenticate(verifier);

  router.post(
    '/',
    authenticated,
    requireOrganizationPermission(authorization, 'ORG_CREATE'),
    requireIdempotencyKey,
    validateRequest('body', createOrganizationRequestSchema),
    controller.create,
  );
  router.get(
    '/',
    authenticated,
    requireOrganizationPermission(authorization, 'ORG_LIST'),
    validateRequest('query', listOrganizationsQuerySchema),
    controller.list,
  );
  // System Administrator, or a caller whose JWT `tenantId` equals `:id`
  // (Organization contract §1 authorization model and §2.2).
  router.get(
    '/:id',
    authenticated,
    validateRequest('params', organizationIdParamsSchema),
    controller.get,
  );
  router.patch(
    '/:id/status',
    authenticated,
    requireOrganizationPermission(authorization, 'ORG_SUSPEND'),
    validateRequest('params', organizationIdParamsSchema),
    validateRequest('body', updateOrganizationStatusRequestSchema, 'ORG_INVALID_STATUS'),
    controller.updateStatus,
  );
  router.patch(
    '/:id',
    authenticated,
    validateRequest('params', organizationIdParamsSchema),
    validateRequest('body', updateOrganizationRequestSchema),
    controller.update,
  );

  router.post(
    '/:id/provisioning/retry',
    authenticated,
    validateRequest('params', organizationIdParamsSchema),
    controller.retryProvisioning,
  );
  router.post(
    '/:id/memberships',
    authenticated,
    validateRequest('params', organizationIdParamsSchema),
    validateRequest('body', createOrganizationMembershipRequestSchema),
    controller.createMembership,
  );
  router.delete(
    '/:id/memberships/:principalUserId',
    authenticated,
    validateRequest('params', organizationMembershipParamsSchema),
    controller.revokeMembership,
  );

  return router;
}
