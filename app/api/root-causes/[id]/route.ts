import { handleUpdateRootCauseById } from "@/services";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleUpdateRootCauseById(req, id);
}
