export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json({ ok: true, service: "RangeGuard AI", specVersion: "0.3.0", fixtureMode: "synthetic_fixture", liveReads: "implemented; RPC availability not checked", ai: "availability not checked", databaseConfigured: Boolean(process.env.DATABASE_URL) });
}
