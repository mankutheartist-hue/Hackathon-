import {
  handleDeleteGrievanceById,
  handleGetGrievanceById,
  handleUpdateGrievanceById,
} from "@/services";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleGetGrievanceById(req, id);
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleUpdateGrievanceById(req, id);
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleDeleteGrievanceById(req, id);
}
