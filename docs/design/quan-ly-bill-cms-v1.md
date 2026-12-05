# Thiết kế UI/UX: Quản lý Bill nâng cao trên CMS (`cms/src/features/orders/`)

## 1. Mục tiêu trải nghiệm
Thiết kế cho `CEO`, `ADMIN`, `ACCOUNTANT` trên CMS theo triết lý **năng suất cao – rõ ràng – chống nhầm lẫn**:
- Thao tác **Dời ngày** tách thành modal nhỏ gọn (3 trường + lý do, xong trong 5 giây).
- Thao tác **Thêm Bill (Chọn ngày)** và **Sửa Bill** dùng chung một form biên tập hóa đơn chuyên nghiệp (`BillEditorModal`), hỗ trợ tìm nhanh sản phẩm/biến thể tồn Kho Tầng 1, tính tổng tiền/giảm giá/phí thẻ/công nợ theo thời gian thực.
- Hiển thị rõ ràng **Lịch sử chỉnh sửa (`editLogs`)** và trạng thái khóa tài chính đối với đơn đã Đổi/Trả hoặc đã thu nợ.

---

## 2. Danh sách màn hình & Component (`cms/src/features/orders/`)

1. **Thanh công cụ & Bảng Đơn hàng ([OrdersTableSection.tsx](file:///Users/nguynbao/workspace/11sport-IT/cms/src/features/orders/components/OrdersTableSection.tsx))**
   - **Hàng lọc mở rộng**:
     - Ô tìm kiếm mã đơn / tên / SĐT khách.
     - Bộ lọc khoảng ngày: `Từ ngày` (`input[type="date"]`) – `Đến ngày` (`input[type="date"]`) + nút xóa nhanh lọc ngày.
     - Các dropdown sẵn có: Trạng thái, PTTT, Công nợ.
   - **Nút hành động chính trên Header**:
     - Nút nổi bật `+ Thêm Bill (Chọn ngày)` (`bg-brand-ink` / `bg-teal-600 text-white font-bold`, icon `PlusCircle`), chỉ hiển thị khi vai trò thuộc `CEO`, `ADMIN`, `ACCOUNTANT`.
   - **Cột Mã Đơn & Ngày**:
     - Hiển thị `orderCode`, ngày giờ `formatDateTime(ord.createdAt)` + nhãn Ca (`Ca 1` / `Ca 2`).
     - Nếu `ord.editLogs?.length > 0`: gắn badge nhỏ `Đã điều chỉnh` (`bg-sky-50 text-sky-700 border-sky-200`) để kế toán nhận diện ngay.
   - **Cột Thao tác trên từng dòng**:
     - Giữ nguyên: `Chi tiết`, `Trả hàng`, `Chốt đơn`/`Xóa` (nếu `DRAFT`), `PDF (K80/A4)`.
     - Chỉ thêm 1 nút **`Sửa Bill`** (icon `Pencil`, tone `indigo` rõ ràng) cho `CEO`/`ADMIN`/`ACCOUNTANT` (gộp luôn cả chỉnh ngày/giờ/ca bán vào bên trong Modal Sửa Bill để giao diện gọn nhẹ).

2. **Modal Tạo mới / Chỉnh sửa Bill (`BillEditorModal.tsx` — Component mới)**
   - Kích thước: `max-w-4xl` (`ResponsiveModal`), bố cục 2 cột trên Desktop (`lg:grid-cols-12`), 1 cột cuộn mượt trên Mobile/Tablet.
   - **Chế độ 1: Tạo Bill theo ngày chọn (`mode = "create"`)**
     - Mặc định trạng thái tạo: `PAID` (Đã thanh toán & trừ kho Tầng 1) hoặc tùy chọn lưu `DRAFT`.
   - **Chế độ 2: Chỉnh sửa Bill (`mode = "edit"`)**
     - Tự động nạp dữ liệu đơn hiện tại.
     - Nếu đơn `isFinancialLocked` (đã có Đổi/Trả hoặc đã thu nợ 1 phần): hiển thị hộp cảnh báo màu hổ phách (`bg-amber-50 border-amber-300`) giải thích rõ: *"Đơn hàng đã phát sinh Đổi/Trả hoặc thu nợ nên hệ thống khóa phần Sản phẩm & Thanh toán để bảo toàn công nợ/sổ kho. Bạn vẫn có thể sửa Ngày bán, Nhân viên bán, Khách hàng và Ghi chú."*
   - **Cột trái (7/12) — Sản phẩm mua & Quà tặng**:
     - Ô tìm kiếm sản phẩm theo tên / mã SP / mã con biến thể (lọc từ danh mục sản phẩm có tồn Tầng 1).
     - Bảng/danh sách các dòng hàng trong bill:
       - Chọn biến thể `Màu / Size` (nếu SP có `variants`), hiển thị tồn Tầng 1 khả dụng (`Tồn T1 + SL đơn đang giữ`).
       - Tăng/giảm `Số lượng`, bật/tắt `🎁 Quà tặng`, chọn giảm giá dòng (`Không` / `%` / `VND`).
       - Xem thành tiền từng dòng tức thì.
   - **Cột phải (5/12) — Thời gian, Nhân sự, Khách hàng & Thanh toán**:
     - Khối **Thời gian & Nhân viên bán**: `Ngày bán *`, `Giờ bán *`, `Ca bán *`, dropdown `Nhân viên bán (Sales)` (nạp từ `/api/v1/staff`, mặc định người đang đăng nhập hoặc nhân viên gốc của đơn).
     - Khối **Khách hàng**: `Số điện thoại *` (hỗ trợ tự tra cứu tên khách cũ qua `/customers/lookup` khi gõ đủ SĐT) + `Tên khách hàng *`.
     - Khối **Giảm giá Bill & Phương thức thanh toán**:
       - Giảm tổng bill (`NONE` / `PERCENT` / `AMOUNT`).
       - PTTT: `CASH`, `BANKING`, `CARD` (tùy chọn phí thẻ `%`), `OTHER` (nhập chi tiết / số tiền công nợ `debtAmount` + hạn trả `debtDueDate`).
       - Bảng tổng kết tiền realtime: `Tiền hàng`, `Giảm giá`, `Phí thẻ`, `Tổng thanh toán`, `Khách trả ngay` / `Còn nợ`.
     - Khối **Ghi chú & Lý do kiểm toán**:
       - `Ghi chú in trên hóa đơn` (mặc định `"Giá đã bao gồm thuế"`).
       - `Lý do tạo bù / chỉnh sửa bill *` (bắt buộc nhập, nổi bật viền `teal`/`amber`).

4. **Chi tiết đơn hàng ([OrderDetailModal.tsx](file:///Users/nguynbao/workspace/11sport-IT/cms/src/features/orders/components/OrderDetailModal.tsx))**
   - Bổ sung nút `Dời ngày` và `Sửa Bill` ngay ở thanh footer (cho `CEO`/`ADMIN`/`ACCOUNTANT`).
   - Bổ sung khối **Nhật ký điều chỉnh hóa đơn (`editLogs`)** ở cuối modal: hiển thị timeline thời gian, người thực hiện (`byName` + `byRole`), loại thao tác, lý do và danh sách chi tiết thay đổi `trước → sau`.

---

## 3. Responsive & Khả năng truy cập
- Vùng chạm các nút `+/-`, nút thao tác trên bảng và chip gợi ý lý do đạt tối thiểu `36px–44px`.
- Đầy đủ trạng thái: đang tải danh sách SP/nhân viên, tìm không thấy SP, cảnh báo vượt tồn Tầng 1 ngay trên dòng hàng, khóa nút submit khi đang lưu, và thông báo thành công/lỗi rõ ràng.
