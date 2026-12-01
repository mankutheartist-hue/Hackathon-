import { handleCreateCluster, handleListClusters } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleListClusters(req);
}

export async function POST(req: Request) {
  return handleCreateCluster(req);
}
