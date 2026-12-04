"use client";

export function ConfirmButton({ active }: { active: boolean }) {
  return (
    <button
      className={active ? "btn border border-red-300 text-red-800" : "btn btn-gold"}
      onClick={(e) => {
        if (active && !window.confirm("تأكيد حذف (أرشفة) هذا المنتج؟ سيختفي من الكاشير والمتجر.")) e.preventDefault();
      }}
    >
      {active ? "حذف المنتج" : "استرجاع المنتج"}
    </button>
  );
}
