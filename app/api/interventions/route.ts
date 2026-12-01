import { handleCreateIntervention, handleListInterventions } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleListInterventions(req);
}

export async function POST(req: Request) {
  return handleCreateIntervention(req);
}
