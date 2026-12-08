import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().trim().email("البريد الإلكتروني غير صحيح"),
  full_name: z.string().trim().min(2, "اكتب اسم الموظف").max(120),
  password: z.string().min(8, "كلمة المرور أقل من ٨ حروف").max(72),
  role: z.enum(["seller", "manager"]),
  max_discount_percent: z.coerce.number().min(0).max(100).default(0),
});

/**
 * Creates a staff account from the staff screen.
 *
 * It used to call an edge function named admin-create-user that was never deployed, so adding a
 * staff member could not work at all. The account is created here with the service key after the
 * admin check, the profile row is then set to the chosen role and activated, and the caller gets
 * a plain error message instead of a missing function.
 */
export async function POST(request: Request) {
  await requireAdmin();
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "مفتاح الخدمة غير متاح على الخادم" }, { status: 503 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "راجع البيانات" }, { status: 400 });
  }
  const { email, full_name, password, role, max_discount_percent } = parsed.data;

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name },
  });
  if (createError || !created.user) {
    const already = /already|exists|registered/i.test(createError?.message || "");
    return NextResponse.json(
      { error: already ? "فيه حساب بنفس البريد بالفعل" : createError?.message || "تعذر إنشاء الحساب" },
      { status: 400 },
    );
  }

  // The trigger makes the profile inert (is_active false, role seller). The admin's choice is
  // applied here, and only for the account just created.
  const { error: profileError } = await admin
    .from("profiles")
    .update({ full_name, role, is_active: true, max_discount_percent })
    .eq("id", created.user.id);
  if (profileError) {
    return NextResponse.json(
      { error: `أُنشئ الحساب لكن لم تُحفظ صلاحياته: ${profileError.message}`, userId: created.user.id },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, userId: created.user.id }, { headers: { "Cache-Control": "no-store" } });
}
