import { getSessionUserFromRequest } from "@/lib/auth";

export async function requireSessionUser(req: Request) {
  const session = await getSessionUserFromRequest(req);
  if (!session) {
    return {
      ok: false as const,
      response: new Response("Unauthorized", { status: 401 })
    };
  }

  return {
    ok: true as const,
    session
  };
}
