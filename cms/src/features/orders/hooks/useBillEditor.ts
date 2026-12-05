import { useEffect, useMemo, useState } from "react";
import type {
  DiscountType,
  Order,
  OrderShiftCode,
  Product,
  StaffUser,
} from "@/shared/types";
import { apiRequest, getStoredUser } from "@/shared/api/client";
import { API_ENDPOINTS } from "@/shared/api/endpoints";
import { cleanPhoneDigits, formatVND, formatVariantLabel } from "@/shared/utils/format";
import {
  type BillLineDraft,
  type SplitMethodKey,
  type SplitPaymentAmounts,
  computeBillPricingSummary,
  createEmptySplitAmounts,
  extractInitialSplitAmounts,
  fetchAllPagedItems,
  formatSplitDetailText,
  inferShiftFromTime,
  makeVariantKey,
  resolveVariantUnitPrice,
  serializeSplitPayments,
  toInputDateStr,
  toInputTimeStr,
} from "./billEditorPricing";

export const CREATE_BILL_REASONS = [
  "Sales quên bấm bill trong ngày",
  "Nhập bù hóa đơn bán lẻ tại quầy",
  "Tạo đơn đặt trước theo ngày hẹn",
];

export const EDIT_BILL_REASONS = [
  "Sales quên bấm bill / Dời ngày bán",
  "Sales bấm sai sản phẩm / biến thể",
  "Điều chỉnh phương thức thanh toán",
  "Cập nhật chiết khấu / quà tặng",
];

interface UseBillEditorParams {
  open: boolean;
  mode: "create" | "edit";
  order?: Order | null;
  hasRelatedReturns?: boolean;
  onSuccess: (saved: Order, mode: "create" | "edit") => void;
}

