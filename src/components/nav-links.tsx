"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, ShoppingCart, ShoppingBag, Package, Warehouse,
  ChartNoAxesCombined, Users, Settings, Receipt, ClipboardCheck,
  Truck, Wallet, ScanLine, QrCode, MapPinned, Store, CreditCard,
} from "lucide-react";

type NavItem = { href: string; label: string; icon: React.ElementType; adminOnly?: boolean; newWindow?: boolean; permission?: string };
type NavGroup = { title: string; items: NavItem[] };

const deviceMode = process.env.NEXT_PUBLIC_DEVICE_MODE === "1";
const allGroups: NavGroup[] = [
  {
    title: "",
    items: [{ href: "/", label: "الرئيسية", icon: LayoutDashboard }],
  },
  {
    title: "البيع",
    items: [
      { href: "/pos", label: "الكاشير", icon: ShoppingCart },
      { href: "/invoices", label: "الفواتير", icon: Receipt },
      { href: "/exchanges", label: "الاستبدال", icon: ClipboardCheck },
      { href: "/online-orders", label: "طلبات المتجر", icon: ShoppingBag, adminOnly: true },
      { href: "/online-payments", label: "مدفوعات أونلاين وإثبات تحويل", icon: CreditCard, adminOnly: true },
      { href: "/customers", label: "العملاء", icon: Users },
    ],
  },
  {
    title: "المتجر",
    items: [{ href: "/site-preview", label: "رؤية الموقع", icon: Store }],
  },
  {
    title: "المخزون",
    items: [
      { href: "/products", label: "المنتجات", icon: Package, adminOnly: true },
      { href: "/inventory", label: "المخزون والجرد", icon: Warehouse, permission: "inventory.read" },
      { href: "/stocktake", label: "الجرد", icon: ClipboardCheck, permission: "stocktake.read" },
      { href: "/purchases", label: "المشتريات", icon: Truck, permission: "purchases.read" },
      { href: "/barcodes", label: "الباركود والملصقات", icon: ScanLine, adminOnly: true },
    ],
  },
  {
    title: "التشغيل",
    items: [
      { href: "/cash", label: "الخزينة والورديات", icon: Wallet },
      { href: "/reports", label: "التقارير", icon: ChartNoAxesCombined, permission: "reports.read" },
      { href: "/shipping", label: "شركات الشحن والمناطق", icon: MapPinned, adminOnly: true },
      { href: "/qr", label: "أكواد QR", icon: QrCode, adminOnly: true },
    ],
  },
  {
    title: "الإدارة",
    items: [
      { href: "/staff", label: "الموظفون", icon: Users, adminOnly: true },
      { href: "/settings", label: "الإعدادات", icon: Settings, adminOnly: true },
    ],
  },
];
// The device app is the admin only: the storefront entry does not exist there.
const groups: NavGroup[] = deviceMode ? allGroups.filter((g) => g.title !== "المتجر") : allGroups;

export function NavLinks({ role, permissions = [] }: { role: string; permissions?: string[] }) {
  const pathname = usePathname();
  const admin = role === "admin";
  const allowed = (item: NavItem) => admin || (!item.adminOnly && (!item.permission || permissions.includes(item.permission) || permissions.includes("*")));
  return (
    <nav className="grid grid-cols-2 gap-x-2 md:block md:space-y-4">
      {groups.map((group, gi) => {
        const items = group.items.filter(allowed);
        if (!items.length) return null;
        return (
          <div key={gi}>
            {group.title ? (
              <p className="mb-1 hidden px-2.5 text-[10px] font-bold tracking-widest text-emerald-400/80 md:block">
                {group.title}
              </p>
            ) : null}
            <div className="grid gap-1.5 md:gap-1">
              {items.map(({ href, label, icon: Icon, newWindow }) => {
                const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    target={newWindow ? "_blank" : undefined}
                    rel={newWindow ? "noopener" : undefined}
                    aria-current={active ? "page" : undefined}
                    className={
                      "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] xl:gap-3 xl:px-3 xl:text-sm " +
                      (active
                        ? "bg-gold-400/15 font-bold text-gold-300 ring-1 ring-inset ring-gold-400/40"
                        : "text-emerald-50 hover:bg-white/10")
                    }
                  >
                    <Icon size={18} className="shrink-0" />
                    {label}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
