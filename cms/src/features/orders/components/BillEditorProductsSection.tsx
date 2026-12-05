"use client";

import React from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import type { Product } from "@/shared/types";
import {
  formatNumberDots,
  formatVariantLabel,
  formatVND,
  parseNumberDots,
} from "@/shared/utils/format";
import {
  type BillLineCalc,
  type BillLineDraft,
  computeUnitPriceFromLineTotal,
  makeVariantKey,
  resolveVariantUnitPrice,
} from "../hooks/billEditorPricing";

interface BillEditorProductsSectionProps {
  lines: BillLineDraft[];
  setLines: React.Dispatch<React.SetStateAction<BillLineDraft[]>>;
  lineCalcs: BillLineCalc[];
  loadingCatalog: boolean;
  isFinancialLocked: boolean;
  orderStatus: "PAID" | "DRAFT";
  prodSearch: string;
  setProdSearch: (v: string) => void;
  filteredProducts: Product[];
  prodById: Map<string, Product>;
  heldQtyMap: Map<string, number>;
  editingLineTotal: { uid: string; raw: string } | null;
  setEditingLineTotal: React.Dispatch<
    React.SetStateAction<{ uid: string; raw: string } | null>
  >;
  onAddProduct: (prod: Product) => void;
  onSelectVariant: (lineUid: string, variantValue: string) => void;
}

