# Feature Chấm công & Bảng công (`attendance/`)

Quản lý bảng công tháng toàn công ty, duyệt nghỉ/WFH, cấu hình IP mạng chấm công, lịch công cá nhân và thanh chấm công nhanh.

## Cấu trúc
- `api.ts`: API ngày lễ, lịch sử chấm công, cấu hình IP, bảng công tháng và lịch cá nhân.
- `timesheet.constants.ts`: Hằng số màu/ký hiệu ô công, ca mặc định và helper format giờ công.
- `components/`: `HrmHolidaysTab.tsx` + `HolidayFormModal.tsx` (lịch ngày lễ, popup thêm / sửa), `AttendanceTimesheetModule.tsx` (kèm `TimesheetKpiCard`, `TimesheetMatrixView`, `TimesheetSummaryView`, `Time24Input`, `TimesheetCellDetailModal`, `ManualAttendanceModal`), `HrmAttendanceModule.tsx`, `AttendanceIpConfigModule.tsx`, `MyAttendanceCalendar.tsx`, `HeaderAttendanceBar.tsx`.

## Ngày lễ, sự kiện & nhắc nhở (`HrmHolidaysTab`, `HolidayFormModal`)
- Mỗi ngày: Lễ chính thức (đỏ) / Lễ sự kiện (xanh dương) hoặc Nhắc nhở đứng riêng (xanh lá). Bấm vào ngày để sửa; nút Thêm Ngày Lễ để tạo mới.
- **Nhắc nhở là phần con của lễ / sự kiện**: khi sửa lễ / sự kiện có khối "Nhắc nhở cho ngày này" (để trống = xóa); thêm "Nhắc nhở" vào ngày đã có lễ thì được gắn vào ngày đó, không thay thế lễ (popup có gợi ý).
- Lịch / danh sách hiện dòng `🔔 tiêu đề` cho ngày có nhắc nhở con. `getHolidayType` tin `type` do server trả về.

## Lịch công của tôi — ghi chú cá nhân
- Popup chi tiết ngày có khối **Ghi chú cá nhân** (chỉ chủ tài khoản xem; `PUT /attendance/my-calendar/note`); ô lịch hiện dòng `📝` xem trước.

## Nhân viên đã khóa trong bảng công
- Mặc định bảng công ẩn nhân viên `LOCKED` không còn công phát sinh trong tháng; nút **Hiện NV đã khóa** (`includeLocked`) bật hiển thị tất cả.
- Dòng của nhân viên đã khóa có badge **Đã khóa** (`TimesheetMatrixView`, `TimesheetSummaryView`).
