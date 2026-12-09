import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function getSessionContext() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { supabase, user: null, profile: null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id,full_name,role,is_active,max_discount_percent")
    .eq("id", user.id)
    .maybeSingle();

  return { supabase, user, profile };
}

export async function requireUser() {
  const context = await getSessionContext();
  const user = context.user;
  const profile = context.profile;
  if (!user || !profile || !profile.is_active) {
    redirect("/login?reason=session");
  }
  return { ...context, user, profile };
}

export async function requireAdmin() {
  const context = await requireUser();
  if (context.profile.role !== "admin") {
    redirect("/dashboard");
  }
  return context;
}

export async function hasPermission(
  supabase: Awaited<ReturnType<typeof createClient>>,
  role: string,
  permission: string,
) {
  if (role === "admin") return true;
  if (role !== "manager") return false;

  const { data, error } = await supabase.rpc("has_permission", {
    p_permission: permission,
  });
  if (error) {
    throw new Error(
      "تعذر التحقق من صلاحية المدير. تأكد من تطبيق ترحيل قاعدة البيانات 0007.",
    );
  }
  return data === true;
}

export async function requirePermission(permission: string) {
  const context = await requireUser();
  if (!(await hasPermission(context.supabase, context.profile.role, permission))) {
    redirect("/dashboard");
  }
  return context;
}

/** Permission keys granted to the signed-in user, used to hide nav items the role cannot open. */
export async function myPermissions(): Promise<string[]> {
  const { supabase, user, profile } = await getSessionContext();
  if (!user || !profile || !profile.is_active) return [];
  if (profile.role === "admin") return ["*"];
  const { data } = await supabase.from("manager_permissions").select("permission_key").eq("user_id", user.id);
  return (data ?? []).map((row: { permission_key: string }) => row.permission_key);
}
