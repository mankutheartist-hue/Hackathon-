import { handleGetAuthMe } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleGetAuthMe(req);
}
