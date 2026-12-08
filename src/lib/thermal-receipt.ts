import { money as sharedMoney } from "./money";
import { exchangePolicyText } from "./receipt-config";

/**
 * Bilingual thermal receipt (80mm). Twin of buildReceiptHtml in public/offline-core.js:
 * the offline page cannot import from src/, so both carry the same implementation and
 * thermal-receipt.test.ts asserts they produce identical HTML for the same input.
 *
 * Language comes from receipt_config.receipt_language ("ar" default, "en" optional). Receipts
 * print as a rasterized image (rasterizeReceiptHtml), so Arabic renders correctly on the shop
 * printer (U-POS AI-330N) whose text driver has no Arabic code page.
 */

export type ThermalReceiptLine = {
  name: string;
  /** The model's own code (product SKU) as the shop registered it, never the long barcode. */
  code?: string;
  size?: string;
  color?: string;
  qty: number;
  price: number;
  discount?: number;
};

export type ThermalReceiptPayment = {
  method: string;
  amount: number;
  reference?: string;
  refund?: boolean;
};

export type ThermalReceipt = {
  local_number: string;
  created_at: string;
  lines: ThermalReceiptLine[];
  payments: ThermalReceiptPayment[];
  subtotal: number;
  discount_amount: number;
  /** A coupon's code and what it took off; absent on sales that had none. */
  coupon_code?: string;
  coupon_discount?: number;
  total: number;
  paid: number;
  due: number;
  customer_name?: string;
  customer_phone?: string;
};

export type ThermalReceiptStore = {
  store_name?: string;
  store_name_ar?: string;
  phone?: string;
  address?: string;
  exchange_days?: number | null;
  receipt_config?: Record<string, unknown>;
  qr_links_svg?: string;
  qr_map_svg?: string;
};

export type ThermalReceiptOpts = {
  temporary?: boolean;
  title?: string;
  seller?: string;
  shipping_amount?: number;
  status?: string;
};

type ReceiptStrings = {
  tempTitle: string;
  provNo: string;
  offNo: string;
  tempNote: string;
  defaultTitle: string;
  invNo: string;
  voidMark: string;
  date: string;
  cashier: string;
  customer: string;
  qty: string;
  code: string;
  itemHead: string;
  variantHead: string;
  cashCustomer: string;
  amountHead: string;
  typeLabel: string;
  itemDiscount: string;
  subtotal: string;
  discount: string;
  coupon: string;
  delivery: string;
  total: string;
  paid: string;
  due: string;
  refund: string;
  footer: (name: string) => string;
  qrFollow: string;
  qrMap: string;
  methods: Record<string, string>;
};


