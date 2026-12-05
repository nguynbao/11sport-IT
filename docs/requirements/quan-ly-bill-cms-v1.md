# Đặc tả Yêu cầu: Quản lý Đơn bán hàng (Bill) nâng cao trên CMS — Dời ngày, Thêm Bill theo ngày chọn & Chỉnh sửa Bill (v1.0)

## 1. Bối cảnh & Mục tiêu kinh doanh
Trong vận hành thực tế tại cửa hàng 11 Sport, có các trường hợp nhân viên bán hàng (Sales):
- Bán hàng nhưng quên bấm bill trên POS trong ngày/ca đó → thiếu doanh thu ngày thực bán.
- Bấm nhầm ngày/ca hoặc bấm sai sản phẩm, số lượng, chiết khấu, phương thức thanh toán trên bill đã chốt (`PAID`) → lệch doanh thu theo ngày, sai quỹ tiền mặt/chuyển khoản/thẻ, lệch tồn kho Tầng 1 và lệch KPI nhân viên.

Mục tiêu: Cung cấp công cụ quản trị trên **CMS → Quản lý Đơn bán hàng (Bill)** dành riêng cho **`CEO`**, **`ADMIN`** và **`ACCOUNTANT` (Kế toán)** để:
1. **Dời bill sang ngày/ca/giờ khác** (kể cả ngày quá khứ hoặc tương lai).
2. **Thêm bill mới vào ngày/ca/giờ muốn chọn** (kèm gán nhân viên bán Sales).
3. **Chỉnh sửa nội dung bill** (khách hàng, nhân viên bán, sản phẩm/biến thể/quà tặng, giảm giá, PTTT, ngày bán) với cơ chế tự động bù trừ tồn Kho Tầng 1 và lưu vết kiểm toán bắt buộc.

---

## 2. Phạm vi
### Trong phạm vi
- **`server/`**:
  - Phân quyền thao tác quản trị bill cho 3 vai trò: `CEO`, `ADMIN`, `ACCOUNTANT`.
  - Mở rộng `GET /api/v1/orders` hỗ trợ lọc khoảng ngày (`from`, `to`) bên cạnh `date`.
  - Mở rộng `POST /api/v1/orders` nhận ngày/giờ/ca bán tùy chọn (`orderDate`, `orderTime`, `shiftCode`), nhân viên bán (`soldByStaffId`), và lý do kiểm toán (`reason`) dành cho `CEO`/`ADMIN`/`ACCOUNTANT`.
  - Thêm endpoint `PATCH /api/v1/orders/:id/date`: dời nhanh ngày, giờ, ca của hóa đơn.
  - Thêm endpoint `PATCH /api/v1/orders/:id/admin-edit`: chỉnh sửa toàn diện hóa đơn (cả `DRAFT` lẫn `PAID`), tự động tính chênh lệch tồn kho Tầng 1, cập nhật tổng chi tiêu khách hàng (`Customer.totalSpent`), và chặn sửa sản phẩm/số tiền nếu đơn đã phát sinh Đổi/Trả hoặc thu nợ.
  - Lưu lịch sử chỉnh sửa/dời ngày (`editLogs[]`) trên `Order` và cho phép cập nhật `createdAt` trên MongoDB (`immutable: false`).
- **`cms/`**:
  - Bộ lọc khoảng ngày (`Từ ngày` – `Đến ngày`) trên bảng Quản lý Đơn hàng.
  - Nút **`+ Thêm Bill (Chọn ngày)`** mở Modal tạo hóa đơn bán hàng trực tiếp trên CMS (chọn ngày/giờ/ca, chọn nhân viên bán, tìm/chọn sản phẩm + biến thể màu/size từ Kho Tầng 1, giảm giá dòng/bill, PTTT/công nợ, lý do).
  - Nút **`Dời ngày`** (Modal gọn nhẹ đổi nhanh ngày/giờ/ca + lý do) và nút **`Sửa Bill`** (Modal chỉnh sửa đầy đủ thông tin đơn + sản phẩm + thanh toán + lý do) trên từng dòng đơn hàng và trong `OrderDetailModal`.
  - Hiển thị khối **Lịch sử chỉnh sửa / Dời ngày (`editLogs`)** trong `OrderDetailModal` và nhãn nhận biết trên bảng đơn hàng.

