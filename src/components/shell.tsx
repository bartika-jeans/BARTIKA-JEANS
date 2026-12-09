import Link from "next/link";
import { StaleBuildGuard } from "@/components/stale-build-guard";
import { currentBuildId } from "@/lib/build-id";
import Image from "next/image";
import { signOut } from "@/app/actions";
import { BRAND_LOGO_URL } from "@/lib/brand";
import { KeyRound, LogOut } from "lucide-react";
import { NavLinks } from "./nav-links";
import { myPermissions } from "@/lib/auth";
import { NotificationBell } from "./notification-bell";



const roleNames: Record<string, string> = {
  admin: "مدير النظام",
  manager: "مدير المحل",
  seller: "بائع",
};

export async function Shell({
  children,
  user,
  role,
  credit = false,
}: {
  children: React.ReactNode;
  user: string;
  role: string;
  // The author line belongs on the two home pages only; every other page leaves it out.
  credit?: boolean;
}) {
  const permissions = await myPermissions();
  return (
    <div className="min-h-screen md:flex">
      <StaleBuildGuard buildId={currentBuildId()} />
      {/* On a phone the menu filled the whole first screen, so every page opened on the nav instead of the page. */}
      <details className="bg-emerald-950 text-white md:hidden">
        <summary className="flex cursor-pointer items-center justify-between gap-3 p-3">
          <span className="flex items-center gap-3">
            <span className="brand-logo-frame h-10 w-10 rounded-lg">
              <Image
                src={BRAND_LOGO_URL}
                alt="شعار BARTIKA JEANS"
                width={40}
                height={40}
                className="h-full w-full object-contain"
                unoptimized
              />
            </span>
            <span>
              <b className="tracking-wider text-gold-300">BARTIKA</b>
              <span className="block text-[10px] text-gold-300">JEANS MANAGEMENT</span>
            </span>
          </span>
          <span className="rounded-lg border border-white/25 px-3 py-1 text-sm">القائمة</span>
        </summary>
        <div className="border-t border-white/15 p-3">
          <div className="mb-5 flex items-center gap-3 px-1 xl:mb-8 xl:px-2">
            <div className="brand-logo-frame h-14 w-14 rounded-xl">
              <Image
                src={BRAND_LOGO_URL}
                alt="شعار BARTIKA JEANS"
                width={56}
                height={56}
                className="h-full w-full object-contain"
                unoptimized
              />
            </div>
            <div>
              <b className="tracking-wider text-gold-300">BARTIKA</b>
              <div className="text-xs text-gold-300">JEANS MANAGEMENT</div>
            </div>
          </div>
          <NavLinks role={role} permissions={permissions} />
          <div className="mt-5 border-t border-white/15 pt-3 xl:mt-8 xl:pt-4">
            <div className="text-xs text-emerald-200">{user}</div>
            <div className="mb-3 text-xs text-gold-300">
              {roleNames[role] || "مستخدم"}
            </div>
            <Link href="/change-password" className="mb-4 flex items-center gap-2 text-sm text-gold-300 hover:text-white">
              <KeyRound size={15} /> تغيير كلمة المرور
            </Link>
            <form action={signOut}>
              <button className="flex items-center gap-2 text-sm text-white/80">
                <LogOut size={16} /> تسجيل الخروج
              </button>
            </form>
          </div>
        </div>
      </details>
      <aside className="hidden bg-emerald-950 p-3 text-white md:sticky md:top-0 md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col md:overflow-y-auto xl:w-64 xl:p-4">
        <div className="mb-5 flex items-center gap-3 px-1 xl:mb-8 xl:px-2">
          <div className="brand-logo-frame h-14 w-14 rounded-xl">
            <Image
              src={BRAND_LOGO_URL}
              alt="شعار BARTIKA JEANS"
              width={56}
              height={56}
              className="h-full w-full object-contain"
              unoptimized
            />
          </div>
          <div>
            <b className="tracking-wider text-gold-300">BARTIKA</b>
            <div className="text-xs text-gold-300">JEANS MANAGEMENT</div>
          </div>
        </div>
        <NavLinks role={role} permissions={permissions} />
        <div className="mt-5 border-t border-white/15 pt-3 xl:mt-8 xl:pt-4">
          <div className="text-xs text-emerald-200">{user}</div>
          <div className="mb-3 text-xs text-gold-300">
            {roleNames[role] || "مستخدم"}
          </div>
          <Link href="/change-password" className="mb-4 flex items-center gap-2 text-sm text-gold-300 hover:text-white">
            <KeyRound size={15} /> تغيير كلمة المرور
          </Link>
          <form action={signOut}>
            <button className="flex items-center gap-2 text-sm text-white/80">
              <LogOut size={16} /> تسجيل الخروج
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-3 sm:p-4 md:p-6 xl:p-8">
        <header className="app-shell-header mb-5 flex flex-wrap items-center justify-between gap-2 xl:mb-7">
          <div>
            <p className="text-sm text-emerald-800">BARTIKA JEANS</p>
            <h1 className="text-xl font-black">إدارة المحل</h1>
          </div>
          <div className="flex items-center gap-2">
            {role === "admin" ? <NotificationBell /> : null}
            <span className="rounded-full bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-900">
              فرع رئيسي
            </span>
          </div>
        </header>
        {children}
        {credit ? (
          <footer className="mt-8 border-t border-[var(--bartika-line)] pt-3 text-center text-xs text-slate-500">
            تطوير: Muhammad Alaa
          </footer>
        ) : null}
      </main>
    </div>
  );
}
