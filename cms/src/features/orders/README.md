# Feature Đơn hàng, Trả/Đổi & Công nợ (`orders/`)

Tra cứu hóa đơn POS, bản nháp, thêm bill theo ngày chọn, chỉnh sửa bill (tự động bù trừ Kho Tầng 1 & lưu nhật ký kiểm toán `editLogs`), lịch sử phiếu trả/đổi hàng và theo dõi/thu hồi công nợ khách hàng.

## Cấu trúc
- `exports.ts`: Xuất Excel danh sách đơn hàng và phiếu trả/đổi hàng.
- `hooks/`: `useOrdersReturns.ts`, `useDebtManagement.ts`, `useBillEditor.ts`, `billEditorPricing.ts`.
- `components/`: `OrdersReturnsModule.tsx`, `OrdersTableSection.tsx`, `OrderDetailModal.tsx`, `BillEditorModal.tsx`, `BillEditorProductsSection.tsx`, `BillEditorMetaSection.tsx`, `DebtManagementModule.tsx`, `DebtPaymentModal.tsx`, `ReturnRefundModal.tsx`, `ReturnDetailModal.tsx`, `ReturnReceiptPrintModal.tsx`, `ReturnsTableSection.tsx`.
