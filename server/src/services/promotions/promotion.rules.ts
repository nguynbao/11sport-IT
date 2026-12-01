import type { PromotionStatus } from "../../models/Promotion";
import { ApiError } from "../../shared/errors";

export type EffectivePromotionStatus =
  | 'RUNNING_PERMANENT'
  | 'RUNNING'
  | 'UPCOMING'
  | 'EXPIRED'
  | 'PAUSED';

export function parsePromotionDate(raw: any, isEndOfDayIfDateOnly = false): Date | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (isEndOfDayIfDateOnly && /^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T23:59:59.999`);
    return isNaN(d.getTime()) ? null : d;
  }
  if (!isEndOfDayIfDateOnly && /^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00.000`);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

export function computePromotionEffectiveState(
  promo: any,
  now: Date = new Date()
): {
  isCurrentlyActive: boolean;
  effectiveStatus: EffectivePromotionStatus;
} {
  if (promo.status !== 'ACTIVE') {
    return { isCurrentlyActive: false, effectiveStatus: 'PAUSED' };
  }
  if (promo.isPermanent) {
    return { isCurrentlyActive: true, effectiveStatus: 'RUNNING_PERMANENT' };
  }
  const start = promo.startDate ? new Date(promo.startDate) : null;
  const end = promo.endDate ? new Date(promo.endDate) : null;

  if (start && !isNaN(start.getTime()) && now.getTime() < start.getTime()) {
    return { isCurrentlyActive: false, effectiveStatus: 'UPCOMING' };
  }
  if (end && !isNaN(end.getTime()) && now.getTime() > end.getTime()) {
    return { isCurrentlyActive: false, effectiveStatus: 'EXPIRED' };
  }
  return { isCurrentlyActive: true, effectiveStatus: 'RUNNING' };
}

export function assertAdminRole(ctx: any) {
  if (!['ADMIN', 'CEO'].includes(ctx.user?.role || '')) {
    throw new ApiError(
      403,
      'PROMOTION_FORBIDDEN',
      'Chỉ Giám đốc (CEO) hoặc Quản lý (ADMIN) mới có quyền tạo, chỉnh sửa hoặc xóa Chương trình khuyến mãi'
    );
  }
}

export function normalizePromotionChannels(raw: any, fallback: ('POS' | 'WEB')[] = ['POS']): ('POS' | 'WEB')[] {
  if (!Array.isArray(raw)) return fallback;
  const set = new Set<'POS' | 'WEB'>();
  for (const ch of raw) {
    const up = String(ch || '').trim().toUpperCase();
    if (up === 'POS' || up === 'WEB') set.add(up);
  }
  return set.size > 0 ? Array.from(set) : fallback;
}

export function assertPromotionChannelPermission(
  role: string | undefined,
  channels: ('POS' | 'WEB')[]
) {
  const r = String(role || '').toUpperCase();
  if (r === 'ADMIN' || r === 'CEO') return;
  if (r === 'MARKETING' && channels.length === 1 && channels[0] === 'WEB') return;
  throw new ApiError(
    403,
    'PROMOTION_FORBIDDEN',
    r === 'MARKETING'
      ? 'Marketing chỉ được quản lý chương trình khuyến mãi kênh Website (WEB)'
      : 'Chỉ Giám đốc (CEO), Quản lý (ADMIN) hoặc Marketing (kênh WEB) mới có quyền quản lý khuyến mãi'
  );
}

