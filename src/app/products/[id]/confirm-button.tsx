"use client";

export function ConfirmButton({ active, name = "", stock = 0 }: { active: boolean; name?: string; stock?: number }) {
  return (
    <button
      className={active ? "btn border border-red-300 text-red-800" : "btn btn-gold"}
      onClick={(e) => {
        if (active && !window.confirm(`تأكيد حذف (أرشفة) «${name}»؟\nإجمالي مخزونه الحالي: ${stock.toLocaleString("ar-EG")} قطعة.\nهيختفي من الكاشير والمتجر، والفواتير القديمة والمخزون بيفضلوا زي ما هم، وتقدر ترجعه.`)) e.preventDefault();
      }}
    >
      {active ? "حذف المنتج" : "استرجاع المنتج"}
    </button>
  );
}
