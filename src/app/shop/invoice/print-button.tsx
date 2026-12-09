"use client";

export function PrintInvoiceButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="btn btn-primary text-sm print:hidden"
    >
      طباعة الفاتورة
    </button>
  );
}
