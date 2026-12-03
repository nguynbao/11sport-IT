# Feature Dịch vụ Kỹ thuật (`services/`)

Quản lý danh mục loại dịch vụ (căng vợt, sửa chữa...) và đơn dịch vụ từ tiếp nhận tới thu tiền/trả đồ.

## Cấu trúc
- `hooks/useServiceManagement.ts`: State, bộ lọc và các thao tác cập nhật trạng thái/thanh toán đơn dịch vụ.
- `components/`: `ServiceManagementModule.tsx`, `ServiceOrdersTab.tsx`, `ServiceTypesTab.tsx`, `ServicePaymentModal.tsx`, `ServiceEditModal.tsx`.

## Tab Ký gửi vợt 2hand
- Tab riêng `CONSIGNMENT` (độc lập với quyền quản lý loại dịch vụ): mọi vai trò mở được module đều xem được; **Kế toán chỉ xem** (nút thêm / sửa / đổi trạng thái / xóa do `useConsignment` ẩn theo vai trò: chỉ `CEO`, `ADMIN` thao tác).

