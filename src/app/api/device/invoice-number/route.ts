import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Block = { device_code: string; from_no: number; to_no: number; next_no: number };

// The generated database types predate this table and function, so the two calls are typed here
// rather than by regenerating the whole file for the app.
type DeviceDb = {
  from(table: "invoice_number_blocks"): {
    select(columns: string): {
      order(column: string, options: { ascending: boolean }): {
        limit(count: number): {
          maybeSingle(): Promise<{ data: Block | null; error: { message: string } | null }>;
        };
      };
    };
  };
  rpc(fn: "take_device_invoice_number"): Promise<{ data: number | null; error: { message: string } | null }>;
};

// Device only: the till takes the next invoice number from the block this machine reserved, and
// the settings screen reads the same row. The route does not exist on a hosted build.
function deviceOnly() {
  return process.env.DEVICE_LOCAL === "1";
}

export async function GET() {
  if (!deviceOnly()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const supabase = (await createClient()) as unknown as DeviceDb;
  const { data, error } = await supabase
    .from("invoice_number_blocks")
    .select("device_code,from_no,to_no,next_no")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? null);
}

export async function POST() {
  if (!deviceOnly()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const supabase = (await createClient()) as unknown as DeviceDb;
  const { data, error } = await supabase.rpc("take_device_invoice_number");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (data === null || data === undefined) {
    return NextResponse.json({ error: "exhausted" }, { status: 409 });
  }
  return NextResponse.json({ invoice_number: Number(data) });
}
