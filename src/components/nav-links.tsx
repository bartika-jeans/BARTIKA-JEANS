"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import {
  LayoutDashboard, ShoppingCart, ShoppingBag, Package, Warehouse,
  ChartNoAxesCombined, Users, Settings, Receipt, ClipboardCheck,
  Truck, Wallet, ScanLine, QrCode, MapPinned, Store, CreditCard, HandCoins,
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
      { href: "/online-orders", label: "طلبات المتجر", icon: ShoppingBag, adminOnly: true },
      { href: "/online-payments", label: "مدفوعات وإثبات تحويل", icon: CreditCard, adminOnly: true },
      { href: "/exchanges", label: "الاستبدال", icon: ClipboardCheck },
      { href: "/layaway", label: "التقسيط", icon: HandCoins, permission: "inventory.read" },
      { href: "/cash", label: "الخزينة والورديات", icon: Wallet },
    ],
  },
  {
    title: "المخزون",
    items: [
      { href: "/products", label: "المنتجات", icon: Package, adminOnly: true },
      { href: "/inventory", label: "المخزون والجرد", icon: Warehouse, permission: "inventory.read" },
      { href: "/purchases", label: "المشتريات", icon: Truck, permission: "purchases.read" },
      { href: "/stocktake", label: "الجرد", icon: ClipboardCheck, permission: "stocktake.read" },
      { href: "/barcodes", label: "الباركود والملصقات", icon: ScanLine, adminOnly: true },
      { href: "/qr", label: "أكواد QR", icon: QrCode, adminOnly: true },
    ],
  },
  {
    title: "العملاء",
    items: [{ href: "/customers", label: "العملاء والمديونيات", icon: Users }],
  },
  {
    title: "التقارير",
    items: [{ href: "/reports", label: "التقارير وإغلاق اليوم", icon: ChartNoAxesCombined, permission: "reports.read" }],
  },
  {
    title: "الإدارة",
    items: [
      { href: "/staff", label: "الموظفون", icon: Users, adminOnly: true },
      { href: "/suppliers", label: "الموردون", icon: Truck, adminOnly: true },
      { href: "/shipping", label: "الشحن والمناطق", icon: MapPinned, adminOnly: true },
      { href: "/coupons", label: "أكواد الخصم", icon: CreditCard, adminOnly: true },
      { href: "/settings", label: "الإعدادات", icon: Settings, adminOnly: true },
    ],
  },
  {
    title: "المتجر",
    items: [{ href: "/site-preview", label: "رؤية الموقع", icon: Store }],
  },
];
// The device app is the admin only: the storefront entry does not exist there.
const groups: NavGroup[] = deviceMode ? allGroups.filter((g) => g.title !== "المتجر") : allGroups;

const STORAGE_KEY = "bartika-nav-collapsed";

export function NavLinks({ role, permissions = [] }: { role: string; permissions?: string[] }) {
  const pathname = usePathname();
  const admin = role === "admin";
  // Groups the owner folded stay folded, so the list he trimmed stays trimmed next time.
  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(saved)) setCollapsed(saved.filter((value): value is string => typeof value === "string"));
    } catch {
      /* a broken value just means nothing is folded */
    }
  }, []);
  function toggleGroup(title: string) {
    setCollapsed((current) => {
      const next = current.includes(title) ? current.filter((value) => value !== title) : [...current, title];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* private mode: folding still works for this visit */
      }
      return next;
    });
  }
  const allowed = (item: NavItem) => admin || (!item.adminOnly && (!item.permission || permissions.includes(item.permission) || permissions.includes("*")));
  return (
    <nav className="grid grid-cols-2 gap-x-2 md:block md:space-y-4">
      {groups.map((group, gi) => {
        const items = group.items.filter(allowed);
        if (!items.length) return null;
        return (
          <div key={gi}>
            {group.title ? (
              <button
                type="button"
                onClick={() => toggleGroup(group.title)}
                aria-expanded={!collapsed.includes(group.title)}
                className="mb-1 hidden w-full items-center justify-between gap-2 px-2.5 py-1 text-[11px] font-black tracking-[.18em] text-gold-300/70 md:flex"
              >
                <span>{group.title}</span>
                <ChevronDown
                  size={12}
                  className={"transition " + (collapsed.includes(group.title) ? "-rotate-90" : "")}
                />
              </button>
            ) : null}
            <div className={"grid gap-1.5 md:gap-1 " + (group.title && collapsed.includes(group.title) ? "md:hidden" : "")}>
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
                        ? "bg-white/15 font-bold text-white shadow-[inset_-3px_0_0_0_#e1ba56]"
                        : "text-emerald-50/90 hover:bg-white/10")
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