const STR: Record<"en" | "ar", ReceiptStrings> = {
  en: {
    tempTitle: "TEMPORARY INVOICE (OFFLINE)",
    provNo: "Provisional no.:",
    offNo: "Official no. after sync:",
    tempNote: "The official number is assigned after syncing with the system.",
    defaultTitle: "SALES INVOICE",
    invNo: "Invoice no.:",
    voidMark: "VOID",
    date: "Date:",
    cashier: "Cashier:",
    customer: "Customer:",
    qty: "Qty:",
    code: "Code",
    itemHead: "Item",
    variantHead: "Size/Colour",
    cashCustomer: "Cash customer",
    amountHead: "Amount",
    typeLabel: "Type",
    itemDiscount: "Item discount:",
    subtotal: "Subtotal",
    discount: "Discount",
    coupon: "Coupon",
    delivery: "Delivery",
    total: "TOTAL",
    paid: "Paid",
    due: "Due",
    refund: "Refund ",
    footer: (name) => `Thank you for visiting ${name}`,
    qrFollow: "امسح الكود لمتابعة BARTIKA على منصات التواصل والمتجر",
    qrMap: "امسح الكود لفتح موقع المحل على الخريطة",
    methods: { cash: "Cash", instapay: "InstaPay", visa: "Visa", store_credit: "Store credit", loyalty_points: "Loyalty points" },
  },
  ar: {
    tempTitle: "فاتورة مؤقتة (دون اتصال)",
    provNo: "رقم مؤقت:",
    offNo: "الرقم الرسمي بعد الاعتماد:",
    tempNote: "تُعتمد وتأخذ رقمها الرسمي بعد المزامنة مع النظام.",
    defaultTitle: "فاتورة بيع",
    invNo: "رقم الفاتورة:",
    voidMark: "ملغاة",
    date: "التاريخ:",
    cashier: "الكاشير:",
    customer: "العميل:",
    qty: "الكمية:",
    code: "كود",
    itemHead: "الصنف",
    variantHead: "المقاس/اللون",
    cashCustomer: "عميل نقدي",
    amountHead: "السعر",
    typeLabel: "نوع الطلب",
    itemDiscount: "خصم الصنف:",
    subtotal: "الإجمالي قبل الخصم",
    discount: "الخصم",
    coupon: "خصم الكود",
    delivery: "التوصيل",
    total: "الصافي",
    paid: "المدفوع",
    due: "المتبقي",
    refund: "مرتجع ",
    footer: (name) => `شكرًا لزيارتكم ${name}`,
    qrFollow: "امسح الكود لمتابعة BARTIKA على منصات التواصل والمتجر",
    qrMap: "امسح الكود لفتح موقع المحل على الخريطة",
    methods: { cash: "نقدي", instapay: "إنستاباي", visa: "فيزا", store_credit: "رصيد المتجر", loyalty_points: "نقاط ولاء" },
  },
};

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function money(n: number, lang: "en" | "ar"): string {
  // Arabic receipts use the shop's one money format, so paper and screen agree.
  if (lang === "ar") return sharedMoney(n);
  const s = (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${s} EGP`;
}

function formatDate(value: string, lang: "en" | "ar"): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  // The shop is in Cairo: a receipt printed in UTC is two hours off and looks authoritative.
  return d.toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", {
    timeZone: "Africa/Cairo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Nested QR markup must carry the SVG namespace or it will not render inside the rasterized image. */
const QR_SVG_PX = 118;

function svgWithNs(markup: string): string {
  const s = String(markup || "");
  if (!s) return "";
  // The rasterizer honours the SVG's own width/height attributes, so the print size is set here
  // as well as in CSS: otherwise the QR stays at the page size it was rendered at (84px).
  return s
    .replace(/<svg(?![^>]*\sxmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"')
    .replace(/(<svg[^>]*?)\swidth="[^"]*"/, '$1 width="' + QR_SVG_PX + '"')
    .replace(/(<svg[^>]*?)\sheight="[^"]*"/, '$1 height="' + QR_SVG_PX + '"');
}

export function buildReceiptHtml(
  receipt: ThermalReceipt,
  store: ThermalReceiptStore,
  official = "",
  opts: ThermalReceiptOpts = {},
): string {
  const cfg = (store.receipt_config || {}) as Record<string, unknown>;
  const show = (key: string, dflt: boolean) => (cfg[key] === undefined ? dflt : Boolean(cfg[key]));
  const lang: "en" | "ar" = cfg.receipt_language === "ar" ? "ar" : "en";
  const T = STR[lang];
  const name = lang === "ar" ? store.store_name_ar || store.store_name || "بارتيكا جينز" : store.store_name || "BARTIKA JEANS";
  const temporary = opts.temporary !== false;
  const M = (n: number) => money(n, lang);
  let rows = "";
  for (const l of receipt.lines) {
    // The model name and its size/colour sit on separate lines: a name with a parenthesised
    // tail broke into a dangling "(" and a stray "/" when it wrapped on 80mm paper.
    const variantNote = [l.size, l.color].filter(Boolean).map((v) => esc(v)).join(" · ");
    const code = String(l.code ?? "").trim();
    const meta =
      (code ? `${esc(T.code)} ${esc(code)} · ` : "") +
      `${T.qty} ${esc(l.qty)} × ${M(l.price)}` +
      (Number(l.discount) > 0 ? ` · ${T.itemDiscount} ${M(Number(l.discount))}` : "");
    rows += `<tr><td class="r-cell-item"><b>${esc(l.name)}</b><br /><small>${meta}</small></td><td class="r-cell-var">${variantNote || "—"}</td><td class="r-cell-amt">${M(l.price * l.qty)}</td></tr>`;
  }
  let pays = "";
  for (const pay of receipt.payments || []) {
    pays += `<tr><th>${pay.refund ? T.refund : ""}${esc(T.methods[pay.method] || pay.method)}</th><td>${pay.refund ? "−" : ""}${M(pay.amount)}${pay.reference ? ` · ${esc(pay.reference)}` : ""}</td></tr>`;
  }
  let out = "";
  // Every field sits in its own thin black box, following the shop's reference receipt.
  out += '<div class="r-head">';
  if (show("show_logo", true)) out += '<div class="r-logo-box"><img src="/thermal-logo.png" alt="" width="72" height="72" style="object-fit:contain" /></div>';
  out += `<h1>${esc(name)}</h1>`;
  if (show("show_store_phone", true) && store.phone) out += `<div dir="ltr">${esc(store.phone)}</div>`;
  // The address is whatever the shop typed in Settings. When it is empty nothing prints:
  // a made-up address on a receipt is worse than no address.
  if (show("show_store_address", true)) {
    const storeAddress = store.address ? String(store.address).trim() : "";
    if (storeAddress) out += `<div class="r-addr">${esc(storeAddress)}</div>`;
  }
  out += "</div>";
  let fields = `<tr><th>${T.typeLabel}</th><td>${esc(opts.title || T.defaultTitle)}</td></tr>`;
  // Offline receipts print as a normal sale invoice (shop request): the device number is the invoice number.
  fields += `<tr><th>${T.invNo}</th><td dir="ltr">${esc(receipt.local_number)}</td></tr>`;
  if (temporary && official) fields += `<tr><th>${T.offNo}</th><td dir="ltr">${esc(official)}</td></tr>`;
  fields += `<tr><th>${T.date}</th><td>${esc(formatDate(receipt.created_at, lang))}</td></tr>`;
  if (show("show_seller", true) && opts.seller) fields += `<tr><th>${T.cashier}</th><td>${esc(opts.seller)}</td></tr>`;
  // A stored "عميل · <handle>" is a placeholder the order flow writes, not a name to hand a customer.
  const rawCustomer = String(receipt.customer_name || "").trim();
  const realCustomer = /^عميل\s*·/.test(rawCustomer) ? "" : rawCustomer;
  const customerDisplay = realCustomer || (rawCustomer || receipt.customer_phone ? T.cashCustomer : "");
  if (show("show_customer", true) && (customerDisplay || receipt.customer_phone)) {
    fields += `<tr><th>${T.customer}</th><td>${esc(customerDisplay)}${receipt.customer_phone ? ` <span dir="ltr">${esc(receipt.customer_phone)}</span>` : ""}</td></tr>`;
  }
  if (opts.status === "void") fields += `<tr><th>${T.voidMark}</th><td><b>${T.voidMark}</b></td></tr>`;
  out += `<table class="r-tbl">${fields}</table>`;
  out += `<table class="r-tbl"><tr><th>${T.itemHead}</th><th>${T.variantHead}</th><th>${T.amountHead}</th></tr>${rows}</table>`;
  let totRows = `<tr><th>${T.subtotal}</th><td>${M(receipt.subtotal)}</td></tr>`;
  if (show("show_discount", true) && receipt.discount_amount > 0) totRows += `<tr><th>${T.discount}</th><td>${M(receipt.discount_amount)}</td></tr>`;
  if (Number(receipt.coupon_discount || 0) > 0) totRows += `<tr><th>${T.coupon} ${esc(receipt.coupon_code || "")}</th><td>${M(Number(receipt.coupon_discount))}</td></tr>`;
  if (Number(opts.shipping_amount) > 0) totRows += `<tr><th>${T.delivery}</th><td>${M(Number(opts.shipping_amount))}</td></tr>`;
  out += `<table class="r-tbl">${totRows}</table>`;
  out += `<div class="r-total-box"><span>${T.total}</span><b>${M(receipt.total)}</b></div>`;
  out += `<table class="r-tbl"><tr><th>${T.paid}</th><td>${M(receipt.paid)}</td></tr><tr><th>${T.due}</th><td>${M(receipt.due)}</td></tr></table>`;
  if (show("show_payment_methods", false) && pays) out += `<table class="r-tbl">${pays}</table>`;
  // The exchange policy and the thank-you line are always Arabic (shop request 46773388).
  if (show("show_exchange_policy", true)) {
    const policy = exchangePolicyText(store.exchange_days == null ? 3 : Number(store.exchange_days));
    if (policy) out += `<div class="r-small">${esc(policy)}</div>`;
  }
  if (cfg.extra_note) out += `<div class="r-note-box">${esc(cfg.extra_note)}</div>`;
  out += `<div class="r-small">${esc(cfg.footer_text || `شكرًا لزيارتكم ${name}`)}</div>`;
  if (show("show_qr", true) && store.qr_links_svg) out += `<div class="r-qr">${svgWithNs(store.qr_links_svg)}<span>${T.qrFollow}</span></div>`;
  if (show("show_location_qr", true) && store.qr_map_svg) out += `<div class="r-qr">${svgWithNs(store.qr_map_svg)}<span>${T.qrMap}</span></div>`;
  out = `<div class="r-doc">${out}</div>`;
  if (lang === "ar") out = `<div dir="rtl">${out}</div>`;
  return out;
}

export const RECEIPT_CSS = "@font-face{font-family:'Cairo';font-style:normal;font-weight:700;font-display:block;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0600-06FF,U+0750-077F,U+0870-0891,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC}@font-face{font-family:'Cairo';font-style:normal;font-weight:700;font-display:block;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}.r-doc{font-family:'Cairo','Segoe UI',Tahoma,Arial,sans-serif;font-weight:700;color:#000;padding-bottom:18px}.r-head{text-align:center;padding-bottom:4px;margin-bottom:4px}.r-head h1{font-size:17px;margin:3px 0 1px;letter-spacing:.3px}.r-head{border-bottom:1.5px solid #000}.r-logo-box{display:inline-block;border:1px solid #000;padding:3px;margin-bottom:3px}.r-tbl{width:100%;border-collapse:collapse;margin:4px 0;table-layout:fixed}.r-tbl th,.r-tbl td{border:1px solid #000;padding:2px 4px;font-size:10.5px;font-weight:700;vertical-align:top;word-wrap:break-word}.r-tbl th{font-weight:700;text-align:start;width:40%}.r-tbl td{text-align:end}.r-tbl td.r-cell-item{text-align:start;width:70%}.r-tbl td.r-cell-amt{text-align:end;white-space:nowrap;width:30%}.r-tbl small{font-size:9.5px;font-weight:700}.r-tbl small.r-variant{font-size:10px;display:block;margin-top:1px}.r-sep{border-top:1px dashed #000;margin:5px 0}.r-total-box{display:flex;justify-content:space-between;gap:6px;border:2px solid #000;padding:3px 5px;margin:4px 0;font-size:14px;font-weight:700}.r-total-box b{white-space:nowrap}.r-note-box{border:1px solid #000;padding:3px 4px;margin:4px 0;font-size:10px}.r-small{font-size:9px}.r-brand{display:flex;align-items:center;justify-content:center;gap:4px;font-size:11px}.r-brand img{width:18px;height:18px}.r-addr{font-size:9px;line-height:1.4;overflow-wrap:anywhere}.r-pay{margin-top:4px}.r-qr{display:block;text-align:center;margin-top:6px}.r-qr svg{display:block;margin:0 auto 2px;width:118px;height:118px;max-width:100%}\n.r-qr span{display:block;max-width:100%;white-space:normal;overflow-wrap:anywhere;word-break:break-word;line-height:1.3;padding:0 2px;box-sizing:border-box}";

/** ~74mm of the 80mm roll (the printable area after the 3mm side padding), in CSS px. */
export const RECEIPT_WIDTH_PX = 280;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

async function assetToDataUrl(url: string): Promise<string> {
  try {
    const r = await fetch(url);
    if (!r.ok) return "";
    const blob = await r.blob();
    return await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ""));
      fr.onerror = () => resolve("");
      fr.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

/** Images referenced by URL cannot load inside an SVG-as-image: inline them as data URLs. */
async function inlineImageSrcs(html: string): Promise<string> {
  const urls = new Set<string>();
  for (const m of html.matchAll(/<img [^>]*src="([^"]+)"/g)) {
    if (!m[1].startsWith("data:")) urls.add(m[1]);
  }
  let out = html;
  for (const u of urls) {
    const d = await assetToDataUrl(u);
    if (d) out = out.split(`"${u}"`).join(`"${d}"`);
    else out = out.replace(/<img [^>]*\/>/g, (tag) => (tag.includes(u) ? "" : tag));
  }
  return out;
}

/**
 * Render receipt HTML to a PNG data URL at scale×RECEIPT_WIDTH_PX pixels wide. The thermal
 * driver prints images as graphics, so Arabic content prints correctly even though the
 * driver has no Arabic code page. Returns "" on any failure so the caller can fall back
 * to plain DOM printing.
 */
export async function rasterizeReceiptHtml(html: string, widthPx = RECEIPT_WIDTH_PX, scale = 3): Promise<string> {
  try {
    const safeHtml = await inlineImageSrcs(html);
    const holder = document.createElement("div");
    holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${widthPx}px;background:#fff;`;
    const body = document.createElement("div");
    body.setAttribute("style", `width:${widthPx}px;direction:ltr;font-family:'Cairo','Segoe UI',Tahoma,Arial,sans-serif;font-size:11px;line-height:1.45;color:#000;background:#fff;padding:4px 2px;`);
    const st = document.createElement("style");
    st.textContent = RECEIPT_CSS;
    body.appendChild(st);
    const content = document.createElement("div");
    content.innerHTML = safeHtml;
    body.appendChild(content);
    holder.appendChild(body);
    document.body.appendChild(holder);
    const height = Math.max(1, Math.ceil(body.offsetHeight));
    // The body carries its own 2px side padding, so the document is a few px wider than the
    // nominal roll width. Rasterise to the measured width or the right edge is cut off.
    const width = Math.max(widthPx, Math.ceil(body.offsetWidth));
    holder.parentNode?.removeChild(holder);
    const xhtml = `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${widthPx}px;direction:ltr;font-family:Arial,Tahoma,sans-serif;font-size:11px;line-height:1.45;color:#000;background:#fff;padding:4px 2px;"><style>${RECEIPT_CSS}</style>${safeHtml}</div>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const im = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    if (!im) return "";
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(im, 0, 0);
    try {
      return canvas.toDataURL("image/png");
    } catch {
      return "";
    }
  } catch {
    return "";
  }
}

/* ---------------------------------------------------------------------------
   Generic element rasterizer: print any existing block (daily Z-report,
   customer statement) as an image so the thermal driver renders Arabic
   correctly. Computed styles are copied inline because an SVG used as an
   image cannot see the page's stylesheets.
--------------------------------------------------------------------------- */

const STYLE_PROPS = [
  "direction", "unicode-bidi", "font-family", "font-size", "font-weight", "font-style", "line-height",
  "letter-spacing", "text-align", "text-decoration", "text-transform", "white-space", "word-break",
  "overflow-wrap", "color", "background-color", "background-image", "background-size", "background-position",
  "border-top-width", "border-top-style", "border-top-color", "border-right-width", "border-right-style",
  "border-right-color", "border-bottom-width", "border-bottom-style", "border-bottom-color",
  "border-left-width", "border-left-style", "border-left-color", "border-radius", "border-collapse",
  "border-spacing", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "display", "width", "max-width",
  "min-width", "height", "max-height", "min-height", "box-sizing", "flex-direction", "flex-wrap",
  "flex-grow", "flex-shrink", "flex-basis", "justify-content", "align-items", "align-self", "gap",
  "grid-template-columns", "order", "vertical-align", "list-style", "table-layout", "object-fit",
];

const SELF_CLOSING = new Set([
  "br", "img", "hr", "input", "col", "link", "meta", "source", "wbr",
  "path", "rect", "circle", "line", "polyline", "polygon", "ellipse", "stop", "use",
]);

function escAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
function escText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function serializeElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === "script" || tag === "style" || tag === "noscript" || tag === "template") return "";
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden") return "";
  let style = "";
  for (const p of STYLE_PROPS) {
    const v = cs.getPropertyValue(p);
    if (v) style += `${p}:${v};`;
  }
  let attrs = ` style="${escAttr(style)}"`;
  for (const a of Array.from(el.attributes)) {
    const n = a.name.toLowerCase();
    if (n === "class" || n === "style" || n.startsWith("on")) continue;
    attrs += ` ${n}="${escAttr(a.value)}"`;
  }
  if (SELF_CLOSING.has(tag) && el.childNodes.length === 0) return `<${tag}${attrs} />`;
  let inner = "";
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3) inner += escText(child.textContent || "");
    else if (child.nodeType === 1) inner += serializeElement(child as Element);
  }
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

/**
 * Rasterize an existing element (laid out off-screen at widthPx so print-width styles win)
 * into a PNG data URL. Returns "" on any failure so the caller can fall back to DOM print.
 */
export async function rasterizeElement(node: HTMLElement, widthPx: number, scale = 3): Promise<string> {
  try {
    const holder = document.createElement("div");
    holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${widthPx}px;background:#fff;direction:${getComputedStyle(node).direction};`;
    const clone = node.cloneNode(true) as HTMLElement;
    clone.removeAttribute("id");
    holder.appendChild(clone);
    document.body.appendChild(holder);
    const height = Math.max(1, Math.ceil(clone.offsetHeight));
    const xhtmlBody = serializeElement(clone);
    if (holder.parentNode) holder.parentNode.removeChild(holder);
    if (!xhtmlBody) return "";
    const safe = await inlineImageSrcs(xhtmlBody);
    const xhtml = `<div xmlns="http://www.w3.org/1999/xhtml">${safe}</div>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${height}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const im = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    if (!im) return "";
    const canvas = document.createElement("canvas");
    canvas.width = widthPx * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(im, 0, 0);
    try {
      return canvas.toDataURL("image/png");
    } catch {
      return "";
    }
  } catch {
    return "";
  }
}
