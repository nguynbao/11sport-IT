# Đặc tả: Ký gửi Vợt 2hand (dịch vụ kết nối bán hộ)

**Yêu cầu từ CEO:** Mục Dịch vụ có thêm "Ký gửi vợt 2hand" — như kho vợt 2hand nhưng bán hộ khách.

## Quyết định đã chốt (giai đoạn 1)
| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Phí | Dịch vụ kết nối, **không thu phí/hoa hồng**; bán đúng giá chủ muốn |
| 2 | Hiển thị giá & chủ ký gửi | Công khai nội bộ cho nhân viên (CEO/ADMIN/ACCOUNTANT/SALES) |
| 3 | Kênh bán | **Chỉ tại cửa hàng**; web chỉ giới thiệu dịch vụ; không giỏ hàng/checkout |
| 4 | Trạng thái | Chờ duyệt/nhập kho → Đang bán → Đã đặt cọc/giữ → Đã bán (chờ đối soát) → Đã trả tiền chủ; thêm Trả lại chủ |
| 6 | Thông tin lưu | Chỉ: **tên sản phẩm, thương hiệu, giá, tên chủ, SĐT chủ, ghi chú**. Bỏ cân nặng, cỡ cán, tình trạng %, hạn ký gửi/hết hạn |
| 5 | Đối soát | Để giai đoạn sau; hiện chỉ ghi nhận trạng thái đã trả tiền chủ |

## User story
- Là **nhân viên**, tôi tra cứu sản phẩm ký gửi theo mã/tên/thương hiệu/SĐT và xem ngay **giá + còn/hết** để tư vấn khách.
- Là **nhân viên**, tôi nhận ký gửi vợt (hãng, model, tình trạng, giá, chủ) và hệ thống sinh mã `VT2H-xxxx`.
- Là **nhân viên**, tôi đánh dấu giữ/đặt cọc, đã bán, trả tiền chủ, trả lại chủ.

## Tiêu chí nghiệm thu
1. Mỗi cây vợt là 1 bản ghi duy nhất; chuyển trạng thái đúng bảng trong `docs/api-contract.md` mục 2.20, sai → báo lỗi.
2. Danh sách lọc theo trạng thái, tìm theo mã/hãng/model/chủ/SĐT; mặc định xem "Đang bán".
3. Vợt đã bán/trả chủ không sửa được; xoá chỉ khi Chờ duyệt (CEO/ADMIN).
4. Đổi giá được ghi vào lịch sử.
6. Tài khoản không thuộc CEO/ADMIN/ACCOUNTANT/SALES không truy cập được; ACCOUNTANT chỉ xem.

## Ngoài phạm vi giai đoạn 1
Ảnh vợt, đối soát tiền & phiếu trả chủ, in tem/QR, trang giới thiệu dịch vụ trên web công khai, báo cáo.
