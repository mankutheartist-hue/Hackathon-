import type { UserDoc } from "./collections";

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
  authTime: number | null;
  issuedAt: number;
  expiresAt: number;
  signInProvider: string | null;
}

export interface AuthContext {
  user: AuthenticatedUser;
  idToken: string;
}

export interface ActiveUserAuthContext extends AuthContext {
  profile: UserDoc;
}

export interface RolePermissions {
  canManageUsers: boolean;
  canDeleteRecords: boolean;
  canManageGrievances: boolean;
  canManageClusters: boolean;
  canValidateRootCauses: boolean;
  canManageInterventions: boolean;
  canVerifyInterventions: boolean;
  canUpdateAssignedInterventions: boolean;
  canImportData: boolean;
  canViewAuditLogs: boolean;
  readOnly: boolean;
}

export interface AuthMePayload {
  profile: UserDoc;
  tokenClaims: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    signInProvider: string | null;
    authTime: number | null;
    issuedAt: number;
    expiresAt: number;
  };
  permissions: RolePermissions;
}

export type KeyResolverFn = (
  protectedHeader: { alg?: string; kid?: string },
  token: unknown
) => Promise<CryptoKey | Uint8Array>;

export interface TokenVerificationOptions {
  projectId?: string;
  clockToleranceSeconds?: number;
  keyResolver?: KeyResolverFn;
}
