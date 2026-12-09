export interface AuthContext {
  userId: string;
  tenantId: string;
  tokenId: string;
  principalId?: string;
  accessToken?: string;
}

export interface JwtVerifier {
  verify(token: string): Promise<AuthContext>;
}

export interface TokenRevocationChecker {
  isRevoked(tokenId: string): Promise<boolean>;
  isTenantSuspended(tenantId: string): Promise<boolean>;
  isMembershipRevoked(principalId: string, tenantId: string): Promise<boolean>;
}

export interface AuditAuthorizationService {
  canReadAudit(auth: AuthContext): Promise<boolean>;
  canReadCase(auth: AuthContext, caseId: string): Promise<boolean>;
}
