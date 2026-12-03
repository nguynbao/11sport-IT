"use client";

import React, { useState } from "react";
import { PackageSearch, Wrench } from "lucide-react";
import { ConsignmentTab } from "@/features/consignment";
import { getStoredUser } from "@/shared/api/client";
import PosServiceSection from "./PosServiceSection";

export default function ServicesWorkspace() {
  const [mode, setMode] = useState<"REPAIR" | "CONSIGNMENT">("REPAIR");
  const btn = (active: boolean) =>
    `px-4 py-2 rounded-lg text-xs sm:text-sm font-extrabold flex items-center gap-2 transition cursor-pointer ${
      active ? "bg-blue-600 text-white shadow-xs" : "bg-slate-100 text-slate-700 hover:bg-blue-50"
    }`;
  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl shadow-xs border border-slate-200 p-2.5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setMode("REPAIR")} className={btn(mode === "REPAIR")}>
          <Wrench className="w-4 h-4" />
          <span>Dịch vụ (Sửa chữa)</span>
        </button>
        <button type="button" onClick={() => setMode("CONSIGNMENT")} className={btn(mode === "CONSIGNMENT")}>
          <PackageSearch className="w-4 h-4" />
          <span>Bán vợt 2hand (Ký gửi)</span>
        </button>
      </div>
      {mode === "REPAIR" ? <PosServiceSection /> : <ConsignmentTab currentUser={getStoredUser()} />}
    </div>
  );
}
