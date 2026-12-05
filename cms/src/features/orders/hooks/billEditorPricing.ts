import type { OrderShiftCode, Product, ProductVariant } from "@/shared/types";

export interface BillLineDraft {
  uid: string;
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  color: string;
  size: string;
  originalUnitPrice: number;
  quantity: number;
  isGift: boolean;
  discountType: "NONE" | "PERCENT" | "AMOUNT";
  discountValue: number;
}

export interface BillLineCalc {
  unitPrice: number;
  discountAmount: number;
  lineTotal: number;
}

export interface BillPricingSummary {
  lineCalcs: BillLineCalc[];
  rawSubtotal: number;
  itemDiscountTotal: number;
  subtotal: number;
  billDiscountAmount: number;
  cardFee: number;
  totalAmount: number;
  effectiveDebt: number;
  paidNow: number;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toInputDateStr(raw?: string | null): string {
  const dt = raw ? new Date(raw) : new Date();
  const valid = isNaN(dt.getTime()) ? new Date() : dt;
  return `${valid.getFullYear()}-${pad2(valid.getMonth() + 1)}-${pad2(valid.getDate())}`;
}

export function toInputTimeStr(raw?: string | null): string {
  const dt = raw ? new Date(raw) : new Date();
  const valid = isNaN(dt.getTime()) ? new Date() : dt;
  return `${pad2(valid.getHours())}:${pad2(valid.getMinutes())}`;
}

export function inferShiftFromTime(hhmm: string): OrderShiftCode {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return "SHIFT_1";
  const mins = Number(m[1]) * 60 + Number(m[2]);
  return mins >= 17 * 60 + 30 ? "SHIFT_2" : "SHIFT_1";
}

export function makeVariantKey(color?: string, size?: string): string {
  return `${String(color || "").trim().toUpperCase()}__${String(size || "").trim().toUpperCase()}`;
}

export function resolveVariantUnitPrice(prod: Product, v?: ProductVariant | null): number {
  if (v) {
    if (Number(v.effectiveSellingPrice) > 0) return Number(v.effectiveSellingPrice);
    if (Number(v.sellingPrice) > 0) return Number(v.sellingPrice);
  }
  return Math.max(0, Number(prod.sellingPrice) || 0);
}

export function computeUnitPriceFromLineTotal(
  targetLineTotal: number,
  quantity: number
): number {
  const safeQty = Math.max(1, Math.round(Number(quantity) || 1));
  const safeTotal = Math.max(0, Math.round(Number(targetLineTotal) || 0));
  return Math.max(0, Math.round(safeTotal / safeQty));
}

export async function fetchAllPagedItems<T>(
  fetchPage: (page: number, pageSize: number) => Promise<{
    data: T[];
    meta?: Record<string, any>;
  }>,
  pageSize = 200,
  maxPages = 50
): Promise<T[]> {
  const all: T[] = [];
  let page = 1;
  while (page <= maxPages) {
    const res = await fetchPage(page, pageSize);
    const batch = Array.isArray(res.data) ? res.data : [];
    all.push(...batch);
    const pg = res.meta?.pagination;
    if (!pg || !pg.hasNext || batch.length === 0) {
      break;
    }
    page += 1;
  }
  return all;
}

export function computeBillPricingSummary(params: {
  lines: BillLineDraft[];
  billDiscountType: "NONE" | "PERCENT" | "AMOUNT";
  billDiscountValue: number;
  paymentMethod: "CASH" | "BANKING" | "CARD" | "OTHER";
  hasCardFee: boolean;
  cardFeePercent: number;
  debtAmount: number;
}): BillPricingSummary {
  const {
    lines,
    billDiscountType,
    billDiscountValue,
    paymentMethod,
    hasCardFee,
    cardFeePercent,
    debtAmount,
  } = params;

  let rawSubtotal = 0;
  let itemDiscountTotal = 0;
  let subtotal = 0;

  const lineCalcs = lines.map((l) => {
    const qty = Math.max(1, Math.round(Number(l.quantity) || 1));
    const origPrice = Math.max(0, Math.round(Number(l.originalUnitPrice) || 0));
    if (l.isGift) {
      return { unitPrice: 0, discountAmount: 0, lineTotal: 0 };
    }
    const discVal =
      l.discountType === "PERCENT"
        ? Math.min(100, Math.max(0, Number(l.discountValue) || 0))
        : l.discountType === "AMOUNT"
          ? Math.min(origPrice, Math.max(0, Math.round(Number(l.discountValue) || 0)))
          : 0;
    const discPerUnit =
      l.discountType === "PERCENT"
        ? Math.round((origPrice * discVal) / 100)
        : l.discountType === "AMOUNT"
          ? discVal
          : 0;
    const unitPrice = Math.max(0, origPrice - discPerUnit);
    const discountAmount = discPerUnit * qty;
    const lineTotal = unitPrice * qty;

    rawSubtotal += origPrice * qty;
    itemDiscountTotal += discountAmount;
    subtotal += lineTotal;
    return { unitPrice, discountAmount, lineTotal };
  });

  const cleanBillDiscVal =
    billDiscountType === "PERCENT"
      ? Math.min(100, Math.max(0, Number(billDiscountValue) || 0))
      : billDiscountType === "AMOUNT"
        ? Math.min(subtotal, Math.max(0, Math.round(Number(billDiscountValue) || 0)))
        : 0;
  const billDiscountAmount =
    billDiscountType === "PERCENT"
      ? Math.round((subtotal * cleanBillDiscVal) / 100)
      : billDiscountType === "AMOUNT"
        ? cleanBillDiscVal
        : 0;

  const afterBillDiscount = Math.max(0, subtotal - billDiscountAmount);
  const effectiveFeePct =
    paymentMethod === "CARD" && hasCardFee ? Math.max(0, Number(cardFeePercent) || 0) : 0;
  const cardFee =
    effectiveFeePct > 0 ? Math.round((afterBillDiscount * effectiveFeePct) / 100) : 0;
  const totalAmount = afterBillDiscount + cardFee;

  const effectiveDebt =
    paymentMethod === "OTHER"
      ? Math.min(totalAmount, Math.max(0, Math.round(Number(debtAmount) || 0)))
      : 0;
  const paidNow = Math.max(0, totalAmount - effectiveDebt);

  return {
    lineCalcs,
    rawSubtotal,
    itemDiscountTotal,
    subtotal,
    billDiscountAmount,
    cardFee,
    totalAmount,
    effectiveDebt,
    paidNow,
  };
}
