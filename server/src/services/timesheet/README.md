# Nghiệp vụ Bảng công tháng (`timesheet/`)

Tổng hợp bảng công tháng cho toàn công ty, lịch công cá nhân và thao tác điều chỉnh / chấm công bù của HR.

## Quy tắc chính
- Văn phòng làm 8h/ngày (08:30–17:30, nghỉ trưa 12:00–13:00), cho phép trễ **5 phút**; Sales làm theo ca (`SHIFT_1` 08:30–17:30, `SHIFT_2` 12:00–21:00, `BOTH` 08:30–21:00), cho phép trễ **0 phút** (không du di).
- Ngày lễ chính thức (`isOfficialDayOff`): khối Văn phòng được nghỉ và vẫn tính 1 công (nếu rơi vào T2–T7), đi làm được nhân hệ số x4; khối Sales ngày lễ là ngày làm bình thường, đi làm nhân hệ số x4.
- HR có thể điều chỉnh giờ công, xét duyệt tăng ca, chấm OFF hoặc chấm công bù qua `manualAttendance.service.ts`.

- Ngày lễ trong `days[].holiday` trả kèm `type`, `note` và `reminder` (nhắc nhở con của HR); nhắc nhở không làm đổi công / lương của ngày.
- Lịch công cá nhân (`getMyAttendanceCalendar`) gắn thêm `personalNote` (ghi chú công việc riêng của chính nhân viên, chỉ chủ sở hữu xem được) vào từng ô ngày; lưu / xóa qua `upsertMyCalendarNote` (tối đa 1000 ký tự, rỗng = xóa).

## Cấu trúc
- `timesheet.rules.ts`: hàm thuần tính giờ làm, đi trễ, về sớm, ca chuẩn và hệ số tăng ca.
- `timesheet.queries.ts`: `buildTimesheet`, báo cáo bảng công, lịch cá nhân và ghi chú cá nhân (`upsertMyCalendarNote`).
- `manualAttendance.service.ts`: điều chỉnh bản ghi và chấm công bù.

## Nhân viên bị khóa (`status = LOCKED`)
- `buildTimesheet` mặc định **ẩn** nhân viên `LOCKED` không còn dữ liệu phát sinh trong tháng (chấm công, đơn từ, ca làm); truyền `includeLocked=true` để hiện tất cả.
- Mốc khóa lấy từ `Staff.lockedAt` (fallback `updatedAt` cho tài khoản khóa trước khi có trường này). Các ngày sau mốc khóa là `DAY_OFF`, không tính `ABSENT`, `notCheckedInToday` hay công lễ.
- `rows[]` trả thêm `staffStatus`, `lockedAt`.
