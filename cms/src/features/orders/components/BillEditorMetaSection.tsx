"use client";

import React from "react";
import type { Order, OrderShiftCode, StaffUser } from "@/shared/types";
import { formatNumberDots, formatVND, parseNumberDots } from "@/shared/utils/format";
import {
  SPLIT_PAYMENT_FIELDS,
  type BillPricingSummary,
  type SplitMethodKey,
  type SplitPaymentAmounts,
} from "../hooks/billEditorPricing";

interface BillEditorMetaSectionProps {
  mode: "create" | "edit";
  order?: Order | null;
  isFinancialLocked: boolean;
  staffList: StaffUser[];
  orderDate: string;
  setOrderDate: (v: string) => void;
  orderTime: string;
  onTimeChange: (v: string) => void;
  shiftCode: OrderShiftCode;
  setShiftCode: (v: OrderShiftCode) => void;
  soldByStaffId: string;
  setSoldByStaffId: (v: string) => void;
  orderStatus: "PAID" | "DRAFT";
  setOrderStatus: (v: "PAID" | "DRAFT") => void;
  customerPhone: string;
  setCustomerPhone: (v: string) => void;
  customerName: string;
  setCustomerName: (v: string) => void;
  customerLookupHint: string;
  billDiscountType: "NONE" | "PERCENT" | "AMOUNT";
  setBillDiscountType: (v: "NONE" | "PERCENT" | "AMOUNT") => void;
  billDiscountValue: number;
  setBillDiscountValue: (v: number) => void;
  paymentMethod: "CASH" | "BANKING" | "CARD" | "OTHER";
  onPaymentMethodChange: (v: "CASH" | "BANKING" | "CARD" | "OTHER") => void;
  paymentMethodDetail: string;
  setPaymentMethodDetail: (v: string) => void;
  splitAmounts: SplitPaymentAmounts;
  setSplitMethodAmount: (method: SplitMethodKey, amount: number) => void;
  fillRemainingSplit: (method: SplitMethodKey) => void;
  hasCardFee: boolean;
  setHasCardFee: (v: boolean) => void;
  cardFeePercent: number;
  setCardFeePercent: (v: number) => void;
  debtDueDate: string;
  setDebtDueDate: (v: string) => void;
  pricingSummary: BillPricingSummary;
  note: string;
  setNote: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  quickReasons: string[];
}

