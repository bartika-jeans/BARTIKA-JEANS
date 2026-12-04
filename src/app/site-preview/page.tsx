import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/shell";

export default async function SitePreview() {
  const { user, profile } = await requireUser();
  return (
    <Shell user={user.email || ""} role={profile?.role || "seller"}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-black">رؤية الموقع</h2>
        <Link href="/store" target="_blank" rel="noopener" className="btn">
          فتح في نافذة جديدة
        </Link>
      </div>
      <p className="muted mb-3 text-sm leading-6">
        دي الصفحة اللي الزبون بيشوفها على المتجر. التعديل بيتم من المنتجات والإعدادات، وده مجرد عرض.
      </p>
      <div className="overflow-hidden rounded-2xl border border-emerald-950/10 bg-white">
        <iframe src="/store" title="معاينة الموقع" className="h-[75vh] w-full" />
      </div>
    </Shell>
  );
}
