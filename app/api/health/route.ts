import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { errorToHttpResponse, parseSearchParams } from "@/lib/validation";
import { getBackendHealthStatus } from "@/services";
import { z } from "zod";

const HealthQuerySchema = z.object({
  checkFirestore: z.enum(["true", "false"]).optional(),
});

export async function GET(req: Request) {
  try {
    const query = parseSearchParams(req.url, HealthQuerySchema);
    let authenticatedIdToken: string | undefined;
    let authenticatedUid: string | undefined;

    if (query.checkFirestore === "true") {
      const authResult = await requireAuth(req);
      if (!authResult.ok) {
        return authResult.response;
      }
      authenticatedIdToken = authResult.auth.idToken;
      authenticatedUid = authResult.auth.user.uid;
    }

    const health = await getBackendHealthStatus({
      authenticatedIdToken,
      authenticatedUid,
      checkFirestoreWithUserToken: query.checkFirestore === "true",
    });

    return NextResponse.json(
      {
        success: true,
        data: health,
        timestamp: health.timestamp,
      },
      {
        status: health.status === "ok" ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    return errorToHttpResponse(error);
  }
}
