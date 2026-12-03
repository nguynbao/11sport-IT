"use client";

import { ResponsiveModal } from "@/shared/ui/ResponsiveModal";
import { HrmAttendanceViewModel } from "../hooks/useHrmAttendance";

/** Popup thêm / sửa ngày lễ, sự kiện và nhắc nhở (nhắc nhở là phần con của lễ / sự kiện). */
export function HolidayFormModal({ vm }: { vm: HrmAttendanceViewModel }) {
  const {
    holidayDate,
    setHolidayDate,
    holidayName,
    setHolidayName,
    holidayNote,
    setHolidayNote,
    holidayType,
    setHolidayType,
    editingHolidayId,
    editingReminderOnly,
    reminderTitle,
    setReminderTitle,
    reminderNote,
    setReminderNote,
    holidayOnSelectedDate,
    showAddHolidayModal,
    setShowAddHolidayModal,
    holidayLoading,
    handleCreateHoliday,
  } = vm;

  return (
    <ResponsiveModal
      open={showAddHolidayModal}
      onClose={() => setShowAddHolidayModal(false)}
      title={
        editingHolidayId
          ? editingReminderOnly
            ? "Sửa Nhắc Nhở"
            : "Sửa Lịch / Nhắc Nhở"
          : "Thêm Lịch / Nhắc Nhở Mới"
      }
      subtitle="Lịch Công Ty, Ngày Lễ & Nhắc Nhở"
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleCreateHoliday} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Ngày áp dụng (YYYY-MM-DD) *
          </label>
          <input
            type="date"
            required
            value={holidayDate}
            onChange={(e) => setHolidayDate(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 outline-none"
          />
        </div>

        {/* Phân loại: nhắc nhở đứng riêng khi sửa thì không đổi loại */}
        {!editingReminderOnly && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Phân loại *
            </label>
            <div
              className={`grid grid-cols-1 gap-2.5 ${
                editingHolidayId ? "sm:grid-cols-2" : "sm:grid-cols-3"
              }`}
            >
              <button
                type="button"
                onClick={() => setHolidayType("OFFICIAL")}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition cursor-pointer ${holidayType === "OFFICIAL"
                  ? "bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-500/30"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <div className="text-xs font-bold flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block shrink-0" />
                  Lễ chính thức
                </div>
                <div className="text-[11px] text-rose-700 mt-1 font-medium">
                  Có tính tăng lương
                </div>
              </button>

              <button
                type="button"
                onClick={() => setHolidayType("EVENT")}
                className={`p-3 rounded-xl border text-left flex flex-col justify-between transition cursor-pointer ${holidayType === "EVENT"
                  ? "bg-[#ECFEFF] border-[#22D3EE] text-[#0E7490] ring-1 ring-[#22D3EE]/40"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                <div className="text-xs font-bold flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#0891B2] inline-block shrink-0" />
                  Lễ sự kiện
                </div>
                <div className="text-[11px] text-[#0E7490] mt-1 font-medium">
                  Không tăng lương
                </div>
              </button>

              {!editingHolidayId && (
                <button
                  type="button"
                  onClick={() => setHolidayType("REMINDER")}
                  className={`p-3 rounded-xl border text-left flex flex-col justify-between transition cursor-pointer ${holidayType === "REMINDER"
                    ? "bg-[#F0FDF4] border-[#4ADE80] text-[#15803D] ring-1 ring-[#4ADE80]/40"
                    : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#16A34A] inline-block shrink-0" />
                    Nhắc nhở
                  </div>
                  <div className="text-[11px] text-[#15803D] mt-1 font-medium">
                    Nhắc nhở nhân sự
                  </div>
                </button>
              )}
            </div>

            {/* Gợi ý khi chọn ngày đã có mục khác (chỉ lúc thêm mới) */}
            {!editingHolidayId && holidayOnSelectedDate && (
              <div
                className={`mt-2.5 px-3 py-2 rounded-xl border text-[11px] font-medium leading-relaxed ${
                  holidayType === "REMINDER" &&
                  holidayOnSelectedDate.type !== "REMINDER" &&
                  !holidayOnSelectedDate.reminder
                    ? "bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]"
                    : holidayType !== "REMINDER" && holidayOnSelectedDate.type === "REMINDER"
                      ? "bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                }`}
              >
                {holidayType === "REMINDER"
                  ? holidayOnSelectedDate.type === "REMINDER"
                    ? `Ngày này đã có nhắc nhở "${holidayOnSelectedDate.name}". Hãy bấm vào ngày trên lịch để sửa.`
                    : holidayOnSelectedDate.reminder
                      ? `Ngày này đã có "${holidayOnSelectedDate.name}" kèm nhắc nhở. Hãy bấm vào ngày trên lịch để sửa nhắc nhở.`
                      : `Ngày này đã có "${holidayOnSelectedDate.name}". Nhắc nhở sẽ được gắn vào ngày này, không thay thế ngày lễ / sự kiện.`
                  : holidayOnSelectedDate.type === "REMINDER"
                    ? `Ngày này đang có nhắc nhở "${holidayOnSelectedDate.name}". Nhắc nhở sẽ được giữ lại làm nhắc nhở của ngày lễ / sự kiện mới.`
                    : `Ngày này đã có "${holidayOnSelectedDate.name}". Hãy bấm vào ngày trên lịch để sửa, hoặc chọn "Nhắc nhở" để gắn thêm nhắc nhở.`}
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            {holidayType === "REMINDER"
              ? "Tiêu đề nhắc nhở *"
              : holidayType === "EVENT"
                ? "Tên sự kiện *"
                : "Tên ngày lễ *"}
          </label>
          <input
            type="text"
            required
            placeholder="Nhập tên..."
            value={holidayName}
            onChange={(e) => setHolidayName(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            {holidayType === "REMINDER" ? "Nội dung nhắc nhở" : "Ghi chú"}
          </label>
          <textarea
            rows={3}
            placeholder={holidayType === "REMINDER" ? "Nhập nội dung nhắc nhở..." : "Nhập ghi chú..."}
            value={holidayNote}
            onChange={(e) => setHolidayNote(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-teal-500 outline-none"
          />
        </div>

        {/* Nhắc nhở CON của ngày lễ / sự kiện (chỉ khi sửa lễ / sự kiện) */}
        {editingHolidayId && !editingReminderOnly && (
          <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4]/60 p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#16A34A] inline-block shrink-0" />
              Nhắc nhở cho ngày này
              <span className="font-medium text-[11px] text-[#15803D]/80">
                (tuỳ chọn — để trống nếu không cần)
              </span>
            </div>
            <input
              type="text"
              placeholder="Nhập tiêu đề nhắc nhở..."
              value={reminderTitle}
              onChange={(e) => setReminderTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-200 bg-white rounded-xl text-sm focus:ring-2 focus:ring-[#4ADE80] outline-none"
            />
            <textarea
              rows={3}
              placeholder="Nhập nội dung nhắc nhở..."
              value={reminderNote}
              onChange={(e) => setReminderNote(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-slate-200 bg-white rounded-xl text-sm focus:ring-2 focus:ring-[#4ADE80] outline-none"
            />
          </div>
        )}

        <div className="flex gap-3 justify-end pt-2">
          <button
            type="button"
            onClick={() => setShowAddHolidayModal(false)}
            className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={holidayLoading}
            className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-xl shadow-md transition disabled:opacity-50"
          >
            {holidayLoading
              ? "Đang lưu..."
              : editingHolidayId
                ? "Lưu Thay Đổi"
                : holidayType === "REMINDER"
                  ? "Lưu Nhắc Nhở"
                  : holidayType === "EVENT"
                    ? "Lưu Sự Kiện"
                    : "Lưu Ngày Lễ"}
          </button>
        </div>
      </form>
    </ResponsiveModal>
  );
}