### Ngoài phạm vi
- Không mở quyền dời ngày / sửa bill đã thanh toán trên Web POS cho nhân viên `SALES`.
- Không tự động sửa ngược các phiếu Đổi/Trả (`ReturnExchange`) hoặc phiếu thu nợ (`debtPayments`) đã lập trước đó.

---

## 3. Tác nhân & Phân quyền
| Vai trò | Xem danh sách & lịch sử sửa | Thêm bill chọn ngày | Dời ngày bill | Chỉnh sửa bill (`PAID`/`DRAFT`) |
|---|---|---|---|---|
| `CEO` | Có | Có | Có | Có |
| `ADMIN` | Có | Có | Có | Có |
| `ACCOUNTANT` | Có | Có | Có | Có |
| `SALES` / Khác | Theo quyền hiện hành | Không (`403`) | Không (`403`) | Không (`403`) |

---

## 4. User Stories
- **US-01 (Dời ngày bill):** Là `CEO`/`ADMIN`/`ACCOUNTANT`, tôi muốn dời một bill sang ngày, ca và giờ bán mong muốn kèm lý do bắt buộc, để doanh thu trên Dashboard, báo cáo nhân viên và bản in PDF phản ánh đúng ngày phát sinh thực tế.
- **US-02 (Thêm bill vào ngày chọn):** Là `CEO`/`ADMIN`/`ACCOUNTANT`, tôi muốn tạo mới một bill bán hàng vào bất kỳ ngày/ca/giờ nào tôi chọn và gán đúng nhân viên Sales bán đơn đó, để bù lại các đơn nhân viên quên bấm bill mà vẫn trừ đúng tồn Kho Tầng 1.
- **US-03 (Chỉnh sửa bill):** Là `CEO`/`ADMIN`/`ACCOUNTANT`, tôi muốn chỉnh sửa sản phẩm, số lượng, quà tặng, giảm giá, PTTT, khách hàng và nhân viên bán của bill bị bấm sai kèm lý do bắt buộc, để số tiền doanh thu và tồn kho Tầng 1 tự động khớp lại chính xác.
- **US-04 (Tra cứu lịch sử kiểm toán):** Là `CEO`/`ADMIN`/`ACCOUNTANT`, tôi muốn xem chi tiết ai đã dời/sửa bill, vào lúc nào, vì lý do gì và nội dung trước/sau thay đổi trong chi tiết hóa đơn để kiểm soát minh bạch, chống gian lận.

---

## 5. Quy tắc nghiệp vụ (Business Rules)
- **BR-01 (Phân quyền nghiêm ngặt):** Chỉ `CEO`, `ADMIN`, `ACCOUNTANT` được phép gọi `PATCH /orders/:id/date`, `PATCH /orders/:id/admin-edit`, hoặc truyền các trường quản trị (`orderDate`, `orderTime`, `soldByStaffId`) vào `POST /orders`. Các vai trò khác bị từ chối với `403 FORBIDDEN`.
- **BR-02 (Đồng bộ mốc thời gian doanh thu):** Khi chọn `orderDate` (`YYYY-MM-DD`, cho phép cả quá khứ, hôm nay và tương lai), `orderTime` (`HH:mm`) và `shiftCode` (`SHIFT_1` | `SHIFT_2` | `BOTH`):
  - Hệ thống cập nhật đồng bộ `createdAt`, `confirmedAt` (nếu đơn khác `DRAFT`), `shiftDate = orderDate` và `shiftCode`.
  - Nếu không truyền `orderTime`: khi dời/sửa đơn sẽ giữ nguyên giờ:phút gốc của đơn trên ngày mới; khi tạo mới sẽ lấy giờ hiện tại (nếu trùng hôm nay), `10:00` (nếu `SHIFT_1`) hoặc `18:30` (nếu `SHIFT_2`).
  - Nếu không truyền `shiftCode`: tự suy ra từ giờ bán (`< 17:30` → `SHIFT_1`, `>= 17:30` → `SHIFT_2`).
