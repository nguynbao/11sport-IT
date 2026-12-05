"use client";

import React from "react";
import { AlertCircle, Lock, Save } from "lucide-react";
import type { Order } from "@/shared/types";
import { ResponsiveModal } from "@/shared/ui/ResponsiveModal";
import { formatVND } from "@/shared/utils/format";
import { useBillEditor } from "../hooks/useBillEditor";
import { BillEditorProductsSection } from "./BillEditorProductsSection";
import { BillEditorMetaSection } from "./BillEditorMetaSection";

interface BillEditorModalProps {
  open: boolean;
  mode: "create" | "edit";
  order?: Order | null;
  hasRelatedReturns?: boolean;
  onClose: () => void;
  onSuccess: (saved: Order, mode: "create" | "edit") => void;
}

export default function BillEditorModal({
  open,
  mode,
  order,
  hasRelatedReturns = false,
  onClose,
  onSuccess,
}: BillEditorModalProps) {
  const vm = useBillEditor({
    open,
    mode,
    order,
    hasRelatedReturns,
    onSuccess,
  });

  if (!open) return null;

  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      title={
        mode === "create"
          ? "Thêm Bill bán hàng (Chọn ngày / Ca)"
          : `Chỉnh sửa Bill: ${order?.orderCode || order?.code || ""}`
      }
      subtitle={
        mode === "create"
          ? "Dành cho CEO / Admin / Kế toán tạo hóa đơn vào ngày mong muốn & tự động trừ tồn Kho Tầng 1"
          : "Cập nhật thông tin hóa đơn, tự động bù trừ tồn Kho Tầng 1 và lưu vết kiểm toán"
      }
      maxWidthClass="max-w-5xl"
      footer={
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-xs text-slate-600">
            Tổng thanh toán:{" "}
            <b className="font-mono text-sm text-brand-ink">
              {formatVND(
                vm.isFinancialLocked && order
                  ? order.totalAmount
                  : vm.pricingSummary.totalAmount
              )}
            </b>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs sm:text-sm cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="cms-bill-editor-form"
              disabled={vm.submitting}
              className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {vm.submitting
                ? "Đang xử lý..."
                : mode === "create"
                  ? "Tạo Bill & Ghi nhận"
                  : "Lưu thay đổi Bill"}
            </button>
          </div>
        </div>
      }
    >
      <form id="cms-bill-editor-form" onSubmit={vm.handleSubmit} className="space-y-4">
        {vm.errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{vm.errorMsg}</span>
          </div>
        )}

        {vm.isFinancialLocked && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <b>Đơn hàng đang khóa chỉnh sửa sản phẩm & số tiền:</b> Hóa đơn này đã phát sinh
              phiếu Đổi/Trả hoặc đã thu công nợ 1 phần. Bạn vẫn có thể sửa{" "}
              <b>Ngày/Giờ/Ca bán, Nhân viên bán, Khách hàng và Ghi chú</b>.
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <BillEditorProductsSection
            lines={vm.lines}
            setLines={vm.setLines}
            lineCalcs={vm.pricingSummary.lineCalcs}
            loadingCatalog={vm.loadingCatalog}
            isFinancialLocked={vm.isFinancialLocked}
            orderStatus={vm.orderStatus}
            prodSearch={vm.prodSearch}
            setProdSearch={vm.setProdSearch}
            filteredProducts={vm.filteredProducts}
            prodById={vm.prodById}
            heldQtyMap={vm.heldQtyMap}
            editingLineTotal={vm.editingLineTotal}
            setEditingLineTotal={vm.setEditingLineTotal}
            onAddProduct={vm.addProductToBill}
            onSelectVariant={vm.handleVariantSelect}
          />

          <BillEditorMetaSection
            mode={mode}
            order={order}
            isFinancialLocked={vm.isFinancialLocked}
            staffList={vm.staffList}
            orderDate={vm.orderDate}
            setOrderDate={vm.setOrderDate}
            orderTime={vm.orderTime}
            onTimeChange={vm.handleTimeChange}
            shiftCode={vm.shiftCode}
            setShiftCode={vm.setShiftCode}
            soldByStaffId={vm.soldByStaffId}
            setSoldByStaffId={vm.setSoldByStaffId}
            orderStatus={vm.orderStatus}
            setOrderStatus={vm.setOrderStatus}
            customerPhone={vm.customerPhone}
            setCustomerPhone={vm.setCustomerPhone}
            customerName={vm.customerName}
            setCustomerName={vm.setCustomerName}
            customerLookupHint={vm.customerLookupHint}
            billDiscountType={vm.billDiscountType}
            setBillDiscountType={vm.setBillDiscountType}
            billDiscountValue={vm.billDiscountValue}
            setBillDiscountValue={vm.setBillDiscountValue}
            paymentMethod={vm.paymentMethod}
            onPaymentMethodChange={vm.handlePaymentMethodChange}
            paymentMethodDetail={vm.paymentMethodDetail}
            setPaymentMethodDetail={vm.setPaymentMethodDetail}
            splitAmounts={vm.splitAmounts}
            setSplitMethodAmount={vm.setSplitMethodAmount}
            fillRemainingSplit={vm.fillRemainingSplit}
            hasCardFee={vm.hasCardFee}
            setHasCardFee={vm.setHasCardFee}
            cardFeePercent={vm.cardFeePercent}
            setCardFeePercent={vm.setCardFeePercent}
            debtDueDate={vm.debtDueDate}
            setDebtDueDate={vm.setDebtDueDate}
            pricingSummary={vm.pricingSummary}
            note={vm.note}
            setNote={vm.setNote}
            reason={vm.reason}
            setReason={vm.setReason}
            quickReasons={vm.quickReasons}
          />
        </div>
      </form>
    </ResponsiveModal>
  );
}
