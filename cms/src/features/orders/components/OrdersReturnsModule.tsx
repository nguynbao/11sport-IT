"use client";

import React, { useEffect, useState } from "react";
import { Order, ReturnReceipt } from "@/shared/types";
import { apiRequest, getStoredUser } from "@/shared/api/client";
import { API_ENDPOINTS } from "@/shared/api/endpoints";
import { canManageBills, canProcessReturn } from "@/config/roles";
import { useOrdersReturns } from "../hooks/useOrdersReturns";
import { OrdersTableSection } from "./OrdersTableSection";
import { ReturnsTableSection } from "./ReturnsTableSection";
import OrderDetailModal from "./OrderDetailModal";
import ReturnDetailModal from "./ReturnDetailModal";
import ReturnRefundModal from "./ReturnRefundModal";
import ReturnReceiptPrintModal from "./ReturnReceiptPrintModal";
import BillEditorModal from "./BillEditorModal";

interface OrdersReturnsModuleProps {
  onOpenInvoice: (order: Order) => void;
}

export default function OrdersReturnsModule({
  onOpenInvoice,
}: OrdersReturnsModuleProps) {
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedOrderReturns, setSelectedOrderReturns] = useState<ReturnReceipt[]>([]);
  const [selectedReturn, setSelectedReturn] = useState<ReturnReceipt | null>(null);
  const [returnOrder, setReturnOrder] = useState<Order | null>(null);
  const [printableReturn, setPrintableReturn] = useState<ReturnReceipt | null>(null);
  const [billEditorState, setBillEditorState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    order: Order | null;
    hasRelatedReturns: boolean;
  }>({
    open: false,
    mode: "create",
    order: null,
    hasRelatedReturns: false,
  });
  const currentUserRole = String(getStoredUser()?.role || "").toUpperCase();
  const canReturn = canProcessReturn(currentUserRole);
  const allowManageBills = canManageBills(currentUserRole);
  const {
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    paymentFilter,
    setPaymentFilter,
    debtFilter,
    setDebtFilter,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    returnTypeFilter,
    setReturnTypeFilter,
    actionMsg,
    setActionMsg,
    loadData,
    displayedOrders,
    displayedReturns,
    ordPage,
    ordPageSize,
    ordTotal,
    ordTotalPages,
    setOrdPage,
    setOrdPageSize,
    retPage,
    retPageSize,
    retTotal,
    retTotalPages,
    setRetPage,
    setRetPageSize,
    handleConfirmDraft,
    handleDeleteDraft,
  } = useOrdersReturns({ onOpenInvoice });

  useEffect(() => {
    if (!selectedOrder) {
      setSelectedOrderReturns([]);
      return;
    }
    let cancelled = false;
    const orderRef = String(
      selectedOrder._id || selectedOrder.orderCode || selectedOrder.code || ""
    );
    if (!orderRef) {
      setSelectedOrderReturns([]);
      return;
    }
    apiRequest<ReturnReceipt[]>(
      `${API_ENDPOINTS.RETURNS.BASE}?orderId=${encodeURIComponent(orderRef)}&pageSize=100`
    )
      .then((res) => {
        if (!cancelled) {
          setSelectedOrderReturns(Array.isArray(res.data) ? res.data : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedOrderReturns(
            displayedReturns.filter(
              (r) =>
                String(r.orderId) === String(selectedOrder._id) ||
                r.orderCode === (selectedOrder.orderCode || selectedOrder.code)
            )
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrder, displayedReturns]);

  const handleOpenEditBill = async (ord: Order) => {
    let hasRets =
      ord.status === "PARTIALLY_RETURNED" || ord.status === "FULLY_RETURNED";
    if (!hasRets) {
      try {
        const res = await apiRequest<ReturnReceipt[]>(
          `${API_ENDPOINTS.RETURNS.BASE}?orderId=${encodeURIComponent(ord._id)}&pageSize=1`
        );
        hasRets = Array.isArray(res.data) && res.data.length > 0;
      } catch {
        hasRets = displayedReturns.some(
          (r) => String(r.orderId) === String(ord._id)
        );
      }
    }
    setBillEditorState({
      open: true,
      mode: "edit",
      order: ord,
      hasRelatedReturns: hasRets,
    });
  };

  return (
    <div className="space-y-6">
      <OrdersTableSection
        search={search}
        setSearch={setSearch}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        paymentFilter={paymentFilter}
        setPaymentFilter={setPaymentFilter}
        debtFilter={debtFilter}
        setDebtFilter={setDebtFilter}
        fromDate={fromDate}
        setFromDate={setFromDate}
        toDate={toDate}
        setToDate={setToDate}
        actionMsg={actionMsg}
        displayedOrders={displayedOrders}
        ordPage={ordPage}
        ordPageSize={ordPageSize}
        ordTotal={ordTotal}
        ordTotalPages={ordTotalPages}
        setOrdPage={setOrdPage}
        setOrdPageSize={setOrdPageSize}
        canReturn={canReturn}
        canManageBills={allowManageBills}
        onSelectOrder={setSelectedOrder}
        onOpenInvoice={onOpenInvoice}
        onOpenReturn={setReturnOrder}
        onOpenCreateBill={() =>
          setBillEditorState({
            open: true,
            mode: "create",
            order: null,
            hasRelatedReturns: false,
          })
        }
        onOpenEditBill={handleOpenEditBill}
        onConfirmDraft={handleConfirmDraft}
        onDeleteDraft={handleDeleteDraft}
      />

      <ReturnsTableSection
        displayedReturns={displayedReturns}
        returnTypeFilter={returnTypeFilter}
        setReturnTypeFilter={setReturnTypeFilter}
        retPage={retPage}
        retPageSize={retPageSize}
        retTotal={retTotal}
        retTotalPages={retTotalPages}
        setRetPage={setRetPage}
        setRetPageSize={setRetPageSize}
        onSelectReturn={setSelectedReturn}
        onPrintReturn={setPrintableReturn}
      />

      <OrderDetailModal
        order={selectedOrder}
        relatedReturns={selectedOrderReturns}
        canReturn={canReturn}
        canManageBills={allowManageBills}
        onClose={() => setSelectedOrder(null)}
        onOpenInvoice={onOpenInvoice}
        onOpenReturn={(ord) => setReturnOrder(ord)}
        onOpenEditBill={handleOpenEditBill}
        onSelectReturn={(r) => {
          setSelectedOrder(null);
          setSelectedReturn(r);
        }}
      />

      <ReturnDetailModal
        returnReceipt={selectedReturn}
        onClose={() => setSelectedReturn(null)}
        onPrint={(r) => setPrintableReturn(r)}
      />

      <ReturnRefundModal
        order={returnOrder}
        onClose={() => setReturnOrder(null)}
        onSuccess={async (created) => {
          setReturnOrder(null);
          await loadData();
          if (created) setPrintableReturn(created);
        }}
      />

      <ReturnReceiptPrintModal
        returnReceipt={printableReturn}
        onClose={() => setPrintableReturn(null)}
      />

      <BillEditorModal
        open={billEditorState.open}
        mode={billEditorState.mode}
        order={billEditorState.order}
        hasRelatedReturns={billEditorState.hasRelatedReturns}
        onClose={() =>
          setBillEditorState((prev) => ({ ...prev, open: false }))
        }
        onSuccess={async (saved, mode) => {
          setBillEditorState((prev) => ({ ...prev, open: false }));
          setActionMsg({
            type: "success",
            text:
              mode === "create"
                ? `Đã tạo hóa đơn ${saved.orderCode} (ngày ${saved.shiftDate || ""}) thành công!`
                : `Đã cập nhật hóa đơn ${saved.orderCode} thành công!`,
          });
          await loadData();
          if (mode === "create") {
            onOpenInvoice(saved);
          }
        }}
      />
    </div>
  );
}
