import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { cloudinaryEnv, privateDownloadUrl } from "@/lib/cloudinary-backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ledger = {
  from(table: "backup_runs"): {
    select(columns: string): {
      eq(column: string, value: boolean): {
        not(column: string, operator: string, value: unknown): {
          order(column: string, options: { ascending: boolean }): {
            limit(count: number): {
              maybeSingle(): PromiseLike<{ data: { public_id: string | null } | null; error: { message: string } | null }>;
            };
          };
        };
      };
    };
  };
};

// Admin-only download of the newest successful backup. The file is stored as a private Cloudinary
// asset, so the browser gets a short-lived signed URL instead of a public link.
export async function GET() {
  const { supabase } = await requireAdmin();
  const env = cloudinaryEnv();
  if (!env) return NextResponse.json({ error: "إعدادات Cloudinary غير مكتملة على الخادم" }, { status: 503 });

  const db = supabase as unknown as Ledger;
  const { data, error } = await db
    .from("backup_runs")
    .select("public_id")
    .eq("ok", true)
    .not("public_id", "is", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.public_id) return NextResponse.json({ error: "مفيش نسخة ناجحة بعد" }, { status: 404 });

  return NextResponse.redirect(privateDownloadUrl(env, data.public_id), { status: 302 });
}
