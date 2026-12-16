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
  if (typeof config.url !== "string" || !config.url.startsWith("https://")) {
    return NextResponse.json({ error: "إعداد عنوان السحابة غير صالح على هذا الجهاز" }, { status: 500 });
  }

  const lines: string[] = [];
  const log = ((m: string) => {
    lines.push(String(m));
  }) as unknown as () => void;
  const token = await registerInstall({ config: { ...config, enrollmentCode: code }, dataDir, log });
  if (!token) {
    return NextResponse.json({ error: "التسجيل ما نجحش. راجع الكود أو الاتصال.", log: lines }, { status: 502 });
  }

  // The token is persisted by registerInstall. Bootstrap from the local device server now;
  // its background retry remains as a safety net if the cloud is temporarily unavailable.
  let bootstrap: { loaded?: boolean; reason?: string } = { loaded: false, reason: "bootstrap queued for retry" };
  try {
    const response = await fetch("http://127.0.0.1:3002/device/v1/bootstrap", {
      method: "POST",
      signal: AbortSignal.timeout(30000),
    });
    bootstrap = (await response.json().catch(() => bootstrap)) as typeof bootstrap;
    if (!response.ok && !bootstrap.reason) bootstrap.reason = `bootstrap HTTP ${response.status}`;
  } catch {
    // Registration has succeeded and its token is safe on disk. The startup retry can finish later.
  }
  return NextResponse.json({ ok: true, registered: true, device: config.device ?? null, bootstrap, log: lines });
}
