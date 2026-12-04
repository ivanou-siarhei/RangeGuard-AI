import { NextResponse } from "next/server";
import { DEMO_FIXTURES } from "@/adapter";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json({ mode: "synthetic_fixture", assumptions: "Synthetic position inputs and fees; no verified block or pool yield.", fixtures: DEMO_FIXTURES });
}
