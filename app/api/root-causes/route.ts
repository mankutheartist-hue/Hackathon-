import { handleCreateRootCause, handleListRootCauses } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleListRootCauses(req);
}

export async function POST(req: Request) {
  return handleCreateRootCause(req);
}
