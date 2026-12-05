# Nghiệp vụ Bán hàng, Khách hàng & Công nợ (`orders/`)

Quản lý đơn bán tại quầy (trực tiếp hoặc bản nháp `DRAFT`), tạo bill theo ngày chọn / chỉnh sửa bill quản trị trên CMS (`CEO`, `ADMIN`, `ACCOUNTANT`), tra cứu/cập nhật khách hàng và thu nợ theo lịch sử công nợ.

## Cấu trúc
- `orderShift.rules.ts`: hàm thuần xác định ca làm việc, phân quyền quản trị bill (`canManageOrderBill`) và quy đổi ngày/giờ/ca hóa đơn.
- `customer.service.ts`: tra cứu nhanh khách hàng theo SĐT và danh sách khách hàng.
- `debtPayment.service.ts`: thu công nợ đơn hàng (khóa tuần tự theo `orderId`).
- `order.service.ts`: tạo đơn (hỗ trợ cả ngày/ca tùy chọn & gán nhân viên bán), lọc đơn theo khoảng ngày, lưu/sửa/xóa/chốt bản nháp, tự động tách sản phẩm Bộ sang Lẻ khi thiếu hàng tại Tầng 1.
- `orderAdmin.service.ts`: dời ngày bill (`moveOrderDate`) và chỉnh sửa bill toàn diện (`adminEditOrder`) kèm bù trừ tồn Kho Tầng 1 theo biến thể/sản phẩm, khóa tài chính đơn đã Đổi/Trả hoặc thu nợ, và ghi nhật ký kiểm toán `editLogs`.
