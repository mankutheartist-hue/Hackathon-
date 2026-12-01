import { NextResponse } from "next/server";
import { AppError, ValidationError, errorToHttpResponse } from "@/lib/validation";
import { UsersRepository } from "@/repositories";
import type { UserDoc, UserRole } from "@/schemas";
import type {
  ActiveUserAuthContext,
  RolePermissions,
  TokenVerificationOptions,
} from "@/types";
import { AuthError } from "./errors";
import { authenticateRequest } from "./token-verifier";

export const ALL_STAFF_ROLES: readonly UserRole[] = [
  "admin",
  "analyst",
  "officer",
  "viewer",
] as const;

export interface RbacGuardOptions {
  tokenVerification?: TokenVerificationOptions;
  usersRepository?: UsersRepository;
  allowedRoles?: readonly UserRole[];
}

export type RequireActiveUserResult =
  | { ok: true; auth: ActiveUserAuthContext }
  | { ok: false; response: NextResponse };

const PROFILE_TARGET_QUERY_KEYS = [
  "uid",
  "userId",
  "targetUid",
  "id",
  "user",
  "email",
] as const;

const PROFILE_TARGET_HEADERS = [
  "x-user-id",
  "x-uid",
  "x-target-uid",
  "x-impersonate-user",
  "x-impersonate-uid",
] as const;

export function getRolePermissions(role: UserRole): RolePermissions {
  switch (role) {
    case "admin":
      return {
        canManageUsers: true,
        canDeleteRecords: true,
        canManageGrievances: true,
        canManageClusters: true,
        canValidateRootCauses: true,
        canManageInterventions: true,
        canVerifyInterventions: true,
        canUpdateAssignedInterventions: true,
        canImportData: true,
        canViewAuditLogs: true,
        readOnly: false,
      };
    case "analyst":
      return {
        canManageUsers: false,
        canDeleteRecords: false,
        canManageGrievances: true,
        canManageClusters: true,
        canValidateRootCauses: true,
        canManageInterventions: true,
        canVerifyInterventions: true,
        canUpdateAssignedInterventions: true,
        canImportData: true,
        canViewAuditLogs: false,
        readOnly: false,
      };
    case "officer":
      return {
        canManageUsers: false,
        canDeleteRecords: false,
        canManageGrievances: false,
        canManageClusters: false,
        canValidateRootCauses: false,
        canManageInterventions: false,
        canVerifyInterventions: false,
        canUpdateAssignedInterventions: true,
        canImportData: false,
        canViewAuditLogs: false,
        readOnly: false,
      };
    case "viewer":
      return {
        canManageUsers: false,
        canDeleteRecords: false,
        canManageGrievances: false,
        canManageClusters: false,
        canValidateRootCauses: false,
        canManageInterventions: false,
        canVerifyInterventions: false,
        canUpdateAssignedInterventions: false,
        canImportData: false,
        canViewAuditLogs: false,
        readOnly: true,
      };
  }
}

export function assertNoProfileTargetOverride(
  req: Request,
  authenticatedUid: string
): void {
  const url = new URL(req.url, "http://localhost");
  for (const key of PROFILE_TARGET_QUERY_KEYS) {
    const val = url.searchParams.get(key);
    if (val !== null && val.trim().length > 0) {
      throw new AuthError(
        "FORBIDDEN",
        val.trim() === authenticatedUid
          ? "Profile identity is derived strictly from the Firebase ID token; explicit uid query parameters are not permitted."
          : "Access to another user's profile is forbidden.",
        403
      );
    }
  }

  for (const header of PROFILE_TARGET_HEADERS) {
    const val = req.headers.get(header);
    if (val !== null && val.trim().length > 0) {
      throw new AuthError(
        "FORBIDDEN",
        "Identity override headers are forbidden; profile access is bound strictly to the authenticated user.",
        403
      );
    }
  }
}

export async function assertActiveUser(
  req: Request,
  options: RbacGuardOptions = {}
): Promise<ActiveUserAuthContext> {
  const auth = await authenticateRequest(req, options.tokenVerification);

  if (
    typeof auth.user.authTime !== "number" ||
    !Number.isFinite(auth.user.authTime) ||
    auth.user.authTime <= 0
  ) {
    throw new AuthError(
      "INVALID_TOKEN_CLAIMS",
      "Firebase ID token is missing a valid authentication time (auth_time) claim.",
      401
    );
  }

  if (!auth.user.emailVerified) {
    throw new AuthError(
      "EMAIL_NOT_VERIFIED",
      "Verified email address is required to access GRIP.",
      403
    );
  }

  const usersRepository = options.usersRepository ?? new UsersRepository();
  let profile: UserDoc | null;
  try {
    profile = await usersRepository.getProfile(auth.user.uid, auth.idToken);
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new AppError(
        500,
        "INVALID_USER_PROFILE",
        "Stored user profile record failed schema validation."
      );
    }
    throw error;
  }

  if (!profile) {
    throw new AuthError(
      "USER_PROFILE_NOT_FOUND",
      "No provisioned GRIP user profile exists for this authenticated account.",
      403
    );
  }

  if (profile.uid !== auth.user.uid) {
    throw new AuthError(
      "FORBIDDEN",
      "User profile identity mismatch.",
      403
    );
  }

  if (profile.status === "pending") {
    throw new AuthError(
      "USER_PROFILE_PENDING",
      "User account is pending administrator activation.",
      403
    );
  }

  if (profile.status === "suspended") {
    throw new AuthError(
      "USER_PROFILE_SUSPENDED",
      "User account is suspended.",
      403
    );
  }

  if (profile.status !== "active") {
    throw new AuthError(
      "USER_PROFILE_INACTIVE",
      "User account is not active.",
      403
    );
  }

  if (
    options.allowedRoles &&
    options.allowedRoles.length > 0 &&
    !options.allowedRoles.includes(profile.role)
  ) {
    throw new AuthError(
      "INSUFFICIENT_ROLE",
      "Your assigned role is not authorized to perform this operation.",
      403
    );
  }

  return {
    user: auth.user,
    idToken: auth.idToken,
    profile,
  };
}

export async function requireActiveUser(
  req: Request,
  options: RbacGuardOptions = {}
): Promise<RequireActiveUserResult> {
  try {
    const auth = await assertActiveUser(req, options);
    return { ok: true, auth };
  } catch (error) {
    return { ok: false, response: errorToHttpResponse(error) };
  }
}

export async function assertRole(
  req: Request,
  allowedRoles: readonly UserRole[],
  options: Omit<RbacGuardOptions, "allowedRoles"> = {}
): Promise<ActiveUserAuthContext> {
  return assertActiveUser(req, { ...options, allowedRoles });
}

export async function requireRole(
  req: Request,
  allowedRoles: readonly UserRole[],
  options: Omit<RbacGuardOptions, "allowedRoles"> = {}
): Promise<RequireActiveUserResult> {
  return requireActiveUser(req, { ...options, allowedRoles });
}
