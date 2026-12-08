import { BRAND_LOGO_URL } from "@/lib/brand";
import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { STORE_MAP_URL } from "@/lib/receipt-config";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const icon = "h-5 w-5";
const svg = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };

const icons: Record<string, ReactNode> = {
  Facebook: <svg {...svg} className={icon}><path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8z" /></svg>,
  Instagram: <svg {...svg} className={icon}><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r=".6" fill="currentColor" /></svg>,
  TikTok: <svg {...svg} className={icon}><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" /><path d="M14 3c.4 2.4 2 4 4.5 4.2" /></svg>,
  WhatsApp: <svg {...svg} className={icon}><path d="M4 20l1.2-4A8 8 0 1 1 8.2 19L4 20z" /><path d="M9 9.5c.3 2.2 2.3 4.2 4.5 4.5l1.2-1.2-1.8-.9-.8.6c-.8-.4-1.5-1.1-1.9-1.9l.6-.8-.9-1.8L9 9.5z" /></svg>,
  InstaPay: <svg {...svg} className={icon}><rect x="2.5" y="6" width="19" height="13" rx="3" /><path d="M2.5 10.5h19" /><path d="M6.5 15h3" /></svg>,
  Map: <svg {...svg} className={icon}><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>,
  Shop: <svg {...svg} className={icon}><path d="M5 8h14l-1 12H6L5 8z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></svg>,
};

const chevron = (
  <svg {...svg} className="h-4 w-4 shrink-0 text-gold-300/60 transition group-hover:translate-x-0.5 group-hover:text-gold-300" aria-hidden>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

const card =
  "group flex items-center gap-4 rounded-2xl border border-gold-400/25 bg-white/5 px-4 py-3.5 shadow-lg shadow-black/20 backdrop-blur transition duration-200 hover:-translate-y-0.5 hover:border-gold-300/70 hover:bg-white/10 active:translate-y-0 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300";
const badge = "grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold-300 to-gold-400 text-emerald-950";

function Row({ href, label, sub, iconKey, external = true }: { href: string; label: string; sub?: string; iconKey: string; external?: boolean }) {
  return (
    <Link href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} className={card}>
      <span className={badge}>{icons[iconKey]}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold tracking-wide text-white">{label}</span>
        {sub ? <span className="mt-0.5 block truncate text-xs text-gold-300" dir="ltr">{sub}</span> : null}
      </span>
      {chevron}
    </Link>
  );
}

export default async function PublicLinksPage() {
  const supabase = await createClient();
  const [{ data: storeRows }, { data: paymentRows }] = await Promise.all([
    supabase.rpc("get_public_store_settings"),
    supabase.rpc("get_public_instapay_settings"),
  ]);
  const store = storeRows?.[0];
  const payment = paymentRows?.[0];

  const links = [
    { label: "Facebook", href: store?.facebook_url },
    { label: "Instagram", href: store?.instagram_url },
    { label: "TikTok", href: store?.tiktok_url },
    { label: "WhatsApp", href: store?.whatsapp_url },
  ].filter((item): item is { label: string; href: string } => Boolean(item.href));

  return (
    <main dir="ltr" lang="en" className="min-h-screen bg-gradient-to-b from-emerald-950 via-emerald-900 to-emerald-950 px-5 py-10 text-white">
      <div className="mx-auto max-w-md">
        <header className="mb-9 text-center">
          {BRAND_LOGO_URL ? (
            <Image src={BRAND_LOGO_URL} alt="BARTIKA JEANS" width={112} height={112} className="brand-logo-frame mx-auto mb-5 h-28 w-28 rounded-2xl object-contain p-1 shadow-xl shadow-black/40" unoptimized />
          ) : (
            <div className="brand-logo-frame mx-auto mb-5 grid h-24 w-24 place-items-center rounded-2xl text-4xl font-black text-gold-300">B</div>
          )}
          <h1 className="text-3xl font-black tracking-[0.18em] text-gold-300">{store?.store_name || "BARTIKA JEANS"}</h1>
          <div className="mx-auto mt-3 h-px w-16 bg-gradient-to-r from-transparent via-gold-400 to-transparent" />
          <p className="mt-3 text-sm tracking-wide text-emerald-100">Follow us and get in touch</p>
        </header>

        <section className="space-y-3">
          {links.map((item) => (
            <Row key={item.label} href={item.href} label={item.label} iconKey={item.label} />
          ))}
          {payment?.instapay_url ? (
            <Link href={payment.instapay_url} target="_blank" rel="noreferrer" className="group flex items-center gap-4 rounded-2xl bg-gradient-to-br from-gold-300 to-gold-400 px-4 py-3.5 text-emerald-950 shadow-lg shadow-black/30 transition duration-200 hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-950 text-gold-300">{icons.InstaPay}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-black">Pay via InstaPay</span>
                {payment.instapay_ipa ? <span className="mt-0.5 block truncate text-xs font-medium" dir="ltr">{payment.instapay_ipa}</span> : null}
              </span>
              <svg {...svg} className="h-4 w-4 shrink-0" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
            </Link>
          ) : null}
          <Row href={STORE_MAP_URL} label="Shop location on the map" iconKey="Map" />
          <Row href="/shop" label="Visit our online store" iconKey="Shop" external={false} />
        </section>

        <footer className="mt-10 space-y-1 text-center text-xs text-emerald-200">
          {store?.phone ? <p dir="ltr">{store.phone}</p> : null}
          {store?.address ? <p>{store.address}</p> : null}
          <p className="pt-3 tracking-wide text-gold-300/80">BARTIKA JEANS · Men&apos;s denim, made with care</p>
          <p className="pt-1 text-[11px] text-emerald-200/70">تطوير: Muhammad Alaa</p>
        </footer>
      </div>
    </main>
  );
}