export function BillEditorMetaSection({
  mode,
  order,
  isFinancialLocked,
  staffList,
  orderDate,
  setOrderDate,
  orderTime,
  onTimeChange,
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
  onPaymentMethodChange,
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
  pricingSummary,
  note,
  setNote,
  reason,
  setReason,
  quickReasons,
}: BillEditorMetaSectionProps) {
  return (
    <div className="lg:col-span-5 space-y-3">
      {/* Khối Thời gian & Nhân viên */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
          2. Ngày bán, Ca & Nhân viên
        </h4>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Ngày hóa đơn *
            </label>
            <input
              type="date"
              required
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Giờ bán *
            </label>
            <input
              type="time"
              required
              value={orderTime}
              onChange={(e) => onTimeChange(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Ca ghi nhận *
            </label>
            <select
              value={shiftCode}
              onChange={(e) => setShiftCode(e.target.value as OrderShiftCode)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="SHIFT_1">Ca 1 (08:30 - 17:30)</option>
              <option value="SHIFT_2">Ca 2 (12:00 - 21:00)</option>
              <option value="BOTH">Cả ngày (BOTH)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Nhân viên bán (Sales)
            </label>
            <select
              value={soldByStaffId}
              onChange={(e) => setSoldByStaffId(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="">-- Người đang đăng nhập --</option>
              {staffList.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.fullName} ({s.role})
                </option>
              ))}
            </select>
          </div>
        </div>

        {(mode === "create" || order?.status === "DRAFT") && !isFinancialLocked && (
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Trạng thái hóa đơn
            </label>
            <select
              value={orderStatus}
              onChange={(e) => setOrderStatus(e.target.value as "PAID" | "DRAFT")}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="PAID">PAID — Đã thanh toán (Trừ tồn Kho Tầng 1)</option>
              <option value="DRAFT">DRAFT — Lưu bản nháp (Chưa trừ kho)</option>
            </select>
          </div>
        )}
      </div>

      {/* Khối Khách hàng */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
          3. Khách hàng
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Số điện thoại *
            </label>
            <input
              type="tel"
              required
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="VD: 0905123456"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
            />
            {customerLookupHint && (
              <div className="text-[10px] text-teal-700 font-semibold mt-0.5">
                {customerLookupHint}
              </div>
            )}
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Tên khách hàng *
            </label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nhập họ tên khách..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            />
          </div>
        </div>
      </div>

      {/* Khối Giảm giá & Thanh toán */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
          4. Giảm giá Bill & Thanh toán
        </h4>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Giảm tổng Bill
            </label>
            <select
              disabled={isFinancialLocked}
              value={billDiscountType}
              onChange={(e) => {
                setBillDiscountType(e.target.value as "NONE" | "PERCENT" | "AMOUNT");
                setBillDiscountValue(0);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="NONE">Không giảm</option>
              <option value="PERCENT">Giảm theo %</option>
              <option value="AMOUNT">Giảm số tiền (VND)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Mức giảm Bill
            </label>
            <input
              type="text"
              disabled={isFinancialLocked || billDiscountType === "NONE"}
              value={
                billDiscountType === "NONE"
                  ? "0"
                  : billDiscountType === "PERCENT"
                    ? String(billDiscountValue || "")
                    : formatNumberDots(billDiscountValue)
              }
              onChange={(e) => {
                if (billDiscountType === "PERCENT") {
                  setBillDiscountValue(
                    Math.min(100, Math.max(0, Number(e.target.value) || 0))
                  );
                } else {
                  setBillDiscountValue(parseNumberDots(e.target.value));
                }
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-right font-mono text-xs disabled:opacity-50"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1">
            Phương thức thanh toán *
          </label>
          <select
            disabled={isFinancialLocked}
            value={paymentMethod}
            onChange={(e) =>
              onPaymentMethodChange(
                e.target.value as "CASH" | "BANKING" | "CARD" | "OTHER"
              )
            }
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
          >
            <option value="CASH">Tiền mặt (CASH)</option>
            <option value="BANKING">Chuyển khoản (BANKING)</option>
            <option value="CARD">Quẹt thẻ (CARD)</option>
            <option value="OTHER">Khác / Tách TT / Công nợ (OTHER)</option>
          </select>
        </div>

        {paymentMethod === "CARD" && (
          <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg p-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={isFinancialLocked}
                checked={hasCardFee}
                onChange={(e) => setHasCardFee(e.target.checked)}
              />
              Tính phí quẹt thẻ (%)
            </label>
            {hasCardFee && (
              <input
                type="number"
                step="0.1"
                min="0"
                disabled={isFinancialLocked}
                value={cardFeePercent}
                onChange={(e) => setCardFeePercent(Math.max(0, Number(e.target.value) || 0))}
                className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-right font-mono text-xs"
              />
            )}
          </div>
        )}

        {paymentMethod === "OTHER" && (
          <div className="space-y-2.5 bg-amber-50/60 border border-amber-200 rounded-lg p-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold text-slate-800">
                Phân bổ thanh toán hỗn hợp / Công nợ *
              </span>
              {pricingSummary.totalAmount > 0 && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded font-mono ${
                    pricingSummary.splitDiff === 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {pricingSummary.splitDiff === 0
                    ? `Khớp 100%: ${formatVND(pricingSummary.splitTotal)}`
                    : pricingSummary.splitDiff > 0
                      ? `Thiếu: ${formatVND(pricingSummary.splitDiff)}`
                      : `Dư: +${formatVND(Math.abs(pricingSummary.splitDiff))}`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {SPLIT_PAYMENT_FIELDS.map((field) => {
                const isDebtField = field.key === "DEBT";
                const val = splitAmounts[field.key] || 0;
                return (
                  <div key={field.key}>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label
                        className={`text-[11px] font-bold ${
                          isDebtField ? "text-amber-900" : "text-slate-700"
                        }`}
                      >
                        {field.label}
                      </label>
                      {!isFinancialLocked && pricingSummary.splitDiff !== 0 && (
                        <button
                          type="button"
                          onClick={() => fillRemainingSplit(field.key)}
                          className="text-[10px] font-extrabold text-teal-700 hover:underline cursor-pointer"
                          title="Tự động điền phần tiền còn lệch vào kênh này"
                        >
                          Bù lệch
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      disabled={isFinancialLocked}
                      value={val > 0 ? formatNumberDots(val) : ""}
                      placeholder="0"
                      onChange={(e) =>
                        setSplitMethodAmount(field.key, parseNumberDots(e.target.value))
                      }
                      className={`w-full px-2.5 py-1.5 rounded-lg border bg-white text-right font-mono text-xs font-bold disabled:opacity-60 ${
                        isDebtField ? "border-amber-300" : "border-slate-300"
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {(splitAmounts.DEBT > 0 || Boolean(debtDueDate)) && (
              <div>
                <label className="block text-[11px] font-bold text-amber-900 mb-1">
                  Hạn hẹn trả nợ
                </label>
                <input
                  type="date"
                  value={debtDueDate}
                  onChange={(e) => setDebtDueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Ghi chú hình thức thanh toán (tùy chọn)
              </label>
              <input
                type="text"
                disabled={isFinancialLocked}
                value={paymentMethodDetail}
                onChange={(e) => setPaymentMethodDetail(e.target.value)}
                placeholder="Bỏ trống để tự sinh theo các khoản tách ở trên..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
          </div>
        )}

        <div className="rounded-lg bg-white border border-slate-200 p-2.5 space-y-1 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500">Tiền hàng niêm yết:</span>
            <span className="font-mono font-semibold">
              {formatVND(pricingSummary.rawSubtotal)}
            </span>
          </div>
          {(pricingSummary.itemDiscountTotal > 0 ||
            pricingSummary.billDiscountAmount > 0) && (
            <div className="flex justify-between text-rose-700">
              <span>Tổng giảm giá:</span>
              <span className="font-mono font-semibold">
                -
                {formatVND(
                  pricingSummary.itemDiscountTotal + pricingSummary.billDiscountAmount
                )}
              </span>
            </div>
          )}
          {pricingSummary.cardFee > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Phí thẻ:</span>
              <span className="font-mono font-semibold">
                +{formatVND(pricingSummary.cardFee)}
              </span>
            </div>
          )}
          <div className="pt-1 border-t border-slate-100 flex justify-between font-extrabold text-sm">
            <span className="text-slate-900">Tổng thanh toán:</span>
            <span className="font-mono text-brand-ink">
              {formatVND(pricingSummary.totalAmount)}
            </span>
          </div>
          {pricingSummary.effectiveDebt > 0 && (
            <div className="flex justify-between text-[11px] font-bold text-amber-800">
              <span>Thực thu lúc mua: {formatVND(pricingSummary.paidNow)}</span>
              <span>Còn nợ: {formatVND(pricingSummary.effectiveDebt)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Khối Ghi chú & Lý do kiểm toán */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 space-y-2.5">
        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1">
            Ghi chú hóa đơn
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
          />
        </div>

        <div>
          <label className="block text-[11px] font-extrabold text-brand-ink mb-1">
            Lý do {mode === "create" ? "tạo bill theo ngày chọn" : "chỉnh sửa bill"} (bắt buộc) *
          </label>
          <div className="flex flex-wrap gap-1 mb-1.5">
            {quickReasons.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className="px-2 py-0.5 rounded-md bg-white hover:bg-teal-100 border border-teal-200 text-[10px] font-semibold text-slate-700 cursor-pointer"
              >
                {r}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Nhập lý do chi tiết để lưu lịch sử kiểm toán..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-teal-300 bg-white text-xs"
          />
        </div>
      </div>
    </div>
  );
}
