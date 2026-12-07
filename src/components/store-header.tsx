import Link from "next/link";
import Image from "next/image";

export function StoreHeader({ logo }: { logo: string }) {
  return (
    <header className="sticky top-0 z-20 border-b border-emerald-950/10 bg-[#faf8f4]/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2">
          {logo ? (
            <Image src={logo} alt="BARTIKA" width={40} height={40} unoptimized className="h-10 w-10 rounded-lg object-contain" />
          ) : null}
          <span className="text-sm font-black tracking-[.2em] text-emerald-950">BARTIKA</span>
        </Link>
        <nav className="flex items-center gap-4 text-sm font-bold text-emerald-900">
          <Link href="/">الرئيسية</Link>
          <Link href="/shop/catalog">المتجر</Link>
          <Link href="/shop/cart">السلة</Link>
        </nav>
      </div>
    </header>
  );
}
