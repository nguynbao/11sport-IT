"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Edit3, Plus, Search, Trash2, X } from "lucide-react";
import { formatVND } from "@/shared/utils/format";
import { PaginationBar } from "@/shared/ui/PaginationBar";
import { PAGE_SIZE_OPTIONS } from "@/config/listing";
import type { ConsignmentRacket, ConsignmentStatus, StaffUser } from "@/shared/types";
import { NEXT_ACTIONS, STATUS_INFO, useConsignment } from "../hooks/useConsignment";

const FILTERS: (ConsignmentStatus | "ALL")[] = [
  "ON_SALE", "RESERVED", "PENDING", "SOLD", "PAID_OUT", "RETURNED", "ALL",
];

export default function ConsignmentTab({ currentUser }: { currentUser?: StaffUser | null }) {
  const vm = useConsignment(currentUser);
  const { form, setForm } = vm;
  const input =
    "w-full px-3 py-2 rounded-lg border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";

  const renderActions = (r: ConsignmentRacket) => (
    <div className="flex flex-wrap gap-1.5 md:justify-end">
      {vm.canSell &&
        NEXT_ACTIONS[r.status].map((a) => (
            <button
              key={a.to}
              type="button"
              onClick={() => vm.changeStatus(r, a.to)}
              className="px-3 py-2 md:px-2 md:py-1 rounded-md border border-slate-300 text-[11px] font-bold hover:bg-slate-100"
            >
              {a.label}
            </button>
          ))}
      {vm.canMutate && ["PENDING", "ON_SALE", "RESERVED"].includes(r.status) && (
        <button type="button" onClick={() => vm.openEdit(r)} className="p-2.5 md:p-1.5 rounded-md hover:bg-slate-100" title="Sửa / đổi giá">
          <Edit3 className="w-3.5 h-3.5" />
        </button>
      )}
      {vm.canDelete && r.status === "PENDING" && (
        <button type="button" onClick={() => vm.removeRacket(r)} className="p-2.5 md:p-1.5 rounded-md hover:bg-red-50 text-red-600" title="Xoá">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Ký gửi vợt 2hand</h2>
            <p className="text-xs text-slate-500">
              Hỗ trợ kết nối bán hộ khách — không thu phí, bán đúng giá chủ muốn. Chỉ bán tại cửa hàng.
            </p>
          </div>
          {vm.canMutate && (
            <button
              type="button"
              onClick={vm.openCreate}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Nhận ký gửi vợt
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700 font-bold">Đang bán</div>
            <div className="text-lg font-extrabold text-emerald-800">{vm.meta.onSaleCount}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
            <div className="text-amber-800 font-bold">Đang giữ/cọc</div>
            <div className="text-lg font-extrabold text-amber-900">{vm.meta.reservedCount}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-600 font-bold">Giá trị đang bán</div>
            <div className="text-sm sm:text-lg font-extrabold text-slate-900">{formatVND(vm.meta.onSaleValue)}</div>
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto md:flex-wrap -mx-1 px-1 pb-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => vm.setStatusFilter(f)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
                vm.statusFilter === f
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              {f === "ALL" ? "Tất cả" : STATUS_INFO[f].label} ({vm.filterCounts[f]})
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={vm.search}
            onChange={(e) => vm.setSearch(e.target.value)}
            placeholder="Tìm theo mã, tên, thương hiệu, tên chủ, SĐT..."
            className={`${input} pl-9`}
          />
        </div>
      </div>

      {vm.errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4" />{vm.errorMsg}</span>
          <button type="button" onClick={() => vm.setErrorMsg("")}><X className="w-4 h-4" /></button>
        </div>
      )}
      {vm.successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{vm.successMsg}</span>
          <button type="button" onClick={() => vm.setSuccessMsg("")}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Mobile: dạng thẻ */}
      <div className="md:hidden space-y-2.5">
        {vm.loading && <div className="p-6 text-center text-xs text-slate-400">Đang tải...</div>}
        {!vm.loading && vm.rackets.length === 0 && (
          <div className="p-6 text-center text-xs text-slate-400 bg-white rounded-xl border border-slate-200">
            Không có sản phẩm nào
          </div>
        )}
        {vm.rackets.map((r) => (
          <div key={r._id} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-bold text-slate-500">{r.code}</div>
                <div className="font-extrabold text-slate-900 text-sm leading-snug">{r.name}</div>
                <div className="text-[11px] text-slate-500">{r.brand}</div>
              </div>
              <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_INFO[r.status].cls}`}>
                {STATUS_INFO[r.status].label}
              </span>
            </div>
            <div className="text-xl font-extrabold text-slate-900">{formatVND(r.price)}</div>
            <div className="text-xs text-slate-600">
              Chủ: <b>{r.ownerName}</b> •{" "}
              <a href={`tel:${r.ownerPhone}`} className="underline">{r.ownerPhone}</a>
            </div>
            {r.note && <div className="text-xs text-slate-600">Ghi chú: {r.note}</div>}
            {r.status === "RESERVED" && r.reservedFor && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Giữ cho: {r.reservedFor.name} ({r.reservedFor.phone})
                {r.reservedFor.deposit > 0 && <> • Cọc {formatVND(r.reservedFor.deposit)}</>}
              </div>
            )}
            {renderActions(r)}
          </div>
        ))}
      </div>

      {/* Desktop: bảng */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600 text-left">
            <tr>
              <th className="px-3 py-2.5">Mã</th>
              <th className="px-3 py-2.5">Tên sản phẩm</th>
              <th className="px-3 py-2.5">Thương hiệu</th>
              <th className="px-3 py-2.5 text-right">Giá bán</th>
              <th className="px-3 py-2.5">Chủ</th>
              <th className="px-3 py-2.5">Ghi chú</th>
              <th className="px-3 py-2.5">Trạng thái</th>
              <th className="px-3 py-2.5 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {vm.loading && (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-400">Đang tải...</td></tr>
            )}
            {!vm.loading && vm.rackets.length === 0 && (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-400">Không có sản phẩm nào</td></tr>
            )}
            {vm.rackets.map((r) => (
              <tr key={r._id} className="align-top hover:bg-slate-50/60">
                <td className="px-3 py-2.5 font-mono font-bold">{r.code}</td>
                <td className="px-3 py-2.5 font-bold text-slate-900">{r.name}</td>
                <td className="px-3 py-2.5">{r.brand}</td>
                <td className="px-3 py-2.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                  {formatVND(r.price)}
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-semibold">{r.ownerName}</div>
                  <div className="text-slate-500">{r.ownerPhone}</div>
                </td>
                <td className="px-3 py-2.5 text-slate-600 max-w-[200px]">{r.note}</td>
                <td className="px-3 py-2.5">
                  <span className={`px-2 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${STATUS_INFO[r.status].cls}`}>
                    {STATUS_INFO[r.status].label}
                  </span>
                  {r.status === "RESERVED" && r.reservedFor && (
                    <div className="mt-1 text-slate-600">
                      Giữ cho: {r.reservedFor.name} ({r.reservedFor.phone})
                      {r.reservedFor.deposit > 0 && <> • Cọc {formatVND(r.reservedFor.deposit)}</>}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5">{renderActions(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {vm.totalItems > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <PaginationBar
            totalItems={vm.totalItems}
            page={vm.page}
            totalPages={vm.totalPages}
            pageSize={vm.pageSize}
            onPageChange={vm.setPage}
            onPageSizeChange={vm.setPageSize}
            itemLabel="vợt"
            pageSizeOptions={PAGE_SIZE_OPTIONS}
          />
        </div>
      )}

      {vm.reserveTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-3">
          <form
            onSubmit={vm.submitReserve}
            className="bg-white rounded-t-2xl sm:rounded-2xl w-full max-w-md p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900">
                Giữ / đặt cọc {vm.reserveTarget.code}
              </h3>
              <button type="button" onClick={() => vm.setReserveTarget(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-bold">Tên người đặt cọc / giữ *</span>
                <input
                  required
                  className={input}
                  value={vm.reserveForm.name}
                  onChange={(e) => vm.setReserveForm({ ...vm.reserveForm, name: e.target.value })}
                  placeholder="Nhập tên khách"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold">SĐT người giữ *</span>
                <input
                  required
                  inputMode="tel"
                  className={input}
                  value={vm.reserveForm.phone}
                  onChange={(e) => vm.setReserveForm({ ...vm.reserveForm, phone: e.target.value })}
                  placeholder="Nhập số điện thoại"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold">Số tiền đặt cọc (VND)</span>
                <input
                  inputMode="numeric"
                  className={input}
                  value={vm.reserveForm.deposit}
                  onChange={(e) =>
                    vm.setReserveForm({
                      ...vm.reserveForm,
                      deposit: e.target.value.replace(/\D/g, ""),
                    })
                  }
                  placeholder="0 nếu chưa cọc"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => vm.setReserveTarget(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 text-xs font-bold"
              >
                Huỷ
              </button>
              <button
                type="submit"
                disabled={vm.saving}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {vm.saving ? "Đang lưu..." : "Xác nhận giữ"}
              </button>
            </div>
          </form>
        </div>
      )}

      {vm.showForm && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center sm:p-3">
          <form
            onSubmit={vm.submitForm}
            className="bg-white rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900">
                {vm.editing ? `Sửa ${vm.editing.code}` : "Nhận ký gửi vợt 2hand"}
              </h3>
              <button type="button" onClick={() => vm.setShowForm(false)}><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 sm:col-span-2"><span className="font-bold">Tên sản phẩm *</span>
                <input required className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ghi tên sản phẩm" />
              </label>
              <label className="space-y-1"><span className="font-bold">Thương hiệu *</span>
                <input required className={input} value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Ghi tên thương hiệu" />
              </label>
              <label className="space-y-1"><span className="font-bold">Giá bán (VND) *</span>
                <input required inputMode="numeric" className={input} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value.replace(/\D/g, "") })} />
              </label>
              <label className="space-y-1"><span className="font-bold">Tên chủ *</span>
                <input required className={input} value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
              </label>
              <label className="space-y-1"><span className="font-bold">SĐT chủ *</span>
                <input required inputMode="tel" className={input} value={form.ownerPhone} onChange={(e) => setForm({ ...form, ownerPhone: e.target.value })} />
              </label>
              <label className="space-y-1 sm:col-span-2"><span className="font-bold">Ghi chú</span>
                <input className={input} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </label>
              {!vm.editing && (
                <label className="sm:col-span-2 flex items-center gap-2 font-bold">
                  <input type="checkbox" checked={form.openNow} onChange={(e) => setForm({ ...form, openNow: e.target.checked })} />
                  Mở bán ngay (bỏ chọn nếu cần chờ duyệt/nhập kho)
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => vm.setShowForm(false)} className="px-4 py-2 rounded-lg bg-slate-100 text-xs font-bold">Huỷ</button>
              <button type="submit" disabled={vm.saving} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-extrabold disabled:opacity-50">
                {vm.saving ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
