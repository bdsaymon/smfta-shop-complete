import jsPDF from "jspdf";
import QRCode from "qrcode";
import { siteUrl } from "@/lib/site-url";

export type StatementOrder = {
  id: string;
  product_name: string;
  package_label: string;
  price: number;
  payment_method: string;
  status: string;
  created_at: string;
  account_link?: string;
};

export type StatementMeta = {
  customerName?: string;
  customerEmail?: string;
  userId?: string;
  country?: string;
  currency?: string;
  siteUrl?: string;
  whatsapp?: string;
  telegram?: string;
  address?: string;
  hours?: string;
};

/* ---------- premium palette (white canvas, SMFTA green, charcoal ink) ---------- */
const GREEN: [number, number, number] = [16, 185, 129];
const GREEN_DEEP: [number, number, number] = [5, 122, 85];
const GREEN_SOFT: [number, number, number] = [236, 253, 245];
const INK: [number, number, number] = [26, 32, 39];
const SUB: [number, number, number] = [107, 118, 132];
const LINE: [number, number, number] = [230, 234, 239];
const CANVAS: [number, number, number] = [249, 250, 251];
const WHITE: [number, number, number] = [255, 255, 255];
const AMBER: [number, number, number] = [217, 119, 6];
const AMBER_SOFT: [number, number, number] = [255, 247, 232];
const RED: [number, number, number] = [220, 60, 60];
const RED_SOFT: [number, number, number] = [254, 240, 240];

const W = 210;
const H = 297;
const M = 13;
const CW = W - M * 2;

const F = "helvetica";

function money(n: number, cur = "BDT") {
  const v = Number(n || 0);
  return `${(Number.isInteger(v) ? v : v.toFixed(2)).toLocaleString()} ${cur}`;
}
const title = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Truncate to a hard millimetre width so columns can never collide. */
function fit(doc: jsPDF, text: string, maxW: number) {
  let t = String(text ?? "");
  if (doc.getTextWidth(t) <= maxW) return t;
  while (t.length > 1 && doc.getTextWidth(`${t}...`) > maxW) t = t.slice(0, -1);
  return `${t.trim()}...`;
}

/** Rounded card with a whisper-soft drop shadow. */
function card(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r = 5,
  fill: [number, number, number] = WHITE,
  stroke: [number, number, number] | null = LINE,
) {
  doc.setFillColor(244, 245, 247);
  doc.roundedRect(x + 0.7, y + 1.1, w, h, r, r, "F");
  doc.setFillColor(...fill);
  if (stroke) {
    doc.setDrawColor(...stroke);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, w, h, r, r, "FD");
  } else {
    doc.roundedRect(x, y, w, h, r, r, "F");
  }
}

function label(doc: jsPDF, text: string, x: number, y: number, color = SUB) {
  doc.setFont(F, "bold");
  doc.setFontSize(6.4);
  doc.setTextColor(...color);
  doc.text(text.toUpperCase(), x, y, { charSpace: 0.35 });
}

function value(doc: jsPDF, text: string, x: number, y: number, size = 9.4) {
  doc.setFont(F, "bold");
  doc.setFontSize(size);
  doc.setTextColor(...INK);
  doc.text(text || "—", x, y);
}

function statusStyle(status: string) {
  const s = String(status || "").toLowerCase();
  if (s === "complete" || s === "completed" || s === "delivered")
    return { bg: GREEN_SOFT, fg: GREEN_DEEP, text: "Completed" };
  if (s === "failed" || s === "cancelled" || s === "rejected")
    return { bg: RED_SOFT, fg: RED, text: title(s) };
  return { bg: AMBER_SOFT, fg: AMBER, text: title(s) || "Pending" };
}

function badge(
  doc: jsPDF,
  x: number,
  y: number,
  text: string,
  bg: [number, number, number],
  fg: [number, number, number],
) {
  doc.setFont(F, "bold");
  doc.setFontSize(6.6);
  const w = doc.getTextWidth(text) + 5;
  doc.setFillColor(...bg);
  doc.roundedRect(x, y, w, 5.6, 2.8, 2.8, "F");
  doc.setTextColor(...fg);
  doc.text(text, x + w / 2, y + 3.8, { align: "center" });
  return w;
}

