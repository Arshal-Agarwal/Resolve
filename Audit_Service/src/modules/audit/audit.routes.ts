import { Router, type RequestHandler } from 'express';
import { AppError } from '../../shared/errors.js';
import { authenticate } from '../../middleware/authentication.js';
import { requireAuditReadAccess } from '../../middleware/audit-authorization.js';
import type { AuditAuthorizationService, JwtVerifier } from '../../security/auth.types.js';
import { createAuditQueryController } from './audit-query.controller.js';
import type { AuditQueryRepository } from './audit-query.repository.js';
import { createAuditQueryService } from './audit-query.service.js';
import { parseAuditQuery } from './audit-query.schema.js';
import { z } from 'zod';

const uuid = z.string().uuid();

function validateCaseId(): RequestHandler {
  return (request, response, next) => {
    const result = uuid.safeParse(request.params.caseId);
    if (!result.success) {
      next(new AppError(400, 'AUDIT_VALIDATION_ERROR', 'Case ID is invalid'));
      return;
    }
    response.locals.caseId = result.data;
    next();
  };
}

function validateAuditQuery(): RequestHandler {
  return (request, response, next) => {
    try {
      response.locals.auditQuery = parseAuditQuery(request.query);
      next();
    } catch (error) {
      if (error instanceof Error && 'issues' in error) {
        next(new AppError(400, 'AUDIT_VALIDATION_ERROR', 'Audit query parameters are invalid'));
        return;
      }
      next(error);
    }
  };
}

export function createAuditRouter(dependencies: {
  repository: AuditQueryRepository;
  verifier: JwtVerifier;
  authorization: AuditAuthorizationService;
}): Router {
  const router = Router();
  const controller = createAuditQueryController(
    createAuditQueryService(dependencies.repository),
  );

  router.get(
    '/',
    authenticate(dependencies.verifier),
    requireAuditReadAccess(dependencies.authorization),
    validateAuditQuery(),
    controller,
  );

  router.get(
    '/cases/:caseId/timeline',
    authenticate(dependencies.verifier),
    requireAuditReadAccess(dependencies.authorization),
    validateCaseId(),
    async (_request, response, next) => {
      const auth = response.locals.auth;
      const caseId = response.locals.caseId;
      if (!auth || typeof caseId !== 'string') {
        next(new AppError(500, 'INTERNAL_SERVER_ERROR', 'Audit case authorization context is unavailable'));
        return;
      }
      try {
        if (!(await dependencies.authorization.canReadCase(auth, caseId))) {
          next(new AppError(404, 'AUDIT_CASE_NOT_FOUND', 'Case not found'));
          return;
        }
        next();
      } catch (error) {
        next(error);
      }
    },
    validateAuditQuery(),
    controller,
  );

  return router;
}