export function useBillEditor({
  open,
  mode,
  order,
  hasRelatedReturns = false,
  onSuccess,
}: UseBillEditorParams) {
  const [products, setProducts] = useState<Product[]>([]);
  const [staffList, setStaffList] = useState<StaffUser[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [prodSearch, setProdSearch] = useState("");
  const [lines, setLines] = useState<BillLineDraft[]>([]);
  const [editingLineTotal, setEditingLineTotal] = useState<{
    uid: string;
    raw: string;
  } | null>(null);

  const [orderDate, setOrderDate] = useState("");
  const [orderTime, setOrderTime] = useState("");
  const [shiftCode, setShiftCode] = useState<OrderShiftCode>("SHIFT_1");
  const [soldByStaffId, setSoldByStaffId] = useState("");
  const [orderStatus, setOrderStatus] = useState<"PAID" | "DRAFT">("PAID");

  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerLookupHint, setCustomerLookupHint] = useState("");

  const [billDiscountType, setBillDiscountType] = useState<"NONE" | "PERCENT" | "AMOUNT">("NONE");
  const [billDiscountValue, setBillDiscountValue] = useState(0);

  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "BANKING" | "CARD" | "OTHER">("CASH");
  const [paymentMethodDetail, setPaymentMethodDetail] = useState("");
  const [splitAmounts, setSplitAmounts] = useState<SplitPaymentAmounts>(
    createEmptySplitAmounts
  );
  const [hasCardFee, setHasCardFee] = useState(true);
  const [cardFeePercent, setCardFeePercent] = useState(1.8);
  const [debtDueDate, setDebtDueDate] = useState("");

  const [note, setNote] = useState("Giá đã bao gồm thuế");
  const [reason, setReason] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const isFinancialLocked = useMemo(() => {
    if (mode !== "edit" || !order) return false;
    if (hasRelatedReturns) return true;
    if (order.status === "PARTIALLY_RETURNED" || order.status === "FULLY_RETURNED") {
      return true;
    }
    if ((order.items || []).some((it) => Number(it.returnedQuantity || 0) > 0)) {
      return true;
    }
    if ((order.debtPayments?.length || 0) > 0 || (order.debtAdjustments?.length || 0) > 0) {
      return true;
    }
    return false;
  }, [mode, order, hasRelatedReturns]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingCatalog(true);
    Promise.all([
      fetchAllPagedItems<Product>((page, pageSize) =>
        apiRequest<Product[]>(
          `${API_ENDPOINTS.PRODUCTS.BASE}?page=${page}&pageSize=${pageSize}`
        )
      ),
      fetchAllPagedItems<StaffUser>((page, pageSize) =>
        apiRequest<StaffUser[]>(
          `${API_ENDPOINTS.STAFF.BASE}?page=${page}&pageSize=${pageSize}`
        )
      ),
    ])
      .then(([allProds, allStaff]) => {
        if (cancelled) return;
        setProducts(allProds);
        setStaffList(allStaff.filter((s) => s.status !== "LOCKED"));
      })
      .catch(() => {
        // ignore catalog load failure; handled on submit if needed
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg("");
    setProdSearch("");
    setCustomerLookupHint("");
    setEditingLineTotal(null);

    const storedUser = getStoredUser() as any;
    const defaultStaffId = String(storedUser?.userId || storedUser?._id || "");

    if (mode === "edit" && order) {
      const initDate =
        order.shiftDate && /^\d{4}-\d{2}-\d{2}$/.test(order.shiftDate)
          ? order.shiftDate
          : toInputDateStr(order.createdAt);
      const initTime = toInputTimeStr(order.createdAt);
      const initShift: OrderShiftCode =
        order.shiftCode === "SHIFT_1" ||
        order.shiftCode === "SHIFT_2" ||
        order.shiftCode === "BOTH"
          ? order.shiftCode
          : inferShiftFromTime(initTime);

      setOrderDate(initDate);
      setOrderTime(initTime);
      setShiftCode(initShift);
      setSoldByStaffId(order.createdBy || defaultStaffId);
      setOrderStatus(order.status === "DRAFT" ? "DRAFT" : "PAID");

      setCustomerPhone(order.customerPhone || "");
      setCustomerName(order.customerName || "");

      setLines(
        (order.items || []).map((it, idx) => {
          const isGift = Boolean(it.isGift) || it.discountType === "GIFT";
          const dType =
            !isGift && (it.discountType === "PERCENT" || it.discountType === "AMOUNT")
              ? it.discountType
              : "NONE";
          return {
            uid: `line_${idx}_${Date.now()}`,
            productId: String(it.productId),
            productCode: it.productCode || "",
            productName: it.productName || "",
            unit: it.unit || "Cái",
            color: it.color || "",
            size: it.size || "",
            originalUnitPrice: Math.max(
              0,
              Number(it.originalUnitPrice ?? it.unitPrice) || 0
            ),
            quantity: Math.max(1, Number(it.quantity) || 1),
            isGift,
            discountType: dType,
            discountValue: isGift ? 0 : Math.max(0, Number(it.discountValue) || 0),
          };
        })
      );

      setBillDiscountType(
        order.billDiscountType === "PERCENT" || order.billDiscountType === "AMOUNT"
          ? order.billDiscountType
          : "NONE"
      );
      setBillDiscountValue(Math.max(0, Number(order.billDiscountValue) || 0));

      setPaymentMethod(order.paymentMethod || "CASH");
      setPaymentMethodDetail(order.paymentMethodDetail || "");
      setSplitAmounts(extractInitialSplitAmounts(order));
      setHasCardFee(Boolean(order.hasCardFee));
      setCardFeePercent(
        Number(order.cardFeePercent) > 0
          ? Number(order.cardFeePercent)
          : order.hasCardFee
            ? 1.8
            : 0
      );
      setDebtDueDate(order.debtDueDate ? toInputDateStr(order.debtDueDate) : "");
      setNote(order.note || "Giá đã bao gồm thuế");
      setReason("");
    } else {
      const nowIso = new Date().toISOString();
      const initTime = toInputTimeStr(nowIso);
      setOrderDate(toInputDateStr(nowIso));
      setOrderTime(initTime);
      setShiftCode(inferShiftFromTime(initTime));
      setSoldByStaffId(defaultStaffId);
      setOrderStatus("PAID");

      setCustomerPhone("");
      setCustomerName("");
      setLines([]);
      setBillDiscountType("NONE");
      setBillDiscountValue(0);
      setPaymentMethod("CASH");
      setPaymentMethodDetail("");
      setSplitAmounts(createEmptySplitAmounts());
      setHasCardFee(true);
      setCardFeePercent(1.8);
      setDebtDueDate("");
      setNote("Giá đã bao gồm thuế");
      setReason("");
    }
  }, [open, mode, order]);

  useEffect(() => {
    if (!open) return;
    const digits = cleanPhoneDigits(customerPhone);
    if (digits.length < 9) {
      setCustomerLookupHint("");
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{ name?: string; phone?: string } | null>(
          `${API_ENDPOINTS.CUSTOMERS.LOOKUP}?phone=${encodeURIComponent(digits)}`
        );
        if (!cancelled && res.data?.name) {
          setCustomerLookupHint(`Khách quen: ${res.data.name}`);
          setCustomerName((prev) => (prev.trim() ? prev : res.data!.name!));
        } else if (!cancelled) {
          setCustomerLookupHint("");
        }
      } catch {
        if (!cancelled) setCustomerLookupHint("");
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, customerPhone]);

  const prodById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(String(p._id), p));
    return map;
  }, [products]);

  const heldQtyMap = useMemo(() => {
    const m = new Map<string, number>();
    if (mode !== "edit" || !order || order.status === "DRAFT") return m;
    for (const it of order.items || []) {
      const k = `${it.productId}__${makeVariantKey(it.color, it.size)}`;
      m.set(k, (m.get(k) || 0) + Math.max(0, Number(it.quantity) || 0));
    }
    return m;
  }, [mode, order]);

  const filteredProducts = useMemo(() => {
    const kw = prodSearch.trim().toLowerCase();
    if (!kw) return products.slice(0, 12);
    return products
      .filter((p) => {
        if (p.code.toLowerCase().includes(kw)) return true;
        if (p.name.toLowerCase().includes(kw)) return true;
        if ((p.brandName || "").toLowerCase().includes(kw)) return true;
        if (
          (p.variants || []).some(
            (v) =>
              (v.variantCode || "").toLowerCase().includes(kw) ||
              (v.color || "").toLowerCase().includes(kw) ||
              (v.size || "").toLowerCase().includes(kw)
          )
        ) {
          return true;
        }
        return false;
      })
      .slice(0, 20);
  }, [products, prodSearch]);

  const addProductToBill = (prod: Product) => {
    if (isFinancialLocked) return;
    const variants = Array.isArray(prod.variants) ? prod.variants : [];
    const chosenVar =
      variants.find((v) => Number(v.stockFloor1 || 0) > 0) || variants[0] || null;
    const color = chosenVar ? String(chosenVar.color || "").trim() : "";
    const size = chosenVar ? String(chosenVar.size || "").trim().toUpperCase() : "";
    const unitPrice = resolveVariantUnitPrice(prod, chosenVar);

    setLines((prev) => {
      const existingIdx = prev.findIndex(
        (l) =>
          l.productId === String(prod._id) &&
          makeVariantKey(l.color, l.size) === makeVariantKey(color, size) &&
          !l.isGift
      );
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      const varLabel = formatVariantLabel(color, size);
      return [
        ...prev,
        {
          uid: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          productId: String(prod._id),
          productCode: chosenVar?.variantCode || prod.code,
          productName: varLabel ? `${prod.name} (${varLabel})` : prod.name,
          unit: prod.unit || "Cái",
          color,
          size,
          originalUnitPrice: unitPrice,
          quantity: 1,
          isGift: false,
          discountType: "NONE",
          discountValue: 0,
        },
      ];
    });
    setProdSearch("");
  };

  const pricingSummary = useMemo(
    () =>
      computeBillPricingSummary({
        lines,
        billDiscountType,
        billDiscountValue,
        paymentMethod,
        hasCardFee,
        cardFeePercent,
        debtAmount: splitAmounts.DEBT,
        splitAmounts,
      }),
    [
      lines,
      billDiscountType,
      billDiscountValue,
      paymentMethod,
      hasCardFee,
      cardFeePercent,
      splitAmounts,
    ]
  );

  const handlePaymentMethodChange = (
    nextMethod: "CASH" | "BANKING" | "CARD" | "OTHER"
  ) => {
    setPaymentMethod(nextMethod);
    if (nextMethod === "OTHER") {
      setSplitAmounts((prev) => {
        const curSum = prev.CASH + prev.BANKING + prev.CARD + prev.DEBT;
        if (curSum > 0) return prev;
        return {
          CASH: Math.max(0, pricingSummary.totalAmount),
          BANKING: 0,
          CARD: 0,
          DEBT: 0,
        };
      });
    }
  };

  const setSplitMethodAmount = (method: SplitMethodKey, amount: number) => {
    const cleanAmt = Math.max(0, Math.round(Number(amount) || 0));
    setSplitAmounts((prev) => ({
      ...prev,
      [method]: cleanAmt,
    }));
  };

  const fillRemainingSplit = (method: SplitMethodKey) => {
    setSplitAmounts((prev) => {
      const otherSum = (["CASH", "BANKING", "CARD", "DEBT"] as SplitMethodKey[])
        .filter((k) => k !== method)
        .reduce((sum, k) => sum + Math.max(0, Math.round(Number(prev[k]) || 0)), 0);
      return {
        ...prev,
        [method]: Math.max(0, pricingSummary.totalAmount - otherSum),
      };
    });
  };

  const handleTimeChange = (nextTime: string) => {
    setOrderTime(nextTime);
    if (shiftCode !== "BOTH") {
      setShiftCode(inferShiftFromTime(nextTime));
    }
  };

  const handleVariantSelect = (lineUid: string, variantValue: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.uid !== lineUid) return l;
        const prod = prodById.get(l.productId);
        if (!prod) return l;
        const [rawColor, rawSize] = variantValue.split("|||");
        const color = rawColor || "";
        const size = rawSize || "";
        const matchedVar = (prod.variants || []).find(
          (v) => makeVariantKey(v.color, v.size) === makeVariantKey(color, size)
        );
        const varLabel = formatVariantLabel(color, size);
        return {
          ...l,
          color,
          size,
          productCode: matchedVar?.variantCode || prod.code,
          productName: varLabel ? `${prod.name} (${varLabel})` : prod.name,
          originalUnitPrice: resolveVariantUnitPrice(prod, matchedVar),
        };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanPhone = cleanPhoneDigits(customerPhone);
    if (!cleanPhone) {
      setErrorMsg("Vui lòng nhập số điện thoại khách hàng.");
      return;
    }
    if (!customerName.trim()) {
      setErrorMsg("Vui lòng nhập tên khách hàng.");
      return;
    }
    if (!isFinancialLocked && lines.length === 0) {
      setErrorMsg("Đơn hàng phải có ít nhất 1 sản phẩm.");
      return;
    }
    if (!orderDate) {
      setErrorMsg("Vui lòng chọn ngày hóa đơn.");
      return;
    }
    if (reason.trim().length < 3) {
      setErrorMsg("Vui lòng nhập lý do tạo bù / chỉnh sửa hóa đơn (tối thiểu 3 ký tự).");
      return;
    }

    const effectiveSaveStatus =
      mode === "create" || order?.status === "DRAFT" ? orderStatus : "PAID";
    if (
      !isFinancialLocked &&
      paymentMethod === "OTHER" &&
      effectiveSaveStatus === "PAID" &&
      pricingSummary.totalAmount > 0 &&
      pricingSummary.splitDiff !== 0
    ) {
      setErrorMsg(
        `Tổng phân bổ thanh toán hỗn hợp (${formatVND(
          pricingSummary.splitTotal
        )}) chưa khớp với Tổng thanh toán (${formatVND(
          pricingSummary.totalAmount
        )}). Vui lòng điều chỉnh hoặc bấm "Bù lệch".`
      );
      return;
    }

    setSubmitting(true);
    try {
      const serializedSplits =
        paymentMethod === "OTHER" ? serializeSplitPayments(splitAmounts) : [];
      const resolvedPaymentDetail =
        paymentMethod === "OTHER"
          ? paymentMethodDetail.trim() || formatSplitDetailText(serializedSplits)
          : "";

      const itemsPayload = lines.map((l) => ({
        productId: l.productId,
        color: l.color,
        size: l.size,
        quantity: Math.max(1, Math.round(Number(l.quantity) || 1)),
        originalUnitPrice: Math.max(0, Math.round(Number(l.originalUnitPrice) || 0)),
        isGift: l.isGift,
        discountType: (l.isGift ? "GIFT" : l.discountType) as DiscountType,
        discountValue: l.isGift ? 100 : Math.max(0, Number(l.discountValue) || 0),
      }));

      if (mode === "create") {
        const res = await apiRequest<Order>(API_ENDPOINTS.ORDERS.BASE, {
          method: "POST",
          body: JSON.stringify({
            orderDate,
            orderTime,
            shiftCode,
            soldByStaffId: soldByStaffId || undefined,
            status: orderStatus,
            isDraft: orderStatus === "DRAFT",
            customerPhone: cleanPhone,
            customerName: customerName.trim(),
            items: itemsPayload,
            billDiscountType,
            billDiscountValue,
            paymentMethod,
            paymentMethodDetail: resolvedPaymentDetail,
            splitPayments: serializedSplits,
            hasCardFee: paymentMethod === "CARD" ? hasCardFee : false,
            cardFeePercent:
              paymentMethod === "CARD" && hasCardFee ? Number(cardFeePercent) || 0 : 0,
            debtAmount: paymentMethod === "OTHER" ? pricingSummary.effectiveDebt : 0,
            debtDueDate:
              paymentMethod === "OTHER" && pricingSummary.effectiveDebt > 0 && debtDueDate
                ? debtDueDate
                : null,
            note: note.trim() || "Giá đã bao gồm thuế",
            reason: reason.trim(),
          }),
        });
        onSuccess(res.data, "create");
      } else if (order) {
        const payload: Record<string, any> = {
          orderDate,
          orderTime,
          shiftCode,
          soldByStaffId: soldByStaffId || undefined,
          customerPhone: cleanPhone,
          customerName: customerName.trim(),
          note: note.trim() || "Giá đã bao gồm thuế",
          reason: reason.trim(),
        };

        if (!isFinancialLocked) {
          payload.status = order.status === "DRAFT" ? orderStatus : "PAID";
          payload.items = itemsPayload;
          payload.billDiscountType = billDiscountType;
          payload.billDiscountValue = billDiscountValue;
          payload.paymentMethod = paymentMethod;
          payload.paymentMethodDetail = resolvedPaymentDetail;
          payload.splitPayments = serializedSplits;
          payload.hasCardFee = paymentMethod === "CARD" ? hasCardFee : false;
          payload.cardFeePercent =
            paymentMethod === "CARD" && hasCardFee ? Number(cardFeePercent) || 0 : 0;
          payload.debtAmount = paymentMethod === "OTHER" ? pricingSummary.effectiveDebt : 0;
          payload.debtDueDate =
            paymentMethod === "OTHER" && pricingSummary.effectiveDebt > 0 && debtDueDate
              ? debtDueDate
              : null;
        } else if (debtDueDate) {
          payload.debtDueDate = debtDueDate;
        }

        const res = await apiRequest<Order>(API_ENDPOINTS.ORDERS.adminEdit(order._id), {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        onSuccess(res.data, "edit");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Không thể lưu hóa đơn. Vui lòng kiểm tra lại.");
    } finally {
      setSubmitting(false);
    }
  };

  return {
    loadingCatalog,
    staffList,
    prodById,
    heldQtyMap,
    prodSearch,
    setProdSearch,
    filteredProducts,
    lines,
    setLines,
    editingLineTotal,
    setEditingLineTotal,
    orderDate,
    setOrderDate,
    orderTime,
    handleTimeChange,
    shiftCode,
    setShiftCode,
    soldByStaffId,
    setSoldByStaffId,
    orderStatus,
    setOrderStatus,
    customerPhone,
    setCustomerPhone,
    customerName,
    setCustomerName,
    customerLookupHint,
    billDiscountType,
    setBillDiscountType,
    billDiscountValue,
    setBillDiscountValue,
    paymentMethod,
    handlePaymentMethodChange,
    paymentMethodDetail,
    setPaymentMethodDetail,
    splitAmounts,
    setSplitMethodAmount,
    fillRemainingSplit,
    hasCardFee,
    setHasCardFee,
    cardFeePercent,
    setCardFeePercent,
    debtDueDate,
    setDebtDueDate,
    note,
    setNote,
    reason,
    setReason,
    submitting,
    errorMsg,
    isFinancialLocked,
    pricingSummary,
    addProductToBill,
    handleVariantSelect,
    handleSubmit,
    quickReasons: mode === "create" ? CREATE_BILL_REASONS : EDIT_BILL_REASONS,
  };
}
