import { NextResponse } from "next/server";
import { currentBuildId } from "@/lib/build-id";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ id: currentBuildId() }, { headers: { "cache-control": "no-store" } });
}