- **BR-03 (Gán nhân viên bán Sales):** Khi truyền `soldByStaffId` hợp lệ (nhân viên đang tồn tại trong hệ thống), đơn hàng ghi nhận `createdBy = staff._id`, `createdByName = staff.fullName` (để báo cáo Hoạt động nhân viên và Hóa đơn PDF tính đúng cho Sales đó), đồng thời giữ `confirmedBy` / `confirmedByName` là người xác nhận/thao tác trên CMS. Mặc định nếu không chọn sẽ lấy tài khoản đang đăng nhập.
- **BR-04 (Bảo vệ đơn đã Đổi/Trả hoặc đã thu nợ — Khóa tài chính):**
  - Một đơn được coi là **đã khóa tài chính (`isFinancialLocked`)** nếu: `status` là `PARTIALLY_RETURNED` / `FULLY_RETURNED`, hoặc có dòng `returnedQuantity > 0`, hoặc đã tồn tại phiếu `ReturnExchange` gắn với đơn, hoặc đã có lịch sử `debtPayments` / `debtAdjustments`.
  - Với đơn `isFinancialLocked`: **CHO PHÉP** dời ngày/giờ/ca (`orderDate`, `orderTime`, `shiftCode`), sửa tên/SĐT khách hàng, sửa nhân viên bán (`soldByStaffId`), sửa hạn nợ (`debtDueDate`) và sửa ghi chú (`note`). **CHẶN (`400 ORDER_LOCKED_BY_RETURN_OR_DEBT`)** mọi thay đổi làm đổi danh sách sản phẩm (`items`), giảm giá, PTTT, phí thẻ hoặc số tiền/công nợ.
- **BR-05 (Bù trừ chênh lệch tồn Kho Tầng 1 khi sửa đơn `PAID`):**
  - Chỉ kiểm tra tồn kho trên phần tăng thêm (`deltaQty = newQty - oldQty > 0`), không báo lỗi hết hàng đối với số lượng mà chính đơn đó đang nắm giữ. Hỗ trợ tự động tách sản phẩm Bộ tại Kho Tầng 1 nếu sản phẩm lẻ thiếu.
  - Phần giảm/xóa (`deltaQty < 0`): hoàn lại tồn vào `FLOOR_1` và ghi `StockMovement` (`type: 'ADJUSTMENT'`, `quantityChange: +|deltaQty|`, `referenceType: 'ORDER'`).
  - Phần tăng/thêm mới (`deltaQty > 0`): trừ tồn `FLOOR_1` và ghi `StockMovement` (`type: 'SALE'`, `quantityChange: -deltaQty`, `referenceType: 'ORDER'`).
  - Với đơn `DRAFT`: chưa trừ kho nên khi sửa chỉ cập nhật dữ liệu đơn (trừ khi chuyển sang `PAID` thì trừ kho như chốt đơn).
- **BR-06 (Đồng bộ chi tiêu khách hàng):** Khi sửa tổng tiền hoặc đổi SĐT khách hàng trên đơn `PAID`, tự động điều chỉnh `totalOrders` và `totalSpent` trên bảng `Customer` tương ứng.
- **BR-07 (Bắt buộc Lý do & Lưu vết `editLogs`):**
  - Mọi thao tác **Dời ngày**, **Chỉnh sửa bill**, hoặc **Thêm bill chọn ngày** trên CMS bắt buộc nhập `reason` (không rỗng, tối thiểu 3 ký tự; thiếu trả `400 EDIT_REASON_REQUIRED`).
  - Ghi thêm bản ghi vào `order.editLogs[]` gồm: `action` (`CREATE_CUSTOM_DATE` | `MOVE_DATE` | `EDIT_BILL`), `at`, `by`, `byName`, `byRole`, `reason`, và mảng `changes[]` mô tả rõ giá trị `trước → sau`.

