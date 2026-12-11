import { getSessionUserFromRequest } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = await getSessionUserFromRequest(req);
  if (!session) {
    return new Response("Unauthorized", { status: 401 });
  }

  return Response.json({
    user: session.user,
    expiresAt: session.expiresAt,
    authenticationDisabled: session.authenticationDisabled
  });
}
