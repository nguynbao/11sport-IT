import { useRef, useState } from "react";
import { Info } from "lucide-react";

interface ProductNoteInfoIconProps {
  note?: string;
  tone?: "default" | "light";
  className?: string;
}

/**
 * Icon chữ (i) hiển thị ghi chú nội bộ của sản phẩm khi hover/chạm.
 * Dùng fixed positioning để không bị cắt bởi overflow của dropdown/modal.
 */
export function ProductNoteInfoIcon({
  note,
  tone = "default",
  className = "",
}: ProductNoteInfoIconProps) {
  const trimmed = String(note || "").trim();
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; placement: "top" | "bottom" } | null>(
    null
  );

  if (!trimmed) return null;

  const updatePos = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement: "top" | "bottom" = spaceBelow < 140 && rect.top > 140 ? "top" : "bottom";
    const maxTooltipWidth = 280;
    const left = Math.max(12, Math.min(rect.right + 4, window.innerWidth - maxTooltipWidth - 12));
    const top = placement === "bottom" ? rect.bottom + 6 : rect.top - 6;
    setPos({ top, left, placement });
  };

  const toneClasses =
    tone === "light"
      ? "text-amber-200 hover:text-white hover:bg-white/15"
      : "text-amber-600 hover:text-amber-800 hover:bg-amber-50";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={`Ghi chú sản phẩm: ${trimmed}`}
        onMouseEnter={updatePos}
        onMouseLeave={() => setPos(null)}
        onFocus={updatePos}
        onBlur={() => setPos(null)}
        onClick={(e) => {
          e.stopPropagation();
          if (pos) setPos(null);
          else updatePos();
        }}
        className={`inline-flex items-center justify-center w-5 h-5 rounded-full transition shrink-0 cursor-help ${toneClasses} ${className}`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {pos && (
        <div
          role="tooltip"
          style={{
            top: pos.top,
            left: pos.left,
            transform: pos.placement === "bottom" ? "translate(0, 0)" : "translate(0, -100%)",
          }}
          className="fixed z-[120] max-w-[280px] px-3 py-2 rounded-lg bg-slate-900 text-white text-xs leading-relaxed shadow-xl border border-slate-700 pointer-events-none whitespace-pre-line break-words text-left"
        >
          <div className="text-[10px] font-bold uppercase tracking-wide text-amber-300 mb-0.5">
            Ghi chú nội bộ
          </div>
          <div>{trimmed}</div>
        </div>
      )}
    </>
  );
}
