import { useCallback, useEffect, useMemo, useState } from "react";
import { DEBOUNCE_MS, DEFAULT_PAGE_SIZE } from "@/config/listing";
import { apiRequest } from "@/shared/api/client";
import { API_ENDPOINTS } from "@/shared/api/endpoints";
import type {
  ConsignmentMeta,
  ConsignmentRacket,
  ConsignmentStatus,
  StaffUser,
} from "@/shared/types";

export const STATUS_INFO: Record<ConsignmentStatus, { label: string; cls: string }> = {
  PENDING: { label: "Chờ duyệt/nhập kho", cls: "bg-slate-100 text-slate-700 border-slate-300" },
  ON_SALE: { label: "Đang bán", cls: "bg-emerald-50 text-emerald-700 border-emerald-300" },
  RESERVED: { label: "Đã đặt cọc/giữ", cls: "bg-amber-50 text-amber-800 border-amber-300" },
  SOLD: { label: "Đã bán (chờ đối soát)", cls: "bg-blue-50 text-blue-700 border-blue-300" },
  PAID_OUT: { label: "Đã trả tiền chủ", cls: "bg-slate-100 text-slate-500 border-slate-300" },
  RETURNED: { label: "Đã trả lại chủ", cls: "bg-slate-100 text-slate-500 border-slate-300" },
};

/** Các bước chuyển trạng thái hợp lệ (đồng bộ với server consignment.rules.ts). */
export const NEXT_ACTIONS: Record<ConsignmentStatus, { to: ConsignmentStatus; label: string }[]> = {
  PENDING: [
    { to: "ON_SALE", label: "Duyệt & mở bán" },
    { to: "RETURNED", label: "Trả lại chủ" },
  ],
  ON_SALE: [
    { to: "RESERVED", label: "Giữ / đặt cọc" },
    { to: "SOLD", label: "Đã bán" },
    { to: "RETURNED", label: "Trả lại chủ" },
  ],
  RESERVED: [
    { to: "SOLD", label: "Đã bán" },
    { to: "ON_SALE", label: "Huỷ giữ" },
  ],
  SOLD: [{ to: "PAID_OUT", label: "Đã trả tiền chủ" }],
  PAID_OUT: [],
  RETURNED: [],
};

export const EMPTY_FORM = {
  name: "",
  brand: "",
  price: "",
  ownerName: "",
  ownerPhone: "",
  note: "",
  openNow: true,
};
export type ConsignmentForm = typeof EMPTY_FORM;

export const EMPTY_RESERVE_FORM = { name: "", phone: "", deposit: "" };
export type ReserveForm = typeof EMPTY_RESERVE_FORM;

const EMPTY_META: ConsignmentMeta = {
  totalRackets: 0,
  pendingCount: 0,
  onSaleCount: 0,
  reservedCount: 0,
  soldCount: 0,
  paidOutCount: 0,
  returnedCount: 0,
  onSaleValue: 0,
};

