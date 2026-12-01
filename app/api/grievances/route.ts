import { handleCreateGrievance, handleListGrievances } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleListGrievances(req);
}

export async function POST(req: Request) {
  return handleCreateGrievance(req);
}
