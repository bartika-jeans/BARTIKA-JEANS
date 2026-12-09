import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { registerInstall } from "../../../../../device/sync.mjs";

export const dynamic = "force-dynamic";

// Device only: the owner types the enrollment code once on this machine, it is kept beside the
// cloud settings on this disk, and the install registers itself. A hosted build has no such file
// and no such route.
function deviceOnly() {
  return process.env.DEVICE_LOCAL === "1";
}

export async function POST(request: NextRequest) {
  if (!deviceOnly()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const dataDir = process.env.BARTIKA_DATA_DIR || path.join(process.cwd(), ".device-data");
  const configPath = path.join(dataDir, "cloud-sync.json");
  if (!fs.existsSync(configPath)) {
    return NextResponse.json({ error: "الجهاز مش متظبط على المتجر لسه" }, { status: 409 });
  }
  let code = "";
  try {
    const body = (await request.json()) as { code?: unknown };
    code = String(body.code || "").trim();
  } catch {
    return NextResponse.json({ error: "كود غير صالح" }, { status: 400 });
  }
  if (!code) return NextResponse.json({ error: "اكتب كود التسجيل الأول" }, { status: 400 });

  const config = JSON.parse(fs.readFileSync(configPath, "utf8")) as Record<string, unknown>;
  fs.writeFileSync(configPath, JSON.stringify({ ...config, enrollmentCode: code }, null, 2), { mode: 0o600 });

  const lines: string[] = [];
  const log = ((m: string) => {
    lines.push(String(m));
  }) as unknown as () => void;
  const token = await registerInstall({ config: { ...config, enrollmentCode: code }, dataDir, log });
  if (!token) {
    return NextResponse.json({ error: "التسجيل ما نجحش. راجع الكود أو الاتصال.", log: lines }, { status: 502 });
  }
  return NextResponse.json({ ok: true, device: config.device ?? null, log: lines });
}
