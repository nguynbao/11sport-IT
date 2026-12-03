# Nghiệp vụ Ngày lễ (`holidays/`)

Quản lý ngày lễ Việt Nam (Dương lịch + Âm lịch tự động) và ngày lễ riêng của công ty.

## Quy tắc chính
- Lịch Âm lịch được tính nội bộ theo thuật toán Hồ Ngọc Đức (`lunarCalendar.rules.ts`), kết hợp fallback Nager.Date API khi có mạng.
- Ngày lễ công ty trong DB ghi đè lịch chuẩn VN; bản ghi `name === '__DELETED__'` dùng để ẩn một ngày lễ mặc định VN.

## Phân loại & nhắc nhở
- Mỗi ngày có tối đa 1 mục chính: `OFFICIAL` (nghỉ lễ chính thức, tăng lương), `EVENT` (sự kiện / kỷ niệm, không tăng lương) hoặc `REMINDER` (nhắc nhở đứng riêng, ngày làm việc bình thường, không ảnh hưởng công / lương).
- **Nhắc nhở là phần con của lễ / sự kiện**: lưu ở `reminderTitle` / `reminderNote` và trả ra dạng `reminder: { title, note } | null`; không đổi `type` hay công / lương. Thêm `REMINDER` vào ngày đã có lễ / sự kiện (kể cả lễ VN mặc định chưa lưu DB) thì gắn làm nhắc nhở con, không thay thế lễ.
- Thêm lễ / sự kiện lên ngày đang có nhắc nhở đứng riêng: nhắc nhở được giữ làm nhắc nhở con. Xóa lễ đang có nhắc nhở con: nhắc nhở được giữ lại thành nhắc nhở đứng riêng.
- Không cho đổi lễ / sự kiện thành `REMINDER`; dời ngày sang ngày đã có mục khác bị từ chối (`DUPLICATE_HOLIDAY`); dời ngày lễ VN thì ẩn ngày VN gốc.
- Loại lưu trong DB được ưu tiên khi gộp với lịch VN mặc định (bản ghi cũ thiếu `type` hiểu theo `isOfficialDayOff`).

## Cấu trúc
- `lunarCalendar.rules.ts`: thuật toán chuyển đổi Dương → Âm lịch thuần túy.
- `holidays.service.ts`: đồng bộ, truy vấn, tạo / sửa (`updateHolidayById`) / ẩn ngày lễ và quản lý nhắc nhở con.
