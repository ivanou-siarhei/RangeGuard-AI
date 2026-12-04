import { diagnoseBaseRpc } from "@/adapter/live";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await diagnoseBaseRpc();
  return Response.json(result, { status: result.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