/* ---------------------------------- header ---------------------------------- */
async function header(
  doc: jsPDF,
  meta: StatementMeta,
  docNo: string,
  heading: string,
  qrData: string,
) {
  const h = 46;
  doc.setFillColor(...INK);
  doc.roundedRect(M, M, CW, h, 6, 6, "F");
  // slim green accent rail inside the card
  doc.setFillColor(...GREEN);
  doc.roundedRect(M + 4, M + 10, 1.6, h - 20, 0.8, 0.8, "F");

  // logo mark
  doc.setFillColor(...GREEN);
  doc.roundedRect(M + 8, M + 9, 11, 11, 3.4, 3.4, "F");
  doc.setTextColor(...WHITE);
  doc.setFont(F, "bold");
  doc.setFontSize(11);
  doc.text("S", M + 13.5, M + 16.6, { align: "center" });

  doc.setFontSize(16.5);
  doc.text("SMFTA SHOP", M + 23, M + 16.2);
  doc.setFont(F, "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(178, 188, 199);
  doc.text("INSTANT TOP-UP & DIGITAL SERVICES", M + 23.4, M + 21, { charSpace: 0.28 });

  doc.setFont(F, "bold");
  doc.setFontSize(9.6);
  doc.setTextColor(...WHITE);
  doc.text(heading.toUpperCase(), M + 8, M + 33, { charSpace: 0.8 });
  doc.setFont(F, "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(178, 188, 199);
  doc.text(
    `No. ${docNo}   •   Issued ${new Date().toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })}`,
    M + 8,
    M + 38.6,
  );

  // verified badge + QR
  doc.setFillColor(...GREEN);
  doc.roundedRect(M + CW - 60, M + 9, 24.5, 6.4, 3.2, 3.2, "F");
  doc.setFont(F, "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...WHITE);
  doc.text("VERIFIED", M + CW - 45.5, M + 13.3, { align: "center", charSpace: 0.3 });
  doc.setDrawColor(...WHITE);
  doc.setLineWidth(0.6);
  doc.line(M + CW - 57.5, M + 12.4, M + CW - 56.4, M + 13.5);
  doc.line(M + CW - 56.4, M + 13.5, M + CW - 54.4, M + 10.9);
  doc.setFont(F, "normal");
  doc.setFontSize(6.4);
  doc.setTextColor(178, 188, 199);
  doc.text("Scan to verify", M + CW - 60, M + 22.5);
  doc.text((meta.siteUrl || siteUrl("/")).replace(/^https?:\/\//, ""), M + CW - 60, M + 27);

  try {
    const qr = await QRCode.toDataURL(qrData, { margin: 0, width: 240 });
    doc.setFillColor(...WHITE);
    doc.roundedRect(M + CW - 31, M + 9, 23, 23, 3, 3, "F");
    doc.addImage(qr, "PNG", M + CW - 29, M + 11, 19, 19);
  } catch {
    /* QR is decorative — never block the export */
  }
  return M + h + 8;
}

/* -------------------------------- customer -------------------------------- */
function customer(doc: jsPDF, y: number, meta: StatementMeta, heading: string) {
  const h = 26;
  card(doc, M, y, CW, h, 5);
  label(doc, `${heading} prepared for`, M + 7, y + 8, GREEN_DEEP);
  const cells: Array<[string, string]> = [
    ["Customer", meta.customerName || "Valued customer"],
    ["Email", meta.customerEmail || "—"],
    ["User ID", (meta.userId || meta.customerEmail?.split("@")[0] || "guest").slice(0, 14)],
    ["Country", meta.country || "Bangladesh"],
    ["Currency", meta.currency || "BDT"],
  ];
  const colW = (CW - 14) / cells.length;
  cells.forEach(([l, v], i) => {
    const x = M + 7 + i * colW;
    if (i > 0) {
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.25);
      doc.line(x - 4, y + 12, x - 4, y + 21.5);
    }
    label(doc, l, x, y + 16);
    doc.setFont(F, "bold");
    doc.setFontSize(8.4);
    doc.setTextColor(...INK);
    doc.text(fit(doc, String(v || "—"), colW - 6), x, y + 21);
  });
  return y + h + 6;
}

/* ------------------------------ summary cards ------------------------------ */
function summary(doc: jsPDF, y: number, orders: StatementOrder[], cur: string) {
  const total = orders.reduce((s, o) => s + Number(o.price || 0), 0);
  const done = orders.filter((o) => statusStyle(o.status).text === "Completed").length;
  const pend = orders.length - done;
  const items: Array<[string, string, boolean]> = [
    [orders.length === 1 ? "Order" : "Total orders", String(orders.length), false],
    ["Completed", String(done), false],
    ["Pending", String(pend), false],
    ["Total amount", money(total, cur), true],
  ];
  const gap = 4;
  const w = (CW - gap * 3) / 4;
  const h = 22;
  items.forEach(([l, v, accent], i) => {
    const x = M + i * (w + gap);
    if (accent) {
      card(doc, x, y, w, h, 5, GREEN, null);
      label(doc, l, x + 6, y + 9, [220, 252, 240]);
      doc.setFont(F, "bold");
      doc.setFontSize(12);
      doc.setTextColor(...WHITE);
      doc.text(v, x + 6, y + 17.2);
    } else {
      card(doc, x, y, w, h, 5);
      label(doc, l, x + 6, y + 9);
      doc.setFont(F, "bold");
      doc.setFontSize(13.5);
      doc.setTextColor(...INK);
      doc.text(v, x + 6, y + 17.6);
    }
  });
  return { y: y + h + 6, total };
}

/* -------------------------------- sidebar --------------------------------- */
function sidebar(doc: jsPDF, x: number, y: number, w: number, meta: StatementMeta) {
  const rows: Array<[string, string]> = [
    ["Website", (meta.siteUrl || siteUrl("/")).replace(/^https?:\/\//, "")],
    ["WhatsApp", meta.whatsapp || "Available on site"],
    ["Telegram", meta.telegram || "Available on site"],
    ["Email", "bdsaymon2645@gmail.com"],
    ["Office", meta.address || "Dhaka, Bangladesh"],
    ["Business hours", meta.hours || "9:00 AM — 12:00 AM (daily)"],
  ];
  let h = 14;
  const lines = rows.map(([l, v]) => {
    const wrapped = doc.splitTextToSize(v, w - 12);
    h += 5 + wrapped.length * 3.5 + 3.5;
    return [l, wrapped] as [string, string[]];
  });
  h += 26; // payment partners block
  card(doc, x, y, w, h, 5);
  doc.setFillColor(...GREEN_SOFT);
  doc.roundedRect(x, y, w, 9, 5, 5, "F");
  doc.setFillColor(...GREEN_SOFT);
  doc.rect(x, y + 5, w, 4, "F");
  label(doc, "Support & contact", x + 6, y + 6, GREEN_DEEP);

  let cy = y + 16;
  lines.forEach(([l, wrapped]) => {
    label(doc, l, x + 6, cy);
    doc.setFont(F, "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...INK);
    doc.text(wrapped, x + 6, cy + 4.2);
    cy += 5 + wrapped.length * 3.5 + 3.5;
  });

  label(doc, "Payment partners", x + 6, cy + 1, GREEN_DEEP);
  partners(doc, x + 6, cy + 4, w - 12);
  return h;
}

/** Compact brand chips for the accepted payment rails. */
function partners(doc: jsPDF, x: number, y: number, w: number) {
  const chips = ["VISA", "Mastercard", "STC Pay", "Apple Pay", "G Pay", "Wallet"];
  let cx = x;
  let cy = y;
  chips.forEach((c) => {
    doc.setFont(F, "bold");
    doc.setFontSize(6.4);
    const cwid = c === "Mastercard" ? 30 : doc.getTextWidth(c) + 9;
    if (cx + cwid > x + w) {
      cx = x;
      cy += 8;
    }
    doc.setFillColor(...CANVAS);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.25);
    doc.roundedRect(cx, cy, cwid, 6.4, 3.2, 3.2, "FD");
    if (c === "Mastercard") {
      doc.setFillColor(235, 110, 60);
      doc.circle(cx + 4.2, cy + 3.2, 1.6, "F");
      doc.setFillColor(240, 170, 60);
      doc.circle(cx + 6.2, cy + 3.2, 1.6, "F");
      doc.setTextColor(...INK);
      doc.setFontSize(5.6);
      doc.text("MASTERCARD", cx + 8.4, cy + 4.3);
      doc.setFontSize(6.4);
    } else {
      doc.setTextColor(...INK);
      doc.text(c, cx + 4.5, cy + 4.3);
    }
    cx += cwid + 3;
  });
}

/* --------------------------------- table ---------------------------------- */
const ROW_H = 11.5;

function tableHead(doc: jsPDF, x: number, y: number, w: number) {
  doc.setFillColor(...INK);
  doc.roundedRect(x, y, w, 9, 3, 3, "F");
  doc.rect(x, y + 5, w, 4, "F");
  doc.setFont(F, "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...WHITE);
  const c = cols(x, w);
  doc.text("DATE", c.date, y + 6, { charSpace: 0.3 });
  doc.text("PRODUCT & PACKAGE", c.product, y + 6, { charSpace: 0.3 });
  doc.text("PAYMENT", c.pay, y + 6, { charSpace: 0.3 });
  doc.text("STATUS", c.status, y + 6, { charSpace: 0.3 });
  doc.text("AMOUNT", x + w - 4, y + 6, { align: "right", charSpace: 0.3 });
  return y + 9;
}

function cols(x: number, w: number) {
  return {
    date: x + 4,
    product: x + 22,
    pay: x + w - 62,
    status: x + w - 42,
  };
}

function rows(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  list: StatementOrder[],
  cur: string,
  startIndex: number,
) {
  const c = cols(x, w);
  let cy = y;
  list.forEach((o, i) => {
    if ((startIndex + i) % 2 === 1) {
      doc.setFillColor(251, 252, 253);
      doc.rect(x, cy, w, ROW_H, "F");
    }
    const d = new Date(o.created_at);
    doc.setFont(F, "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(...INK);
    doc.text(d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }), c.date, cy + 5);
    doc.setFont(F, "normal");
    doc.setFontSize(6.4);
    doc.setTextColor(...SUB);
    doc.text(String(d.getFullYear()), c.date, cy + 8.8);

    doc.setFont(F, "bold");
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(fit(doc, String(o.product_name || "—"), c.pay - c.product - 5), c.product, cy + 5);
    doc.setFont(F, "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(...SUB);
    doc.text(
      fit(
        doc,
        `${String(o.package_label || "Standard")}  ·  #${o.id.slice(0, 8).toUpperCase()}`,
        c.pay - c.product - 5,
      ),
      c.product,
      cy + 8.8,
    );

    doc.setFont(F, "normal");
    doc.setFontSize(7.4);
    doc.setTextColor(...INK);
    doc.text(fit(doc, String(o.payment_method || "—"), c.status - c.pay - 4), c.pay, cy + 7);

    const st = statusStyle(o.status);
    badge(doc, c.status, cy + 3, st.text, st.bg, st.fg);

    doc.setFont(F, "bold");
    doc.setFontSize(8.6);
    doc.setTextColor(...INK);
    doc.text(money(o.price, cur), x + w - 4, cy + 7, { align: "right" });

    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(x + 3, cy + ROW_H, x + w - 3, cy + ROW_H);
    cy += ROW_H;
  });
  return cy;
}

function totalsBar(doc: jsPDF, x: number, y: number, w: number, total: number, cur: string) {
  card(doc, x, y, w, 14, 4, INK, null);
  doc.setFont(F, "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(178, 188, 199);
  doc.text("Total settled amount", x + 6, y + 8.6);
  doc.setFont(F, "bold");
  doc.setFontSize(12);
  doc.setTextColor(...WHITE);
  doc.text(money(total, cur), x + w - 6, y + 9.4, { align: "right" });
  return y + 14 + 6;
}

/* --------------------------------- footer --------------------------------- */
function footer(doc: jsPDF, meta: StatementMeta, page: number, pages: number) {
  const y = H - 26;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.25);
  doc.line(M, y, W - M, y);
  doc.setFont(F, "bold");
  doc.setFontSize(8);
  doc.setTextColor(...INK);
  doc.text("Thank you for choosing SMFTA SHOP.", M, y + 6);
  doc.setFont(F, "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(...SUB);
  doc.text(
    "Need help with this statement? Contact support on WhatsApp or Telegram with your statement number.",
    M,
    y + 10.4,
  );
  doc.text("Terms & Conditions · Privacy Policy · Refund Policy · Copyright Policy — published on our website.", M, y + 14.4);
  doc.text(
    "Electronically generated statement — valid without a signature. QR code verifies authenticity.",
    M,
    y + 18.4,
  );
  doc.setFont(F, "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...GREEN_DEEP);
  doc.text(`© ${new Date().getFullYear()} SMFTA SHOP`, W - M, y + 6, { align: "right" });
  doc.setFont(F, "normal");
  doc.setTextColor(...SUB);
  doc.text(`Page ${page} of ${pages}`, W - M, y + 10.4, { align: "right" });
}

/* --------------------------------- builder -------------------------------- */
export async function buildStatementDoc(
  orders: StatementOrder[],
  meta: StatementMeta,
  heading: string,
  docNo: string,
) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const cur = meta.currency || "BDT";
  const site = (meta.siteUrl || siteUrl("/")).replace(/\/$/, "");

  doc.setFillColor(...CANVAS);
  doc.rect(0, 0, W, H, "F");

  let y = await header(doc, meta, docNo, heading, `${site}/orders?statement=${docNo}`);
  y = customer(doc, y, meta, heading);
  const s = summary(doc, y, orders, cur);
  y = s.y;

  const sbW = 62;
  const tx = M;
  const tw = CW - sbW - 5;
  const sbX = M + tw + 5;
  const sbH = sidebar(doc, sbX, y, sbW, meta);

  // transaction card (paginates when the list is long)
  const firstCap = Math.max(1, Math.floor((H - 34 - y - 25) / ROW_H));
  const pageCap = Math.floor((H - 34 - (M + 6) - 20) / ROW_H);
  const chunks: StatementOrder[][] = [];
  let rest = [...orders];
  chunks.push(rest.slice(0, firstCap));
  rest = rest.slice(firstCap);
  while (rest.length) {
    chunks.push(rest.slice(0, pageCap));
    rest = rest.slice(pageCap);
  }

  let index = 0;
  chunks.forEach((chunk, ci) => {
    if (ci > 0) {
      doc.addPage();
      doc.setFillColor(...CANVAS);
      doc.rect(0, 0, W, H, "F");
    }
    const cx = ci === 0 ? tx : M;
    const cwid = ci === 0 ? tw : CW;
    const cyStart = ci === 0 ? y : M + 6;
    const bodyH = 9 + chunk.length * ROW_H + 6;
    card(doc, cx, cyStart, cwid, bodyH, 5);
    let ry = tableHead(doc, cx + 0, cyStart, cwid);
    ry = rows(doc, cx, ry, cwid, chunk, cur, index);
    index += chunk.length;
    if (ci === chunks.length - 1) {
      totalsBar(doc, cx, ry + 6, cwid, s.total, cur);
    }
  });

  // keep the first page tall enough for the sidebar
  void sbH;

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    footer(doc, meta, p, pages);
  }
  return doc;
}

/** Full account statement — all selected orders on one premium sheet. */
export async function generateStatementPDF(orders: StatementOrder[], meta: StatementMeta = {}) {
  const doc = await buildStatementDoc(
    orders,
    meta,
    "Account Statement",
    `SMFTA-${Date.now().toString().slice(-8)}`,
  );
  doc.save(`smfta-shop-statement-${Date.now()}.pdf`);
}

/** Single-order invoice using the same premium system. */
export async function generateOrderInvoicePDF(order: StatementOrder, meta: StatementMeta = {}) {
  const doc = await buildStatementDoc(
    [order],
    meta,
    "Invoice",
    `SMFTA-${order.id.slice(0, 8).toUpperCase()}`,
  );
  doc.save(`smfta-shop-invoice-${order.id.slice(0, 8)}.pdf`);
}
