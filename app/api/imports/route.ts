import { handleImportCsv, handleListImportJobs } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleListImportJobs(req);
}

export async function POST(req: Request) {
  return handleImportCsv(req);
}
