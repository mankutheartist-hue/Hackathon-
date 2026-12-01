import { handleDetectPatternsAndDuplicates } from "@/services";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleDetectPatternsAndDuplicates(req);
}
