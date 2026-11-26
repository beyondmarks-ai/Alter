import { AccountError, dashboardAdmin, forwardAccountAuth, getDashboardAccount } from "@/lib/dashboard-account.mjs";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const { cookie, ...account } = await getDashboardAccount(request);
    account.user.role = await dashboardAdmin(request, account.user.id) ? "admin" : "student";
    return Response.json(account, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof AccountError ? error.message : "Account service unavailable." }, { status: error instanceof AccountError ? error.status : 503, headers: { "Cache-Control": "no-store" } }); }
}
export const POST = forwardAccountAuth;
export const DELETE = forwardAccountAuth;
