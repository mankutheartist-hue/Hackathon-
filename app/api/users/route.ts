import { handleAdminUpdateUser, handleListUsers } from "@/services";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleListUsers(req);
}

export async function PATCH(req: Request) {
  return handleAdminUpdateUser(req);
}
