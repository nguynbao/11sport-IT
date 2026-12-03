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
  // Web POS = nhân viên bán hàng: chỉ xem và đánh dấu "Đã bán"
  const canSell = role === "CEO" || role === "ADMIN" || role === "SALES";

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

  const markAsSold = async (r: ConsignmentRacket) => {
    setErrorMsg("");
    if (!window.confirm(`${r.code}: xác nhận chuyển sang "${STATUS_INFO.SOLD.label}"?`)) {
      return;
    }
    try {
      await apiRequest(API_ENDPOINTS.CONSIGNMENT.racketStatus(r._id), {
        method: "PATCH",
        body: JSON.stringify({ status: "SOLD" }),
      });
      setSuccessMsg(`${r.code} → ${STATUS_INFO.SOLD.label}`);
      await fetchRackets();
    } catch (err: any) {
      setErrorMsg(err?.message || "Không đổi được trạng thái");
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
    canSell,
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
    markAsSold,
    filterCounts,
  };
}
export type ConsignmentViewModel = ReturnType<typeof useConsignment>;