export function useConsignment(currentUser?: StaffUser | null) {
  const role = currentUser?.role;
  const canMutate = role === "CEO" || role === "ADMIN";
  const canSell = canMutate;
  const canDelete = role === "CEO" || role === "ADMIN";

  const [rackets, setRackets] = useState<ConsignmentRacket[]>([]);
  const [meta, setMeta] = useState<ConsignmentMeta>(EMPTY_META);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilterState] = useState<ConsignmentStatus | "ALL">("ON_SALE");
  const [search, setSearchState] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState<number>(DEFAULT_PAGE_SIZE);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [editing, setEditing] = useState<ConsignmentRacket | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<ConsignmentForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [reserveTarget, setReserveTarget] = useState<ConsignmentRacket | null>(null);
  const [reserveForm, setReserveForm] = useState<ReserveForm>(EMPTY_RESERVE_FORM);

  const setStatusFilter = useCallback((next: ConsignmentStatus | "ALL") => {
    setStatusFilterState(next);
    setPage(1);
  }, []);

  const setSearch = useCallback((next: string) => {
    setSearchState(next);
    setPage(1);
  }, []);

  const setPageSize = useCallback((next: number) => {
    setPageSizeState(next);
    setPage(1);
  }, []);

  const fetchRackets = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      const res = await apiRequest<ConsignmentRacket[]>(
        `${API_ENDPOINTS.CONSIGNMENT.RACKETS}?${params.toString()}`
      );
      const list = res.data || [];
      setRackets(list);
      if (res.meta) {
        setMeta({ ...EMPTY_META, ...res.meta });
        const pg = (res.meta as any).pagination;
        setTotalItems(pg?.total ?? (res.meta as any).total ?? list.length);
        setTotalPages(pg?.totalPages ?? 1);
      } else {
        setTotalItems(list.length);
        setTotalPages(1);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || "Không tải được danh sách vợt ký gửi");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, page, pageSize]);

  useEffect(() => {
    const t = setTimeout(fetchRackets, DEBOUNCE_MS.API);
    return () => clearTimeout(t);
  }, [fetchRackets]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEdit = (r: ConsignmentRacket) => {
    setEditing(r);
    setForm({
      name: r.name,
      brand: r.brand,
      price: String(r.price),
      ownerName: r.ownerName,
      ownerPhone: r.ownerPhone,
      note: r.note || "",
      openNow: true,
    });
    setShowForm(true);
  };

  const submitForm = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg("");
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        brand: form.brand,
        price: Number(String(form.price).replace(/\D/g, "")),
        ownerName: form.ownerName,
        ownerPhone: form.ownerPhone,
        note: form.note,
      };
      if (editing) {
        await apiRequest(API_ENDPOINTS.CONSIGNMENT.racketById(editing._id), {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setSuccessMsg(`Đã cập nhật ${editing.code}`);
      } else {
        payload.status = form.openNow ? "ON_SALE" : "PENDING";
        await apiRequest(API_ENDPOINTS.CONSIGNMENT.RACKETS, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setSuccessMsg("Đã nhận ký gửi vợt mới");
      }
      setShowForm(false);
      await fetchRackets();
    } catch (err: any) {
      setErrorMsg(err?.message || "Không lưu được vợt ký gửi");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (r: ConsignmentRacket, to: ConsignmentStatus) => {
    setErrorMsg("");
    if (to === "RESERVED") {
      setReserveTarget(r);
      setReserveForm(EMPTY_RESERVE_FORM);
      return;
    }
    if (!window.confirm(`${r.code}: chuyển sang "${STATUS_INFO[to].label}"?`)) {
      return;
    }
    try {
      await apiRequest(API_ENDPOINTS.CONSIGNMENT.racketStatus(r._id), {
        method: "PATCH",
        body: JSON.stringify({ status: to }),
      });
      setSuccessMsg(`${r.code} → ${STATUS_INFO[to].label}`);
      await fetchRackets();
    } catch (err: any) {
      setErrorMsg(err?.message || "Không đổi được trạng thái");
    }
  };

  const submitReserve = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!reserveTarget) return;
    setErrorMsg("");
    setSaving(true);
    try {
      await apiRequest(API_ENDPOINTS.CONSIGNMENT.racketStatus(reserveTarget._id), {
        method: "PATCH",
        body: JSON.stringify({
          status: "RESERVED",
          reservedFor: {
            name: reserveForm.name.trim(),
            phone: reserveForm.phone.trim(),
            deposit: Number(String(reserveForm.deposit).replace(/\D/g, "")) || 0,
          },
        }),
      });
      setSuccessMsg(`${reserveTarget.code} → ${STATUS_INFO.RESERVED.label}`);
      setReserveTarget(null);
      setReserveForm(EMPTY_RESERVE_FORM);
      await fetchRackets();
    } catch (err: any) {
      setErrorMsg(err?.message || "Không thể đặt cọc/giữ vợt");
    } finally {
      setSaving(false);
    }
  };

  const removeRacket = async (r: ConsignmentRacket) => {
    if (!window.confirm(`Xoá ${r.code}?`)) return;
    try {
      await apiRequest(API_ENDPOINTS.CONSIGNMENT.racketById(r._id), { method: "DELETE" });
      setSuccessMsg(`Đã xoá ${r.code}`);
      await fetchRackets();
    } catch (err: any) {
      setErrorMsg(err?.message || "Không xoá được");
    }
  };

  const filterCounts = useMemo(
    () => ({
      ALL: meta.totalRackets,
      PENDING: meta.pendingCount,
      ON_SALE: meta.onSaleCount,
      RESERVED: meta.reservedCount,
      SOLD: meta.soldCount,
      PAID_OUT: meta.paidOutCount,
      RETURNED: meta.returnedCount,
    }),
    [meta]
  );

  return {
    canMutate,
    canSell,
    canDelete,
    rackets,
    meta,
    loading,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    errorMsg,
    setErrorMsg,
    successMsg,
    setSuccessMsg,
    showForm,
    setShowForm,
    editing,
    form,
    setForm,
    saving,
    openCreate,
    openEdit,
    submitForm,
    changeStatus,
    reserveTarget,
    setReserveTarget,
    reserveForm,
    setReserveForm,
    submitReserve,
    removeRacket,
    filterCounts,
  };
}
export type ConsignmentViewModel = ReturnType<typeof useConsignment>;
