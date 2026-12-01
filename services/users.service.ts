import { NextResponse } from "next/server";
import { z } from "zod";
import {
  AuthError,
  authenticateRequest,
  getRolePermissions,
  requireRole,
  type RbacGuardOptions,
} from "@/lib/auth";
import {
  AppError,
  errorToHttpResponse,
  parseJsonBody,
} from "@/lib/validation";
import { AuditLogsRepository, UsersRepository } from "@/repositories";
import {
  FirestoreIdSchema,
  UserRoleSchema,
  UserStatusSchema,
  type UserDoc,
} from "@/schemas";
import type { ApiSuccessResponse } from "@/types";

const RegisterProfileBodySchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    department: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

const AdminUpdateUserBodySchema = z
  .object({
    uid: FirestoreIdSchema,
    role: UserRoleSchema.optional(),
    status: UserStatusSchema.optional(),
    department: z.string().trim().min(1).max(120).optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.role !== undefined ||
      data.status !== undefined ||
      data.department !== undefined ||
      data.displayName !== undefined,
    { message: "At least one updatable field (role, status, department, displayName) must be provided." }
  );

export async function handleRegisterPendingProfile(
  req: Request,
  options: {
    tokenVerification?: RbacGuardOptions["tokenVerification"];
    usersRepository?: UsersRepository;
  } = {}
): Promise<NextResponse> {
  try {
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

    if (!auth.user.emailVerified || !auth.user.email) {
      throw new AuthError(
        "EMAIL_NOT_VERIFIED",
        "A verified email address is required before creating a GRIP profile.",
        403
      );
    }

    // Optional strict body (if caller sends empty body, default to {})
    let body: z.infer<typeof RegisterProfileBodySchema> = {};
    const cloned = req.clone();
    const text = await cloned.text();
    if (text.trim().length > 0) {
      body = await parseJsonBody(req, RegisterProfileBodySchema);
    }

    const usersRepo = options.usersRepository ?? new UsersRepository();
    const existing = await usersRepo.getProfile(auth.user.uid, auth.idToken);
    if (existing) {
      const payload: ApiSuccessResponse<{
        profile: UserDoc;
        created: boolean;
        permissions: ReturnType<typeof getRolePermissions>;
      }> = {
        success: true,
        data: {
          profile: existing,
          created: false,
          permissions: getRolePermissions(existing.role),
        },
        timestamp: new Date().toISOString(),
      };
      return NextResponse.json(payload, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const fallbackName =
      auth.user.name?.trim() ||
      auth.user.email.split("@")[0] ||
      "MP Staff Member";

    // Firestore Rules enforce role == 'viewer' and status == 'pending' for self-registration.
    const created = await usersRepo.createUserProfile(
      {
        uid: auth.user.uid,
        email: auth.user.email,
        displayName: body.displayName ?? fallbackName.slice(0, 120),
        role: "viewer",
        status: "pending",
        ...(body.department ? { department: body.department } : {}),
      },
      auth.idToken
    );

    const payload: ApiSuccessResponse<{
      profile: UserDoc;
      created: boolean;
      permissions: ReturnType<typeof getRolePermissions>;
    }> = {
      success: true,
      data: {
        profile: created.data,
        created: true,
        permissions: getRolePermissions(created.data.role),
      },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleListUsers(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    usersRepository?: UsersRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const usersRepo = options.usersRepository ?? new UsersRepository();
    const result = await usersRepo.list(authResult.auth.idToken, {
      pageSize: 100,
    });

    const users = result.items
      .map((item) => item.data)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const payload: ApiSuccessResponse<{ users: UserDoc[] }> = {
      success: true,
      data: { users },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}

export async function handleAdminUpdateUser(
  req: Request,
  options: {
    rbac?: Omit<RbacGuardOptions, "allowedRoles">;
    usersRepository?: UsersRepository;
    auditLogsRepository?: AuditLogsRepository;
  } = {}
): Promise<NextResponse> {
  try {
    const authResult = await requireRole(req, ["admin"], options.rbac);
    if (!authResult.ok) return authResult.response;

    const body = await parseJsonBody(req, AdminUpdateUserBodySchema);
    const usersRepo = options.usersRepository ?? new UsersRepository();

    const existing = await usersRepo.getProfile(body.uid, authResult.auth.idToken);
    if (!existing) {
      throw new AppError(
        404,
        "USER_NOT_FOUND",
        `User profile '${body.uid}' does not exist.`
      );
    }

    if (
      body.uid === authResult.auth.user.uid &&
      ((body.role && body.role !== existing.role) ||
        (body.status && body.status !== existing.status))
    ) {
      throw new AppError(
        403,
        "SELF_ROLE_OR_STATUS_CHANGE_FORBIDDEN",
        "Administrators cannot modify their own role or account status."
      );
    }

    const updated = await usersRepo.updateRoleAndStatus(
      body.uid,
      {
        ...(body.role !== undefined ? { role: body.role } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.department !== undefined ? { department: body.department } : {}),
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
      },
      authResult.auth.idToken
    );

    const auditRepo = options.auditLogsRepository ?? new AuditLogsRepository();
    const action =
      body.role !== undefined && body.role !== existing.role
        ? "user.role_update"
        : body.status !== undefined && body.status !== existing.status
          ? "user.status_update"
          : "user.profile_update";

    try {
      await auditRepo.recordAction(
        {
          logId: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          actorUid: authResult.auth.user.uid,
          action,
          resourceType: "user",
          resourceId: body.uid,
          timestamp: undefined as never,
          metadata: {
            source: "api/users",
            previousRole: existing.role,
            nextRole: updated.data.role,
            previousStatus: existing.status,
            nextStatus: updated.data.status,
          },
        } as Parameters<AuditLogsRepository["recordAction"]>[0],
        authResult.auth.idToken
      );
    } catch {
      // Best-effort caller-reported audit logging must not fail primary user update.
    }

    const payload: ApiSuccessResponse<{ profile: UserDoc }> = {
      success: true,
      data: { profile: updated.data },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}
