import { consignmentRacketRepo } from '../../repositories';
import { ApiError } from '../../shared/errors';
import { ServiceContext } from '../../shared/http';
import { created as createdResult, ok, ServiceResult } from '../../shared/result';
import { withPagination } from '../../shared/pagination';
import { filterAndRankBySearch } from '../../shared/search';
import { requireServiceRoles } from '../service-orders';
import type { ConsignmentStatus } from '../../models/ConsignmentRacket';
import {
  canTransition,
  CONSIGNMENT_DELETE_ROLES,
  CONSIGNMENT_MUTATE_ROLES,
  CONSIGNMENT_SELL_ROLES,
  CONSIGNMENT_VIEW_ROLES,
  formatRacketCode,
  LOCKED_STATUSES,
} from './consignment.rules';

const ALL_STATUSES: ConsignmentStatus[] = [
  'PENDING', 'ON_SALE', 'RESERVED', 'SOLD', 'PAID_OUT', 'RETURNED',
];

function notFound(): ApiError {
  return new ApiError(404, 'RACKET_NOT_FOUND', 'Không tìm thấy vợt ký gửi');
}

async function nextCode(): Promise<string> {
  const all = await consignmentRacketRepo.find({});
  let max = 0;
  for (const r of all) {
    const m = /^VT2H-(\d+)$/i.exec(String(r.code || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return formatRacketCode(max + 1);
}

function validatePrice(raw: unknown): number {
  const price = Number(raw);
  if (!Number.isFinite(price) || price <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Giá bán phải lớn hơn 0', { price: 'Không hợp lệ' });
  }
  return Math.round(price);
}

function requireText(body: any, field: string, label: string): string {
  const v = String(body?.[field] ?? '').trim();
  if (!v) throw new ApiError(400, 'VALIDATION_ERROR', `${label} là bắt buộc`, { [field]: 'Bắt buộc' });
  return v;
}

export async function listConsignmentRackets(ctx: ServiceContext, query: any): Promise<ServiceResult> {
  await requireServiceRoles(ctx, CONSIGNMENT_VIEW_ROLES);

  const { status, search, minPrice, maxPrice } = query || {};
  const all = await consignmentRacketRepo.find({}, { createdAt: -1 });

  const count = (s: ConsignmentStatus) => all.filter((r) => r.status === s).length;
  const meta = {
    totalRackets: all.length,
    pendingCount: count('PENDING'),
    onSaleCount: count('ON_SALE'),
    reservedCount: count('RESERVED'),
    soldCount: count('SOLD'),
    paidOutCount: count('PAID_OUT'),
    returnedCount: count('RETURNED'),
    onSaleValue: all.filter((r) => r.status === 'ON_SALE').reduce((s, r) => s + (r.price || 0), 0),
  };

  let data = all as any[];
  if (status) {
    const st = String(status).toUpperCase();
    data = data.filter((r) => r.status === st);
  }
  if (minPrice !== undefined && minPrice !== '') data = data.filter((r) => r.price >= Number(minPrice));
  if (maxPrice !== undefined && maxPrice !== '') data = data.filter((r) => r.price <= Number(maxPrice));
  if (search) {
    data = filterAndRankBySearch(data, String(search), (r: any) => [
      { text: r.code, weight: 1.6 },
      { text: r.name, weight: 1.6 },
      { text: r.brand, weight: 1.3 },
      { text: r.ownerName, weight: 1.0 },
      { text: r.ownerPhone, weight: 1.2 },
    ]);
  }

  const result = withPagination(data, query);
  return { ...result, meta: { ...(result.meta || {}), ...meta } };
}

export async function getConsignmentRacketById(ctx: ServiceContext, id: string): Promise<ServiceResult> {
  await requireServiceRoles(ctx, CONSIGNMENT_VIEW_ROLES);
  const racket = await consignmentRacketRepo.findById(id);
  if (!racket) throw notFound();
  return ok(racket, {});
}

export async function createConsignmentRacket(ctx: ServiceContext, body: any): Promise<ServiceResult> {
  const user = await requireServiceRoles(ctx, CONSIGNMENT_MUTATE_ROLES);
  const name = requireText(body, 'name', 'Tên sản phẩm');
  const brand = requireText(body, 'brand', 'Thương hiệu');
  const ownerName = requireText(body, 'ownerName', 'Tên chủ');
  const ownerPhone = requireText(body, 'ownerPhone', 'SĐT chủ');
  const price = validatePrice(body?.price);

  const status: ConsignmentStatus = body?.status === 'ON_SALE' ? 'ON_SALE' : 'PENDING';

  const racket = await consignmentRacketRepo.create({
    code: await nextCode(),
    name,
    brand,
    price,
    ownerName,
    ownerPhone,
    status,
    reservedFor: null,
    soldAt: null,
    paidOutAt: null,
    note: String(body?.note ?? '').trim(),
    history: [
      { from: '', to: status, at: new Date(), by: user.userId, byName: user.fullName, note: 'Nhận ký gửi' },
    ],
    createdBy: user.userId,
    createdByName: user.fullName,
  } as any);
  return createdResult(racket, {});
}

export async function updateConsignmentRacket(ctx: ServiceContext, id: string, body: any): Promise<ServiceResult> {
  const user = await requireServiceRoles(ctx, CONSIGNMENT_MUTATE_ROLES);
  const racket = await consignmentRacketRepo.findById(id);
  if (!racket) throw notFound();
  if (LOCKED_STATUSES.includes(racket.status)) {
    throw new ApiError(400, 'RACKET_LOCKED', 'Vợt đã bán/trả chủ, không thể chỉnh sửa');
  }

  const update: Record<string, any> = {};
  if (body?.name !== undefined) update.name = requireText(body, 'name', 'Tên sản phẩm');
  if (body?.brand !== undefined) update.brand = requireText(body, 'brand', 'Thương hiệu');
  if (body?.ownerName !== undefined) update.ownerName = requireText(body, 'ownerName', 'Tên chủ');
  if (body?.ownerPhone !== undefined) update.ownerPhone = requireText(body, 'ownerPhone', 'SĐT chủ');
  if (body?.note !== undefined) update.note = String(body.note).trim();

  const history = [...(racket.history || [])];
  if (body?.price !== undefined) {
    const price = validatePrice(body.price);
    if (price !== racket.price) {
      update.price = price;
      history.push({
        from: racket.status,
        to: racket.status,
        at: new Date(),
        by: user.userId,
        byName: user.fullName,
        note: `Đổi giá ${racket.price} → ${price}`,
      });
      update.history = history;
    }
  }

  const updated = await consignmentRacketRepo.updateById(id, update as any);
  return ok(updated, {});
}

export async function updateConsignmentRacketStatus(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  const user = await requireServiceRoles(ctx, CONSIGNMENT_SELL_ROLES);
  const racket = await consignmentRacketRepo.findById(id);
  if (!racket) throw notFound();

  const to = String(body?.status ?? '').toUpperCase() as ConsignmentStatus;
  if (!ALL_STATUSES.includes(to)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Trạng thái không hợp lệ', { status: 'Không hợp lệ' });
  }
  if (!CONSIGNMENT_MUTATE_ROLES.includes(user.role) && to !== 'SOLD') {
    throw new ApiError(403, 'FORBIDDEN', 'Nhân viên bán hàng chỉ được đánh dấu "Đã bán"');
  }
  if (!canTransition(racket.status, to)) {
    throw new ApiError(
      400,
      'INVALID_STATUS_TRANSITION',
      `Không thể chuyển từ ${racket.status} sang ${to}`
    );
  }

  const update: Record<string, any> = { status: to };
  if (to === 'RESERVED') {
    const name = String(body?.reservedFor?.name ?? '').trim();
    const phone = String(body?.reservedFor?.phone ?? '').trim();
    if (!name || !phone) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Cần tên và SĐT người đặt cọc/giữ', {
        reservedFor: 'Bắt buộc name + phone',
      });
    }
    update.reservedFor = { name, phone, deposit: Math.max(0, Number(body?.reservedFor?.deposit) || 0) };
  }
  if (to === 'ON_SALE') {
    update.reservedFor = null;
  }
  if (to === 'SOLD') update.soldAt = new Date();
  if (to === 'PAID_OUT') update.paidOutAt = new Date();

  update.history = [
    ...(racket.history || []),
    {
      from: racket.status,
      to,
      at: new Date(),
      by: user.userId,
      byName: user.fullName,
      note: String(body?.note ?? '').trim(),
    },
  ];

  const updated = await consignmentRacketRepo.updateById(id, update as any);
  return ok(updated, {});
}

export async function deleteConsignmentRacket(ctx: ServiceContext, id: string): Promise<ServiceResult> {
  await requireServiceRoles(ctx, CONSIGNMENT_DELETE_ROLES);
  const racket = await consignmentRacketRepo.findById(id);
  if (!racket) throw notFound();
  if (racket.status !== 'PENDING') {
    throw new ApiError(400, 'RACKET_LOCKED', 'Chỉ xoá được vợt đang ở trạng thái Chờ duyệt');
  }
  await consignmentRacketRepo.deleteById(id);
  return ok({ deleted: true, _id: id, code: racket.code }, {});
}
