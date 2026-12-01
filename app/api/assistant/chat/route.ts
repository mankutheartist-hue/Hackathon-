import { handleAssistantChat } from "@/services";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleAssistantChat(req);
}
