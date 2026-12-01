import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ALL_STAFF_ROLES,
  assertActiveUser,
  assertNoProfileTargetOverride,
  getRolePermissions,
  type RbacGuardOptions,
} from "@/lib/auth";
import { errorToHttpResponse, parseSearchParams } from "@/lib/validation";
import type { ApiSuccessResponse, AuthMePayload } from "@/types";

const AuthMeQuerySchema = z.object({}).strict();

export async function getAuthenticatedMePayload(
  req: Request,
  options: Omit<RbacGuardOptions, "allowedRoles"> = {}
): Promise<AuthMePayload> {
  const auth = await assertActiveUser(req, {
    ...options,
    allowedRoles: ALL_STAFF_ROLES,
  });

  assertNoProfileTargetOverride(req, auth.user.uid);
  parseSearchParams(req.url, AuthMeQuerySchema);

  return {
    profile: auth.profile,
    tokenClaims: {
      uid: auth.user.uid,
      email: auth.user.email,
      emailVerified: auth.user.emailVerified,
      signInProvider: auth.user.signInProvider,
      authTime: auth.user.authTime,
      issuedAt: auth.user.issuedAt,
      expiresAt: auth.user.expiresAt,
    },
    permissions: getRolePermissions(auth.profile.role),
  };
}

export async function handleGetAuthMe(
  req: Request,
  options: Omit<RbacGuardOptions, "allowedRoles"> = {}
): Promise<NextResponse> {
  try {
    const payload = await getAuthenticatedMePayload(req, options);
    const body: ApiSuccessResponse<AuthMePayload> = {
      success: true,
      data: payload,
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(body, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorToHttpResponse(error);
  }
}
