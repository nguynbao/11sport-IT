import type { ConsignmentStatus } from '../../models/ConsignmentRacket';

export const CONSIGNMENT_VIEW_ROLES = ['CEO', 'ADMIN', 'ACCOUNTANT', 'SALES'];
export const CONSIGNMENT_MUTATE_ROLES = ['CEO', 'ADMIN'];
/** Nhân viên bán hàng (SALES) chỉ được xem và đánh dấu "Đã bán". */
export const CONSIGNMENT_SELL_ROLES = ['CEO', 'ADMIN', 'SALES'];
export const CONSIGNMENT_DELETE_ROLES = ['CEO', 'ADMIN'];

export const STATUS_TRANSITIONS: Record<ConsignmentStatus, ConsignmentStatus[]> = {
  PENDING: ['ON_SALE', 'RETURNED'],
  ON_SALE: ['RESERVED', 'SOLD', 'RETURNED'],
  RESERVED: ['ON_SALE', 'SOLD'],
  SOLD: ['PAID_OUT'],
  PAID_OUT: [],
  RETURNED: [],
};

export const LOCKED_STATUSES: ConsignmentStatus[] = ['SOLD', 'PAID_OUT', 'RETURNED'];

export function canTransition(from: ConsignmentStatus, to: ConsignmentStatus): boolean {
  return STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export function formatRacketCode(n: number): string {
  return `VT2H-${String(n).padStart(4, '0')}`;
}