---

## 6. Tiêu chí nghiệm thu (Acceptance Criteria)
- **AC-01 (Phân quyền):** Given tài khoản `SALES` hoặc `HR`, When gọi API dời ngày / sửa bill / tạo bill chọn ngày, Then server trả `403 FORBIDDEN`; Given `CEO`, `ADMIN`, `ACCOUNTANT`, When gọi các API trên với dữ liệu hợp lệ, Then thành công (`200`/`201`).
- **AC-02 (Dời ngày đồng bộ doanh thu):** Given đơn `HD-0001` trị giá `1.000.000 VND` tạo ngày `2026-12-05`, When `ACCOUNTANT` dời đơn sang ngày `2026-12-01` (`SHIFT_1`, `09:30`) kèm lý do `"Sales quên bấm bill ngày 01/12"`, Then `GET /reports/revenue-dashboard?from=2026-12-01&to=2026-12-01` tăng `1.000.000 VND`, ngày `2026-12-05` giảm `1.000.000 VND`, `GET /orders?date=2026-12-01` trả về `HD-0001`, và `editLogs` lưu đúng lịch sử dời ngày.
- **AC-03 (Dời/thêm ngày tương lai):** Given `CEO` chọn ngày tương lai `2026-12-20` (`SHIFT_2`, `19:00`), When tạo bill mới hoặc dời bill sang ngày đó, Then hệ thống lưu thành công `shiftDate = "2026-12-20"`, `shiftCode = "SHIFT_2"` và `createdAt` đúng ngày giờ đã chọn.
- **AC-04 (Thêm bill chọn ngày & gán Sales):** Given sản phẩm A tồn Tầng 1 = `10`, When `ADMIN` tạo bill ngày `2026-11-28` gán cho nhân viên Sales X mua `2` sản phẩm A kèm lý do, Then đơn tạo ở trạng thái `PAID`, tồn Tầng 1 còn `8`, `createdBy`/`createdByName` là Sales X, báo cáo `staff-activity` ngày `2026-11-28` ghi nhận doanh số cho Sales X.
- **AC-05 (Chỉnh sửa bill `PAID` & bù trừ tồn kho):** Given đơn `HD-0002` đã mua `3` SP A (tồn Tầng 1 hiện còn `0`) và `0` SP B (tồn Tầng 1 hiện còn `5`), When `ACCOUNTANT` sửa `HD-0002` thành `1` SP A + `2` SP B kèm đổi PTTT từ `CASH` sang `BANKING` và nhập lý do, Then hệ thống không báo lỗi thiếu tồn SP A, hoàn `+2` SP A về Tầng 1 (tồn = `2`), trừ `-2` SP B ở Tầng 1 (tồn = `3`), ghi 2 dòng `StockMovement`, cập nhật tổng tiền, `Customer.totalSpent` và `editLogs`.
- **AC-06 (Khóa tài chính đơn đã Đổi/Trả hoặc thu nợ):** Given đơn `HD-0003` đã trả hàng 1 phần (`PARTIALLY_RETURNED`) hoặc đã có `debtPayments`, When `ADMIN` gọi `PATCH /orders/:id/date` để dời ngày hoặc sửa tên khách/ghi chú, Then thành công `200`; When cố tình sửa `items` hoặc `billDiscountValue` hoặc `paymentMethod`, Then bị chặn với `400 ORDER_LOCKED_BY_RETURN_OR_DEBT`.
- **AC-07 (Bắt buộc lý do):** Given thiếu trường `reason` (hoặc chuỗi rỗng), When gọi `PATCH /orders/:id/date` hoặc `PATCH /orders/:id/admin-edit`, Then bị chặn `400 EDIT_REASON_REQUIRED`.
