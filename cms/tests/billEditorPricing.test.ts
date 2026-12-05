import { describe, expect, it } from "vitest";
import {
  computeBillPricingSummary,
  computeUnitPriceFromLineTotal,
  extractInitialSplitAmounts,
  fetchAllPagedItems,
  formatSplitDetailText,
  inferShiftFromTime,
  serializeSplitPayments,
} from "@/features/orders/hooks/billEditorPricing";

describe("features/orders/hooks/billEditorPricing", () => {
  it("infers SHIFT_1 before 17:30 and SHIFT_2 from 17:30 onwards", () => {
    expect(inferShiftFromTime("09:15")).toBe("SHIFT_1");
    expect(inferShiftFromTime("17:29")).toBe("SHIFT_1");
    expect(inferShiftFromTime("17:30")).toBe("SHIFT_2");
    expect(inferShiftFromTime("20:45")).toBe("SHIFT_2");
  });

  it("reverse-calculates unit price when editing yellow line total directly", () => {
    expect(computeUnitPriceFromLineTotal(4200000, 1)).toBe(4200000);
    expect(computeUnitPriceFromLineTotal(3000000, 2)).toBe(1500000);
    expect(computeUnitPriceFromLineTotal(0, 3)).toBe(0);
  });

  it("computes item discounts, gift lines, bill discount, card fee, and debt accurately", () => {
    const summary = computeBillPricingSummary({
      lines: [
        {
          uid: "1",
          productId: "p1",
          productCode: "SP1",
          productName: "Vợt 1",
          unit: "Cây",
          color: "Đỏ",
          size: "",
          originalUnitPrice: 1000000,
          quantity: 2,
          isGift: false,
          discountType: "PERCENT",
          discountValue: 10,
        },
        {
          uid: "2",
          productId: "p2",
          productCode: "SP2",
          productName: "Quấn cán",
          unit: "Cuộn",
          color: "",
          size: "",
          originalUnitPrice: 100000,
          quantity: 1,
          isGift: true,
          discountType: "NONE",
          discountValue: 0,
        },
      ],
      billDiscountType: "AMOUNT",
      billDiscountValue: 100000,
      paymentMethod: "CARD",
      hasCardFee: true,
      cardFeePercent: 2,
      debtAmount: 0,
    });

    // 2 * 1.000.000 = 2.000.000; giảm 10% dòng = 200.000 -> subtotal = 1.800.000
    // giảm bill 100.000 -> còn 1.700.000; phí thẻ 2% = 34.000 -> totalAmount = 1.734.000
    expect(summary.rawSubtotal).toBe(2000000);
    expect(summary.itemDiscountTotal).toBe(200000);
    expect(summary.subtotal).toBe(1800000);
    expect(summary.billDiscountAmount).toBe(100000);
    expect(summary.cardFee).toBe(34000);
    expect(summary.totalAmount).toBe(1734000);
  });

  it("fetches all product pages beyond the 200-item API pageSize cap", async () => {
    const pages: Record<number, number[]> = {
      1: Array.from({ length: 200 }, (_, i) => i + 1),
      2: Array.from({ length: 200 }, (_, i) => i + 201),
      3: Array.from({ length: 55 }, (_, i) => i + 401),
    };
    const requestedPages: number[] = [];

    const all = await fetchAllPagedItems<number>(async (page, pageSize) => {
      requestedPages.push(page);
      return {
        data: pages[page] || [],
        meta: {
          pagination: {
            page,
            pageSize,
            total: 455,
            totalPages: 3,
            hasNext: page < 3,
            hasPrev: page > 1,
          },
        },
      };
    }, 200);

    expect(requestedPages).toEqual([1, 2, 3]);
    expect(all).toHaveLength(455);
    expect(all[0]).toBe(1);
    expect(all[454]).toBe(455);
  });

  it("preserves existing splitPayments for OTHER orders and computes splitDiff accurately", () => {
    const splits = extractInitialSplitAmounts({
      _id: "o1",
      orderCode: "HD-0999",
      customerName: "Khách",
      customerPhone: "0905123456",
      paymentMethod: "OTHER",
      splitPayments: [
        { method: "BANKING", amount: 700000 },
        { method: "CASH", amount: 300000 },
      ],
      hasCardFee: false,
      subtotal: 1000000,
      cardFee: 0,
      totalAmount: 1000000,
      note: "",
      status: "PAID",
      items: [],
      createdAt: "2026-12-05T10:00:00.000Z",
    });

    expect(splits).toEqual({
      CASH: 300000,
      BANKING: 700000,
      CARD: 0,
      DEBT: 0,
    });

    const serialized = serializeSplitPayments(splits);
    expect(serialized).toEqual([
      { method: "CASH", amount: 300000 },
      { method: "BANKING", amount: 700000 },
    ]);
    expect(formatSplitDetailText(serialized)).toContain("Tiền mặt");
    expect(formatSplitDetailText(serialized)).toContain("Chuyển khoản");

    const summary = computeBillPricingSummary({
      lines: [
        {
          uid: "1",
          productId: "p1",
          productCode: "SP1",
          productName: "Vợt 1",
          unit: "Cây",
          color: "",
          size: "",
          originalUnitPrice: 1200000,
          quantity: 1,
          isGift: false,
          discountType: "NONE",
          discountValue: 0,
        },
      ],
      billDiscountType: "NONE",
      billDiscountValue: 0,
      paymentMethod: "OTHER",
      hasCardFee: false,
      cardFeePercent: 0,
      debtAmount: 0,
      splitAmounts: splits,
    });

    expect(summary.totalAmount).toBe(1200000);
    expect(summary.splitTotal).toBe(1000000);
    expect(summary.splitDiff).toBe(200000);
  });
});
