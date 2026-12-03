export type ConsignmentStatus =
  | "PENDING"
  | "ON_SALE"
  | "RESERVED"
  | "SOLD"
  | "PAID_OUT"
  | "RETURNED";

export interface ConsignmentHistory {
  from: string;
  to: string;
  at: string;
  by: string;
  byName: string;
  note: string;
}

export interface ConsignmentRacket {
  _id: string;
  code: string;
  name: string;
  brand: string;
  price: number;
  ownerName: string;
  ownerPhone: string;
  status: ConsignmentStatus;
  reservedFor?: { name: string; phone: string; deposit: number } | null;
  soldAt?: string | null;
  paidOutAt?: string | null;
  note: string;
  history: ConsignmentHistory[];
  createdByName?: string;
}

export interface ConsignmentMeta {
  totalRackets: number;
  pendingCount: number;
  onSaleCount: number;
  reservedCount: number;
  soldCount: number;
  paidOutCount: number;
  returnedCount: number;
  onSaleValue: number;
}