export function BillEditorProductsSection({
  lines,
  setLines,
  lineCalcs,
  loadingCatalog,
  isFinancialLocked,
  orderStatus,
  prodSearch,
  setProdSearch,
  filteredProducts,
  prodById,
  heldQtyMap,
  editingLineTotal,
  setEditingLineTotal,
  onAddProduct,
  onSelectVariant,
}: BillEditorProductsSectionProps) {
  return (
    <div className="lg:col-span-7 space-y-3">
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
            1. Sản phẩm trong Bill ({lines.length} dòng)
          </h4>
          {loadingCatalog && (
            <span className="text-[11px] text-slate-400">Đang tải kho...</span>
          )}
        </div>

        {!isFinancialLocked && (
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={prodSearch}
                onChange={(e) => setProdSearch(e.target.value)}
                placeholder="Gõ tên sản phẩm, mã gốc hoặc mã biến thể để thêm vào bill..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
              />
            </div>

            {prodSearch.trim() && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-sm">
                {filteredProducts.length === 0 ? (
                  <div className="p-3 text-xs text-slate-400 text-center">
                    Không tìm thấy sản phẩm phù hợp.
                  </div>
                ) : (
                  filteredProducts.map((p) => {
                    const f1 = Number(p.stockFloor1 ?? p.stock ?? 0);
                    return (
                      <button
                        key={p._id}
                        type="button"
                        onClick={() => onAddProduct(p)}
                        className="w-full text-left px-3 py-2 hover:bg-teal-50/60 flex items-center justify-between gap-2 text-xs cursor-pointer transition"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{p.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {p.code} • Tồn T1: <b>{f1}</b> {p.unit}
                            {p.variants && p.variants.length > 0
                              ? ` (${p.variants.length} biến thể)`
                              : ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-brand-ink">
                            {formatVND(p.sellingPrice)}
                          </div>
                          <span className="text-[10px] font-bold text-teal-700">+ Thêm</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {lines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-400">
            Chưa có sản phẩm nào trong hóa đơn. Gõ tìm ở ô phía trên để thêm sản phẩm.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[62vh] lg:max-h-[720px] overflow-y-auto pr-0.5">
            {lines.map((line, idx) => {
              const prod = prodById.get(line.productId);
              const variants = prod?.variants || [];
              const currentVar = variants.find(
                (v) =>
                  makeVariantKey(v.color, v.size) ===
                  makeVariantKey(line.color, line.size)
              );
              const floor1Stock = currentVar
                ? Number(currentVar.stockFloor1 || 0)
                : Number(prod?.stockFloor1 ?? prod?.stock ?? 0);
              const heldQty =
                heldQtyMap.get(
                  `${line.productId}__${makeVariantKey(line.color, line.size)}`
                ) || 0;
              const maxImmediateFloor1 = floor1Stock + heldQty;
              const calc = lineCalcs[idx] || {
                unitPrice: 0,
                discountAmount: 0,
                lineTotal: 0,
              };

              return (
                <div
                  key={line.uid}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 leading-snug">
                        {line.productName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {line.productCode} • Giá bán: <b>{formatVND(line.originalUnitPrice)}</b>
                        {prod && (
                          <span
                            className={`ml-2 ${
                              line.quantity > maxImmediateFloor1 && orderStatus === "PAID"
                                ? "text-amber-700 font-bold"
                                : "text-teal-700"
                            }`}
                          >
                            • Khả dụng T1: {maxImmediateFloor1}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isFinancialLocked && (
                      <button
                        type="button"
                        onClick={() =>
                          setLines((prev) => prev.filter((item) => item.uid !== line.uid))
                        }
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Xóa dòng sản phẩm"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {variants.length > 0 && !isFinancialLocked && (
                    <div>
                      <select
                        value={`${line.color}|||${line.size}`}
                        onChange={(e) => onSelectVariant(line.uid, e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold"
                      >
                        {variants.map((v, vIdx) => (
                          <option
                            key={`${v.variantCode || vIdx}`}
                            value={`${v.color || ""}|||${v.size || ""}`}
                          >
                            {formatVariantLabel(v.color, v.size) || "Mặc định"} — Tồn T1:{" "}
                            {v.stockFloor1} — {formatVND(resolveVariantUnitPrice(prod!, v))}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                    {/* Bộ đếm số lượng */}
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isFinancialLocked || line.quantity <= 1}
                        onClick={() =>
                          setLines((prev) =>
                            prev.map((it) =>
                              it.uid === line.uid
                                ? { ...it, quantity: Math.max(1, it.quantity - 1) }
                                : it
                            )
                          )
                        }
                        className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        disabled={isFinancialLocked}
                        value={line.quantity}
                        onChange={(e) => {
                          const q = Math.max(1, Math.round(Number(e.target.value) || 1));
                          setLines((prev) =>
                            prev.map((it) =>
                              it.uid === line.uid ? { ...it, quantity: q } : it
                            )
                          );
                        }}
                        className="w-12 text-center font-mono text-xs font-extrabold border border-slate-200 rounded-lg py-1"
                      />
                      <button
                        type="button"
                        disabled={isFinancialLocked}
                        onClick={() =>
                          setLines((prev) =>
                            prev.map((it) =>
                              it.uid === line.uid ? { ...it, quantity: it.quantity + 1 } : it
                            )
                          )
                        }
                        className="w-7 h-7 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Quà tặng / Giảm giá dòng */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={isFinancialLocked}
                          checked={line.isGift}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((it) =>
                                it.uid === line.uid
                                  ? { ...it, isGift: e.target.checked }
                                  : it
                              )
                            )
                          }
                        />
                        🎁 Tặng
                      </label>

                      {!line.isGift && (
                        <>
                          <select
                            disabled={isFinancialLocked}
                            value={line.discountType}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((it) =>
                                  it.uid === line.uid
                                    ? {
                                        ...it,
                                        discountType: e.target.value as
                                          | "NONE"
                                          | "PERCENT"
                                          | "AMOUNT",
                                        discountValue: 0,
                                      }
                                    : it
                                )
                              )
                            }
                            className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold"
                          >
                            <option value="NONE">Không giảm</option>
                            <option value="PERCENT">Giảm %</option>
                            <option value="AMOUNT">Giảm VND/SP</option>
                          </select>

                          {line.discountType !== "NONE" && (
                            <input
                              type="text"
                              disabled={isFinancialLocked}
                              value={
                                line.discountType === "PERCENT"
                                  ? String(line.discountValue || "")
                                  : formatNumberDots(line.discountValue)
                              }
                              onChange={(e) => {
                                const val =
                                  line.discountType === "PERCENT"
                                    ? Math.min(
                                        100,
                                        Math.max(0, Number(e.target.value) || 0)
                                      )
                                    : parseNumberDots(e.target.value);
                                setLines((prev) =>
                                  prev.map((it) =>
                                    it.uid === line.uid
                                      ? { ...it, discountValue: val }
                                      : it
                                  )
                                );
                              }}
                              placeholder={line.discountType === "PERCENT" ? "%" : "VND"}
                              className="w-24 px-2 py-1 rounded-lg border border-slate-300 text-right font-mono text-[11px]"
                            />
                          )}
                        </>
                      )}
                    </div>

                    {/* Thành tiền dòng (cho phép sửa trực tiếp ở số màu vàng) */}
                    <div className="ml-auto inline-flex items-center gap-1 font-mono text-xs font-extrabold text-brand-ink">
                      {isFinancialLocked || line.isGift ? (
                        <span>{line.isGift ? "0 VND" : formatVND(calc.lineTotal)}</span>
                      ) : (
                        <>
                          <input
                            type="text"
                            title="Nhấn để sửa thành tiền dòng sản phẩm"
                            value={
                              editingLineTotal?.uid === line.uid
                                ? editingLineTotal.raw
                                : formatNumberDots(calc.lineTotal)
                            }
                            onFocus={() =>
                              setEditingLineTotal({
                                uid: line.uid,
                                raw: formatNumberDots(calc.lineTotal),
                              })
                            }
                            onChange={(e) => {
                              const parsed = parseNumberDots(e.target.value);
                              const formatted = formatNumberDots(parsed);
                              setEditingLineTotal({ uid: line.uid, raw: formatted });
                              const nextUnitPrice = computeUnitPriceFromLineTotal(
                                parsed,
                                line.quantity
                              );
                              setLines((prev) =>
                                prev.map((it) =>
                                  it.uid === line.uid
                                    ? {
                                        ...it,
                                        originalUnitPrice: nextUnitPrice,
                                        discountType: "NONE",
                                        discountValue: 0,
                                      }
                                    : it
                                )
                              );
                            }}
                            onBlur={() => setEditingLineTotal(null)}
                            className="w-28 px-2 py-1 rounded-lg border border-amber-300/80 bg-amber-50/40 hover:bg-amber-50 focus:bg-white focus:border-amber-500 outline-none text-right font-mono text-xs font-extrabold text-brand-ink transition"
                          />
                          <span>VND</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
