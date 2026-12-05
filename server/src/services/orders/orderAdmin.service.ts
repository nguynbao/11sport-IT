import {
  customerRepo,
  orderRepo,
  productRepo,
  returnExchangeRepo,
  staffRepo,
  stockMovementRepo,
} from '../../repositories';
import type { IOrderEditLog, IOrderItem } from '../../models/Order';
import { ApiError } from '../../shared/errors';
import { ServiceContext } from '../../shared/http';
import { ok, ServiceResult } from '../../shared/result';
import { buildVariantKey } from '../../shared/productCode';
import { normalizePhoneDigits } from '../../shared/search';
import { deepCloneSnapshot, withOrderLock } from '../../shared/orderLock';
import {
  applyFloorDelta,
  deductStockForSale,
  executeUnpackSetToRetail,
  formatProductWithVariant,
  getFloorStocks,
  resolveExistingVariantSpec,
} from '../inventory';
import { applyPaidOrderSideEffects, prepareOrderData } from './order.service';
import {
  canManageOrderBill,
  getOrderEffectiveShiftAndDate,
  parseDueDateInput,
  requireEditReason,
  resolveCustomOrderDateTime,
  toLocalTimeStr,
} from './orderShift.rules';

function formatVndPlain(amount: number): string {
  return `${Math.round(Number(amount) || 0).toLocaleString('vi-VN')} VND`;
}

function summarizeItemsShort(items: IOrderItem[] = []): string {
  if (!items.length) return '(Trống)';
  return items
    .map((it) => {
      const codeOrName = it.productCode || it.productName;
      const isGift = Boolean(it.isGift) || it.discountType === 'GIFT';
      if (isGift) {
        const orig = Math.max(0, Math.round(Number(it.originalUnitPrice ?? 0)));
        return `${codeOrName} ×${it.quantity} [Tặng${orig > 0 ? ` - gốc ${formatVndPlain(orig)}` : ''}]`;
      }
      const unitPrice = Math.max(0, Math.round(Number(it.unitPrice ?? 0)));
      const origPrice = Math.max(0, Math.round(Number(it.originalUnitPrice ?? unitPrice)));
      const dType = String(it.discountType || 'NONE').toUpperCase();
      const dVal = Number(it.discountValue || 0);
      let discDetail = '';
      if (dType === 'PERCENT' && dVal > 0) {
        discDetail = ` (gốc ${formatVndPlain(origPrice)}, giảm ${dVal}%)`;
      } else if (dType === 'AMOUNT' && dVal > 0) {
        discDetail = ` (gốc ${formatVndPlain(origPrice)}, giảm ${formatVndPlain(dVal)}/SP)`;
      } else if (origPrice !== unitPrice) {
        discDetail = ` (gốc ${formatVndPlain(origPrice)})`;
      }
      return `${codeOrName} ×${it.quantity} @${formatVndPlain(unitPrice)}${discDetail}`;
    })
    .join(', ');
}

function formatBillDiscountSummary(
  discountType?: string,
  discountValue?: number,
  discountAmount?: number
): string {
  const dType = String(discountType || 'NONE').toUpperCase();
  const dVal = Math.max(0, Number(discountValue || 0));
  const dAmt = Math.max(0, Math.round(Number(discountAmount || 0)));
  if (dType === 'PERCENT' && dVal > 0) {
    return `${dVal}% (-${formatVndPlain(dAmt)})`;
  }
  if (dType === 'AMOUNT' && dAmt > 0) {
    return `-${formatVndPlain(dAmt)}`;
  }
  return 'Không giảm (0 VND)';
}

const SPLIT_LABELS: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANKING: 'Chuyển khoản',
  CARD: 'Quẹt thẻ',
  DEBT: 'Công nợ',
};

function formatSplitSummary(splits: any[] = []): string {
  const valid = (Array.isArray(splits) ? splits : []).filter((s) => Number(s?.amount || 0) > 0);
  if (!valid.length) return '(Không tách)';
  return valid
    .map(
      (s) =>
        `${SPLIT_LABELS[String(s?.method || '').toUpperCase()] || s?.method}: ${formatVndPlain(
          Number(s?.amount) || 0
        )}`
    )
    .join(' + ');
}

async function syncCustomerLastOrderAt(
  customerId?: string,
  customerPhone?: string
): Promise<void> {
  const cleanId = String(customerId || '').trim();
  const cleanPhone = String(customerPhone || '').replace(/\s+/g, '').trim();
  const normPhone = normalizePhoneDigits(cleanPhone);

  const cust =
    (cleanId && (await customerRepo.findById(cleanId))) ||
    (cleanPhone ? await customerRepo.findOne({ phone: cleanPhone }) : null);
  if (!cust) return;

  const custIdStr = String(cust._id);
  const custNormPhone = normalizePhoneDigits(cust.phone || cleanPhone);

  const allPaidOrders = await orderRepo.find({ status: { $ne: 'DRAFT' } });
  let latestMs = -Infinity;
  let latestDate: Date | null = null;

  for (const o of allPaidOrders) {
    const matchById = Boolean(o.customerId && String(o.customerId) === custIdStr);
    const matchByPhone = Boolean(
      (cleanPhone && o.customerPhone === cleanPhone) ||
        (cust.phone && o.customerPhone === cust.phone) ||
        (custNormPhone && normalizePhoneDigits(o.customerPhone || '') === custNormPhone)
    );
    if (!matchById && !matchByPhone) continue;

    const dt = o.createdAt ? new Date(o.createdAt) : null;
    if (dt && !isNaN(dt.getTime()) && dt.getTime() > latestMs) {
      latestMs = dt.getTime();
      latestDate = dt;
    }
  }

  await customerRepo.updateById(cust._id, {
    lastOrderAt: latestDate as any,
  });
}

function buildItemsSignature(items: any[] = [], fallbackExisting: IOrderItem[] = []): string {
  return items
    .map((it, idx) => {
      const pid = String(it.productId || '').trim();
      const vKey = buildVariantKey(String(it.color || '').trim(), String(it.size || '').trim());
      const qty = Math.round(Number(it.quantity) || 0);
      const isGift = Boolean(it.isGift) || String(it.discountType || '').toUpperCase() === 'GIFT';
      const discType = isGift ? 'GIFT' : String(it.discountType || 'NONE').toUpperCase();
      const discVal = isGift ? 100 : Number(it.discountValue || 0);
      const fbPrice = fallbackExisting[idx]?.originalUnitPrice ?? fallbackExisting[idx]?.unitPrice ?? 0;
      const origPrice = isGift
        ? 0
        : Math.round(Number(it.originalUnitPrice ?? it.unitPrice ?? fbPrice) || 0);
      return `${pid}:${vKey}:${qty}:${origPrice}:${discType}:${discVal}`;
    })
    .sort()
    .join('|');
}

function normalizeSplitSignature(splits: any[] = []): string {
  return (Array.isArray(splits) ? splits : [])
    .filter((s) => Number(s?.amount || 0) > 0)
    .map((s) => `${String(s?.method || '').toUpperCase()}:${Math.round(Number(s?.amount) || 0)}`)
    .sort()
    .join('|');
}

function assertBillManagerRole(ctx: ServiceContext): void {
  if (!canManageOrderBill(ctx.user?.role)) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      'Chỉ Giám đốc (CEO), Quản lý (ADMIN) hoặc Kế toán (ACCOUNTANT) trên CMS mới được phép thực hiện thao tác này'
    );
  }
}

async function isOrderFinanciallyLocked(order: any): Promise<boolean> {
  if (
    order.status === 'PARTIALLY_RETURNED' ||
    order.status === 'FULLY_RETURNED' ||
    (Array.isArray(order.items) && order.items.some((it: any) => (Number(it.returnedQuantity) || 0) > 0))
  ) {
    return true;
  }
  if (
    (Array.isArray(order.debtPayments) && order.debtPayments.length > 0) ||
    (Array.isArray(order.debtAdjustments) && order.debtAdjustments.length > 0)
  ) {
    return true;
  }
  const returnCount = await returnExchangeRepo.countDocuments({ orderId: String(order._id) });
  return returnCount > 0;
}

/**
 * PATCH /api/v1/orders/:id/date
 * Dời nhanh ngày/giờ/ca của hóa đơn (áp dụng cho cả DRAFT, PAID, PARTIALLY_RETURNED, FULLY_RETURNED).
 */
export async function moveOrderDate(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  assertBillManagerRole(ctx);
  const reason = requireEditReason(body?.reason);

  const idOrCode = String(id || '').trim();
  const initialLookup =
    (await orderRepo.findById(idOrCode)) ||
    (await orderRepo.findOne({ orderCode: idOrCode.toUpperCase() }));

  if (!initialLookup) {
    throw new ApiError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy hóa đơn cần dời ngày');
  }

  const tx = await withOrderLock(String(initialLookup._id), async () => {
    const existingOrder = await orderRepo.findById(initialLookup._id);
    if (!existingOrder) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy hóa đơn cần dời ngày');
    }

    const prevEff = getOrderEffectiveShiftAndDate(existingOrder);
    const prevCreatedAt = new Date(existingOrder.createdAt || Date.now());
    const resolved = resolveCustomOrderDateTime({
      orderDate: body?.orderDate,
      orderTime: body?.orderTime,
      shiftCode: body?.shiftCode ?? prevEff.shiftCode,
      fallbackTimeFrom: prevCreatedAt,
    });

    const prevLabel = `${prevEff.shiftDate} ${toLocalTimeStr(prevCreatedAt)} (${prevEff.shiftCode})`;
    const nextLabel = `${resolved.shiftDate} ${toLocalTimeStr(resolved.targetDate)} (${resolved.shiftCode})`;

    const logEntry: IOrderEditLog = {
      _id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      action: 'MOVE_DATE',
      at: new Date(),
      by: ctx.user?.userId || 'ADMIN',
      byName: ctx.user?.fullName || 'Quản trị viên',
      byRole: ctx.user?.role || 'ADMIN',
      reason,
      changes: [`Ngày/Ca hóa đơn: ${prevLabel} → ${nextLabel}`],
    };

    const nextLogs = [...(Array.isArray(existingOrder.editLogs) ? existingOrder.editLogs : []), logEntry];

    const updatedOrder = await orderRepo.updateById(existingOrder._id, {
      createdAt: resolved.targetDate,
      ...(existingOrder.status !== 'DRAFT' ? { confirmedAt: resolved.targetDate } : {}),
      shiftDate: resolved.shiftDate,
      shiftCode: resolved.shiftCode,
      editLogs: nextLogs,
    });

    if (existingOrder.status !== 'DRAFT') {
      await syncCustomerLastOrderAt(existingOrder.customerId, existingOrder.customerPhone);
    }

    return {
      updatedOrder,
      previousDate: prevEff.shiftDate,
      shiftDate: resolved.shiftDate,
      shiftCode: resolved.shiftCode,
    };
  });

  return ok(tx.updatedOrder, {
    previousDate: tx.previousDate,
    shiftDate: tx.shiftDate,
    shiftCode: tx.shiftCode,
  });
}

interface StockBucket {
  productId: string;
  color: string;
  size: string;
  qty: number;
}

/**
 * PATCH /api/v1/orders/:id/admin-edit
 * Chỉnh sửa hóa đơn toàn diện trên CMS (CEO / ADMIN / ACCOUNTANT).
 */
export async function adminEditOrder(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  assertBillManagerRole(ctx);
  const reason = requireEditReason(body?.reason);

  const idOrCode = String(id || '').trim();
  const initialLookup =
    (await orderRepo.findById(idOrCode)) ||
    (await orderRepo.findOne({ orderCode: idOrCode.toUpperCase() }));

  if (!initialLookup) {
    throw new ApiError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy hóa đơn cần chỉnh sửa');
  }

  const tx = await withOrderLock(String(initialLookup._id), async () => {
    const existingOrder = await orderRepo.findById(initialLookup._id);
    if (!existingOrder) {
      throw new ApiError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy hóa đơn cần chỉnh sửa');
    }

    const financialLocked = await isOrderFinanciallyLocked(existingOrder);
    const prevEff = getOrderEffectiveShiftAndDate(existingOrder);
    const prevCreatedAt = new Date(existingOrder.createdAt || Date.now());

    const hasDateOrShiftInput =
      body?.orderDate !== undefined || body?.orderTime !== undefined || body?.shiftCode !== undefined;

    const resolvedTime = hasDateOrShiftInput
      ? resolveCustomOrderDateTime({
          orderDate:
            body?.orderDate !== undefined && String(body.orderDate).trim() !== ''
              ? body.orderDate
              : prevEff.shiftDate,
          orderTime: body?.orderTime,
          shiftCode: body?.shiftCode ?? prevEff.shiftCode,
          fallbackTimeFrom: prevCreatedAt,
        })
      : {
          targetDate: prevCreatedAt,
          shiftDate: prevEff.shiftDate,
          shiftCode: prevEff.shiftCode,
        };

    // Giải quyết nhân viên bán (Sales)
    let nextCreatedBy = existingOrder.createdBy || '';
    let nextCreatedByName = existingOrder.createdByName || '';
    if (body?.soldByStaffId !== undefined && String(body.soldByStaffId).trim() !== '') {
      const reqStaffId = String(body.soldByStaffId).trim();
      if (reqStaffId !== String(existingOrder.createdBy)) {
        const staff = await staffRepo.findById(reqStaffId);
        if (!staff) {
          throw new ApiError(404, 'STAFF_NOT_FOUND', 'Không tìm thấy nhân viên bán hàng đã chọn');
        }
        nextCreatedBy = String(staff._id);
        nextCreatedByName = staff.fullName;
      }
    }

    const changes: string[] = [];
    const prevTimeLabel = `${prevEff.shiftDate} ${toLocalTimeStr(prevCreatedAt)} (${prevEff.shiftCode})`;
    const nextTimeLabel = `${resolvedTime.shiftDate} ${toLocalTimeStr(resolvedTime.targetDate)} (${resolvedTime.shiftCode})`;
    if (prevTimeLabel !== nextTimeLabel) {
      changes.push(`Ngày/Ca hóa đơn: ${prevTimeLabel} → ${nextTimeLabel}`);
    }
    if (nextCreatedByName !== (existingOrder.createdByName || '')) {
      changes.push(`Nhân viên bán: ${existingOrder.createdByName || '-'} → ${nextCreatedByName}`);
    }

    // Nhánh 1: Đơn đã phát sinh Đổi/Trả hoặc thu nợ -> Khóa tài chính (BR-04)
    if (financialLocked) {
      const existingItems = existingOrder.items || [];
      const attemptedItemsChange =
        body?.items !== undefined &&
        buildItemsSignature(body.items, existingItems) !==
          buildItemsSignature(existingItems, existingItems);
      const attemptedBillDiscTypeChange =
        body?.billDiscountType !== undefined &&
        String(body.billDiscountType || 'NONE').toUpperCase() !==
          String(existingOrder.billDiscountType || 'NONE').toUpperCase();
      const attemptedBillDiscValChange =
        body?.billDiscountValue !== undefined &&
        Number(body.billDiscountValue || 0) !== Number(existingOrder.billDiscountValue || 0);
      const attemptedPayMethodChange =
        body?.paymentMethod !== undefined &&
        String(body.paymentMethod).toUpperCase() !== String(existingOrder.paymentMethod).toUpperCase();
      const attemptedPayDetailChange =
        body?.paymentMethodDetail !== undefined &&
        String(body.paymentMethodDetail || '').trim() !==
          String(existingOrder.paymentMethodDetail || '').trim();
      const attemptedCardFeeChange =
        (body?.hasCardFee !== undefined &&
          Boolean(body.hasCardFee) !== Boolean(existingOrder.hasCardFee)) ||
        (body?.cardFeePercent !== undefined &&
          Number(body.cardFeePercent || 0) !== Number(existingOrder.cardFeePercent || 0));
      const attemptedDebtChange =
        body?.debtAmount !== undefined &&
        Math.round(Number(body.debtAmount || 0)) !== Math.round(Number(existingOrder.debtAmount || 0));
      const attemptedSplitsChange =
        body?.splitPayments !== undefined &&
        normalizeSplitSignature(body.splitPayments) !==
          normalizeSplitSignature(existingOrder.splitPayments || []);

      if (
        attemptedItemsChange ||
        attemptedBillDiscTypeChange ||
        attemptedBillDiscValChange ||
        attemptedPayMethodChange ||
        attemptedPayDetailChange ||
        attemptedCardFeeChange ||
        attemptedDebtChange ||
        attemptedSplitsChange
      ) {
        throw new ApiError(
          400,
          'ORDER_LOCKED_BY_RETURN_OR_DEBT',
          'Hóa đơn đã phát sinh phiếu Đổi/Trả hoặc lịch sử thu nợ nên chỉ được phép dời ngày, sửa thông tin khách hàng, nhân viên bán và ghi chú (không được sửa sản phẩm hoặc số tiền).'
        );
      }

      const cleanPhone = String(body?.customerPhone ?? existingOrder.customerPhone ?? '')
        .replace(/\s+/g, '')
        .trim();
      if (!cleanPhone) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Số điện thoại khách hàng là bắt buộc', {
          customerPhone: 'Bắt buộc',
        });
      }
      const cleanName = String(body?.customerName ?? existingOrder.customerName ?? '').trim();
      if (!cleanName) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Tên khách hàng là bắt buộc', {
          customerName: 'Bắt buộc',
        });
      }
      const cleanNote =
        body?.note !== undefined
          ? String(body.note).trim() || 'Giá đã bao gồm thuế'
          : existingOrder.note;
      const nextDueDate =
        body?.debtDueDate !== undefined
          ? parseDueDateInput(body.debtDueDate)
          : existingOrder.debtDueDate;

      if (
        cleanName !== existingOrder.customerName ||
        cleanPhone !== existingOrder.customerPhone
      ) {
        changes.push(
          `Khách hàng: ${existingOrder.customerName} (${existingOrder.customerPhone}) → ${cleanName} (${cleanPhone})`
        );
      }
      if (cleanNote !== existingOrder.note) {
        changes.push(`Ghi chú: "${existingOrder.note || ''}" → "${cleanNote}"`);
      }

      // Đồng bộ hồ sơ Customer nếu đổi SĐT / tên
      let nextCustomerId = existingOrder.customerId || '';
      const oldPhone = String(existingOrder.customerPhone || '').replace(/\s+/g, '').trim();
      const orderTotal = Math.max(0, Number(existingOrder.totalAmount) || 0);
      if (cleanPhone === oldPhone) {
        const cust =
          (nextCustomerId && (await customerRepo.findById(nextCustomerId))) ||
          (await customerRepo.findOne({ phone: cleanPhone }));
        if (cust && cust.name !== cleanName) {
          await customerRepo.updateById(cust._id, { name: cleanName });
        }
      } else {
        const oldCust =
          (nextCustomerId && (await customerRepo.findById(nextCustomerId))) ||
          (oldPhone ? await customerRepo.findOne({ phone: oldPhone }) : null);
        if (oldCust) {
          await customerRepo.updateById(oldCust._id, {
            totalOrders: Math.max(0, (oldCust.totalOrders || 0) - 1),
            totalSpent: Math.max(0, (oldCust.totalSpent || 0) - orderTotal),
          });
        }
        let targetCust = await customerRepo.findOne({ phone: cleanPhone });
        if (!targetCust) {
          targetCust = await customerRepo.create({
            phone: cleanPhone,
            name: cleanName,
            totalOrders: 1,
            totalSpent: orderTotal,
            lastOrderAt: resolvedTime.targetDate,
          });
        } else {
          await customerRepo.updateById(targetCust._id, {
            name: cleanName,
            totalOrders: (targetCust.totalOrders || 0) + 1,
            totalSpent: (targetCust.totalSpent || 0) + orderTotal,
          });
        }
        nextCustomerId = String(targetCust._id);
      }

      if (changes.length === 0) {
        changes.push('Cập nhật thông tin quản trị hóa đơn');
      }

      const logEntry: IOrderEditLog = {
        _id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        action: 'EDIT_BILL',
        at: new Date(),
        by: ctx.user?.userId || 'ADMIN',
        byName: ctx.user?.fullName || 'Quản trị viên',
        byRole: ctx.user?.role || 'ADMIN',
        reason,
        changes,
      };
      const nextLogs = [
        ...(Array.isArray(existingOrder.editLogs) ? existingOrder.editLogs : []),
        logEntry,
      ];

      const updatedOrder = await orderRepo.updateById(existingOrder._id, {
        customerId: nextCustomerId,
        customerName: cleanName,
        customerPhone: cleanPhone,
        note: cleanNote,
        debtDueDate: nextDueDate,
        createdBy: nextCreatedBy,
        createdByName: nextCreatedByName,
        createdAt: resolvedTime.targetDate,
        confirmedAt: resolvedTime.targetDate,
        shiftDate: resolvedTime.shiftDate,
        shiftCode: resolvedTime.shiftCode,
        editLogs: nextLogs,
      });

      if (cleanPhone !== oldPhone) {
        await syncCustomerLastOrderAt(existingOrder.customerId, oldPhone);
      }
      await syncCustomerLastOrderAt(nextCustomerId, cleanPhone);

      return { updatedOrder, isFinancialLocked: true };
    }

    // Nhánh 2: Đơn chưa khóa tài chính (DRAFT hoặc PAID sạch) -> Cho phép sửa toàn diện
    const wasPaid = existingOrder.status !== 'DRAFT';
    const rawReqStatus = body?.status ? String(body.status).toUpperCase() : existingOrder.status;
    if (wasPaid && rawReqStatus === 'DRAFT') {
      throw new ApiError(
        400,
        'CANNOT_REVERT_PAID_TO_DRAFT',
        'Không thể chuyển hóa đơn đã thanh toán về lại trạng thái Bản nháp (DRAFT)'
      );
    }
    const nextIsDraft = rawReqStatus === 'DRAFT';

    // Tính lượng hàng đơn cũ đang nắm giữ tại Kho Tầng 1 (quy đổi khớp biến thể hiện hành)
    const oldBuckets = new Map<string, StockBucket>();
    const candidateSnapshotProdIds = new Set<string>();

    if (wasPaid) {
      for (const oldItem of existingOrder.items || []) {
        const oldProd =
          (await productRepo.findById(String(oldItem.productId))) ||
          (await productRepo.findOne({ code: String(oldItem.productCode || '').toUpperCase() }));
        const prodId = oldProd ? String(oldProd._id) : String(oldItem.productId);
        candidateSnapshotProdIds.add(prodId);
        if (oldProd?.parentSetProductId) {
          candidateSnapshotProdIds.add(String(oldProd.parentSetProductId));
        }

        const resolvedSpec = oldProd
          ? resolveExistingVariantSpec(oldProd, oldItem.color, oldItem.size)
          : {
              color: String(oldItem.color || '').trim(),
              size: String(oldItem.size || '').trim().toUpperCase(),
            };
        const itemColor = String(resolvedSpec.color || '').trim();
        const itemSize = String(resolvedSpec.size || '').trim().toUpperCase();
        const qty = Math.max(0, Math.round(Number(oldItem.quantity) || 0));
        if (qty <= 0) continue;

        const bucketKey = `${prodId}__${buildVariantKey(itemColor, itemSize)}`;
        const prev = oldBuckets.get(bucketKey);
        if (prev) {
          prev.qty += qty;
        } else {
          oldBuckets.set(bucketKey, { productId: prodId, color: itemColor, size: itemSize, qty });
        }
      }
    }

    const rawIncomingItems = Array.isArray(body?.items) ? body.items : existingOrder.items || [];
    for (const rawIt of rawIncomingItems) {
      if (!rawIt?.productId) continue;
      const p =
        (await productRepo.findById(String(rawIt.productId))) ||
        (await productRepo.findOne({ code: String(rawIt.productId).toUpperCase() }));
      if (p) {
        candidateSnapshotProdIds.add(String(p._id));
        if (p.parentSetProductId) {
          candidateSnapshotProdIds.add(String(p.parentSetProductId));
        }
      }
    }

    // Chụp snapshot toàn bộ sản phẩm cũ + mới + sản phẩm bộ liên kết trước khi kiểm kho / trừ kho
    const prodSnapshots = new Map<string, any>();
    for (const pid of candidateSnapshotProdIds) {
      const p = await productRepo.findById(pid);
      if (p) {
        prodSnapshots.set(
          pid,
          deepCloneSnapshot({
            variants: p.variants,
            stockFloor1: p.stockFloor1,
            stockFloor2: p.stockFloor2,
            stock: p.stock,
          })
        );
      }
    }

    const mergedBody = {
      customerName: body?.customerName ?? existingOrder.customerName,
      customerPhone: body?.customerPhone ?? existingOrder.customerPhone,
      paymentMethod: body?.paymentMethod ?? existingOrder.paymentMethod,
      paymentMethodDetail:
        body?.paymentMethod !== undefined && body.paymentMethod !== 'OTHER'
          ? ''
          : body?.paymentMethodDetail ?? existingOrder.paymentMethodDetail,
      splitPayments:
        body?.paymentMethod !== undefined && body.paymentMethod !== 'OTHER'
          ? []
          : body?.splitPayments !== undefined
            ? body.splitPayments
            : existingOrder.splitPayments,
      debtAmount:
        body?.paymentMethod !== undefined && body.paymentMethod !== 'OTHER' && body?.debtAmount === undefined
          ? 0
          : body?.debtAmount !== undefined
            ? body.debtAmount
            : body?.splitPayments !== undefined
              ? undefined
              : existingOrder.debtAmount,
      debtDueDate: body?.debtDueDate ?? existingOrder.debtDueDate,
      hasCardFee: body?.hasCardFee ?? existingOrder.hasCardFee,
      cardFeePercent: body?.cardFeePercent ?? existingOrder.cardFeePercent,
      billDiscountType: body?.billDiscountType ?? existingOrder.billDiscountType,
      billDiscountValue: body?.billDiscountValue ?? existingOrder.billDiscountValue,
      note: body?.note ?? existingOrder.note,
      items: body?.items ?? existingOrder.items,
    };

    let prepared!: Awaited<ReturnType<typeof prepareOrderData>>;
    let nextCustomerId = existingOrder.customerId || '';

    try {
      // Nếu đơn cũ đã thanh toán, tạm hoàn lượng hàng đơn cũ về Kho Tầng 1 trước khi chạy prepareOrderData
      // để kiểm tồn chính xác cho mọi kịch bản: đổi biến thể cùng SP, đổi sang SP khác, hoặc đổi từ Bộ -> Lẻ!
      if (wasPaid && !nextIsDraft && oldBuckets.size > 0) {
        for (const oldB of oldBuckets.values()) {
          const currentProd = await productRepo.findById(oldB.productId);
          if (currentProd) {
            const tempRes = applyFloorDelta(
              currentProd,
              'FLOOR_1',
              oldB.qty,
              oldB.color,
              oldB.size
            );
            await productRepo.updateById(currentProd._id, {
              variants: tempRes.variants,
              stockFloor1: tempRes.stockFloor1,
              stockFloor2: tempRes.stockFloor2,
              stock: tempRes.stock,
            });
          }
        }
      }

      prepared = await prepareOrderData(mergedBody, nextIsDraft, {
        existingItemsForPricing: existingOrder.items,
        allowCustomUnitPrice: true,
      });

      if (!nextIsDraft && prepared.method === 'OTHER') {
        const existingNonZeroSplits = (
          Array.isArray(existingOrder.splitPayments) ? existingOrder.splitPayments : []
        ).filter((s: any) => Math.round(Number(s?.amount) || 0) > 0);
        const hadExistingSplits =
          existingOrder.paymentMethod === 'OTHER' && existingNonZeroSplits.length > 0;

        const normalizedSplits = prepared.cleanSplitPayments.filter((s) => s.amount > 0);
        if (
          normalizedSplits.length > 0 &&
          prepared.debtAmount > 0 &&
          !normalizedSplits.some((s) => s.method === 'DEBT')
        ) {
          normalizedSplits.push({ method: 'DEBT', amount: prepared.debtAmount });
        }
        prepared.cleanSplitPayments = normalizedSplits;

        if (hadExistingSplits && normalizedSplits.length === 0 && prepared.paidAmount > 0) {
          throw new ApiError(
            400,
            'SPLIT_PAYMENT_REQUIRED',
            'Hóa đơn thanh toán hỗn hợp cần giữ hoặc nhập lại phân bổ thanh toán (Tiền mặt / Chuyển khoản / Quẹt thẻ / Công nợ) trước khi lưu.'
          );
        }

        if (normalizedSplits.length > 0) {
          const nonDebtSplitSum = normalizedSplits
            .filter((s) => s.method !== 'DEBT')
            .reduce((sum, s) => sum + s.amount, 0);
          const debtSplitSum = normalizedSplits
            .filter((s) => s.method === 'DEBT')
            .reduce((sum, s) => sum + s.amount, 0);

          if (nonDebtSplitSum !== prepared.paidAmount || debtSplitSum !== prepared.debtAmount) {
            throw new ApiError(
              400,
              'SPLIT_PAYMENT_MISMATCH',
              `Tổng phân bổ thanh toán hỗn hợp (Thực thu: ${formatVndPlain(nonDebtSplitSum)}, Công nợ: ${formatVndPlain(debtSplitSum)}) không khớp với hóa đơn sau chỉnh sửa (Thực thu: ${formatVndPlain(prepared.paidAmount)}, Công nợ: ${formatVndPlain(prepared.debtAmount)}). Vui lòng nhập lại phân bổ thanh toán.`
            );
          }

          const splitsChanged =
            normalizeSplitSignature(existingOrder.splitPayments || []) !==
            normalizeSplitSignature(normalizedSplits);
          if (body?.paymentMethodDetail === undefined && (!prepared.cleanPaymentDetail || splitsChanged)) {
            prepared.cleanPaymentDetail = normalizedSplits
              .map(
                (s) =>
                  `${SPLIT_LABELS[s.method] || s.method}: ${Math.round(s.amount).toLocaleString('vi-VN')}`
              )
              .join(' + ');
          }
        }
      }

      // Bổ sung snapshot cho bất kỳ sản phẩm phát sinh thêm từ autoUnpackPlans (nếu chưa có)
      for (const plan of prepared.autoUnpackPlans) {
        for (const extraProd of [plan.retailProduct, plan.parentProduct]) {
          const epid = String(extraProd._id);
          if (!prodSnapshots.has(epid)) {
            const p = await productRepo.findById(epid);
            if (p) {
              prodSnapshots.set(
                epid,
                deepCloneSnapshot({
                  variants: p.variants,
                  stockFloor1: p.stockFloor1,
                  stockFloor2: p.stockFloor2,
                  stock: p.stock,
                })
              );
            }
          }
        }
      }

      // Khôi phục về trạng thái tồn kho thực tế trước khi sửa để thực thi tuần tự delta & ghi StockMovement chuẩn xác
      if (wasPaid && !nextIsDraft && oldBuckets.size > 0) {
        for (const [pid, snap] of prodSnapshots.entries()) {
          await productRepo.updateById(pid, snap);
        }
      }

      if (!nextCustomerId && prepared.existingCustomer?._id) {
        nextCustomerId = String(prepared.existingCustomer._id);
      }
      if (!wasPaid && !nextIsDraft) {
        // DRAFT -> PAID: áp dụng trừ kho đầy đủ như chốt đơn
        const cust = await applyPaidOrderSideEffects(
          existingOrder._id,
          existingOrder.orderCode,
          prepared,
          ctx.user,
          resolvedTime.targetDate
        );
        if (cust) nextCustomerId = String(cust._id);
      } else if (wasPaid && !nextIsDraft) {
        // PAID -> PAID: tính delta tồn kho tại FLOOR_1
        const newBuckets = new Map<string, StockBucket>();
        for (const u of prepared.productUpdates) {
          const prodId = String(u.product._id);
          const itemColor = String(u.color || '').trim();
          const itemSize = String(u.size || '').trim().toUpperCase();
          const bucketKey = `${prodId}__${buildVariantKey(itemColor, itemSize)}`;
          const prev = newBuckets.get(bucketKey);
          if (prev) {
            prev.qty += u.qty;
          } else {
            newBuckets.set(bucketKey, {
              productId: prodId,
              color: itemColor,
              size: itemSize,
              qty: u.qty,
            });
          }
        }

        const allBucketKeys = new Set<string>([
          ...Array.from(oldBuckets.keys()),
          ...Array.from(newBuckets.keys()),
        ]);

        // Bước 1: Hoàn lại kho Tầng 1 cho các dòng giảm hoặc bị xóa
        for (const bKey of allBucketKeys) {
          const oldB = oldBuckets.get(bKey);
          const newB = newBuckets.get(bKey);
          const oldQty = oldB?.qty || 0;
          const newQty = newB?.qty || 0;
          if (newQty < oldQty && oldB) {
            const restoreQty = oldQty - newQty;
            const currentProd = await productRepo.findById(oldB.productId);
            if (currentProd) {
              const res = applyFloorDelta(
                currentProd,
                'FLOOR_1',
                restoreQty,
                oldB.color,
                oldB.size
              );
              await productRepo.updateById(currentProd._id, {
                variants: res.variants,
                stockFloor1: res.stockFloor1,
                stockFloor2: res.stockFloor2,
                stock: res.stock,
              });
              await stockMovementRepo.create({
                type: 'ADJUSTMENT',
                productId: currentProd._id,
                productCode: currentProd.code,
                productName: formatProductWithVariant(currentProd.name, oldB.color, oldB.size),
                color: oldB.color,
                size: oldB.size,
                categoryId: currentProd.categoryId,
                unit: currentProd.unit,
                quantityChange: restoreQty,
                balanceBefore: res.balanceBefore,
                balanceAfter: res.balanceAfter,
                warehouseLocation: 'FLOOR_1',
                referenceType: 'ORDER',
                referenceId: existingOrder._id,
                referenceCode: existingOrder.orderCode,
                performedBy: ctx.user?.userId || 'ADMIN',
                performedByName: ctx.user?.fullName || 'Quản trị viên',
                performedByRole: ctx.user?.role || 'ADMIN',
                note: `Hoàn kho Tầng 1 do sửa bill ${existingOrder.orderCode}: ${reason}`,
              });
            }
          }
        }

        // Bước 2: Tự động tách Bộ -> Lẻ tại Kho Tầng 1 nếu dòng tăng thêm cần tách bộ
        if (Array.isArray(prepared.autoUnpackPlans) && prepared.autoUnpackPlans.length > 0) {
          for (const plan of prepared.autoUnpackPlans) {
            await executeUnpackSetToRetail({
              retailProductId: String(plan.retailProduct._id),
              setsToUnpack: plan.setsToUnpack,
              warehouse: 'FLOOR_1',
              color: plan.color,
              size: plan.size,
              reason: `Tự động tách bộ khi sửa bill ${existingOrder.orderCode}`,
              actorId: ctx.user?.userId || 'ADMIN',
              actorName: ctx.user?.fullName || 'Quản trị viên',
              actorRole: ctx.user?.role || 'ADMIN',
            });
          }
        }

        // Bước 3: Trừ kho Tầng 1 cho các dòng tăng thêm hoặc mới thêm vào bill
        for (const bKey of allBucketKeys) {
          const oldB = oldBuckets.get(bKey);
          const newB = newBuckets.get(bKey);
          const oldQty = oldB?.qty || 0;
          const newQty = newB?.qty || 0;
          if (newQty > oldQty && newB) {
            const addQty = newQty - oldQty;
            const currentProd = await productRepo.findById(newB.productId);
            if (currentProd) {
              const beforeFloors = getFloorStocks(currentProd);
              const nextFloors = deductStockForSale(
                currentProd,
                addQty,
                newB.color,
                newB.size
              );
              await productRepo.updateById(currentProd._id, {
                variants: nextFloors.variants,
                stockFloor1: nextFloors.stockFloor1,
                stockFloor2: nextFloors.stockFloor2,
                stock: nextFloors.stock,
              });
              await stockMovementRepo.create({
                type: 'SALE',
                productId: currentProd._id,
                productCode: currentProd.code,
                productName: formatProductWithVariant(currentProd.name, newB.color, newB.size),
                color: newB.color,
                size: newB.size,
                categoryId: currentProd.categoryId,
                unit: currentProd.unit,
                quantityChange: -addQty,
                balanceBefore: beforeFloors.stock,
                balanceAfter: nextFloors.stock,
                warehouseLocation: 'FLOOR_1',
                referenceType: 'ORDER',
                referenceId: existingOrder._id,
                referenceCode: existingOrder.orderCode,
                performedBy: ctx.user?.userId || 'ADMIN',
                performedByName: ctx.user?.fullName || 'Quản trị viên',
                performedByRole: ctx.user?.role || 'ADMIN',
                note: `Xuất thêm kho Tầng 1 do sửa bill ${existingOrder.orderCode}: ${reason}`,
              });
            }
          }
        }

        // Bước 4: Đồng bộ chi tiêu khách hàng (Customer)
        const oldPhone = String(existingOrder.customerPhone || '').replace(/\s+/g, '').trim();
        const newPhone = prepared.cleanPhone;
        const oldTotal = Math.max(0, Number(existingOrder.totalAmount) || 0);
        const newTotal = prepared.totalAmount;

        if (oldPhone === newPhone) {
          const cust =
            (existingOrder.customerId && (await customerRepo.findById(existingOrder.customerId))) ||
            (await customerRepo.findOne({ phone: newPhone }));
          if (cust) {
            await customerRepo.updateById(cust._id, {
              name: prepared.finalCustomerName,
              totalSpent: Math.max(0, (cust.totalSpent || 0) - oldTotal + newTotal),
            });
            nextCustomerId = String(cust._id);
          } else {
            const createdCust = await customerRepo.create({
              phone: newPhone,
              name: prepared.finalCustomerName,
              totalOrders: 1,
              totalSpent: newTotal,
              lastOrderAt: resolvedTime.targetDate,
            });
            nextCustomerId = String(createdCust._id);
          }
        } else {
          const oldCust =
            (existingOrder.customerId && (await customerRepo.findById(existingOrder.customerId))) ||
            (oldPhone ? await customerRepo.findOne({ phone: oldPhone }) : null);
          if (oldCust) {
            await customerRepo.updateById(oldCust._id, {
              totalOrders: Math.max(0, (oldCust.totalOrders || 0) - 1),
              totalSpent: Math.max(0, (oldCust.totalSpent || 0) - oldTotal),
            });
          }
          let newCust = await customerRepo.findOne({ phone: newPhone });
          if (!newCust) {
            newCust = await customerRepo.create({
              phone: newPhone,
              name: prepared.finalCustomerName,
              totalOrders: 1,
              totalSpent: newTotal,
              lastOrderAt: resolvedTime.targetDate,
            });
          } else {
            await customerRepo.updateById(newCust._id, {
              name: prepared.finalCustomerName,
              totalOrders: (newCust.totalOrders || 0) + 1,
              totalSpent: (newCust.totalSpent || 0) + newTotal,
            });
          }
          nextCustomerId = String(newCust._id);
        }
      }
    } catch (err) {
      // Rollback tồn kho nguyên tử nếu có bất kỳ lỗi nào xảy ra
      for (const [pid, snap] of prodSnapshots.entries()) {
        await productRepo.updateById(pid, snap);
      }
      throw err;
    }

    // Ghi tóm tắt thay đổi vào editLogs
    if (
      prepared.finalCustomerName !== existingOrder.customerName ||
      prepared.cleanPhone !== existingOrder.customerPhone
    ) {
      changes.push(
        `Khách hàng: ${existingOrder.customerName} (${existingOrder.customerPhone}) → ${prepared.finalCustomerName} (${prepared.cleanPhone})`
      );
    }
    const oldItemsText = summarizeItemsShort(existingOrder.items || []);
    const newItemsText = summarizeItemsShort(prepared.orderItems);
    if (oldItemsText !== newItemsText) {
      changes.push(`Sản phẩm: ${oldItemsText} → ${newItemsText}`);
    }
    if (Number(existingOrder.itemDiscountTotal || 0) !== prepared.itemDiscountTotal) {
      changes.push(
        `Giảm giá dòng: ${formatVndPlain(existingOrder.itemDiscountTotal || 0)} → ${formatVndPlain(prepared.itemDiscountTotal)}`
      );
    }
    const oldBillDiscSummary = formatBillDiscountSummary(
      existingOrder.billDiscountType,
      existingOrder.billDiscountValue,
      existingOrder.billDiscountAmount
    );
    const newBillDiscSummary = formatBillDiscountSummary(
      prepared.cleanBillDiscType,
      prepared.cleanBillDiscValue,
      prepared.billDiscountAmount
    );
    if (oldBillDiscSummary !== newBillDiscSummary) {
      changes.push(`Giảm giá Bill: ${oldBillDiscSummary} → ${newBillDiscSummary}`);
    }
    if (
      Number(existingOrder.cardFee || 0) !== prepared.cardFee ||
      Number(existingOrder.cardFeePercent || 0) !== prepared.cardFeePercent
    ) {
      changes.push(
        `Phí thẻ: ${formatVndPlain(existingOrder.cardFee || 0)} (${Number(existingOrder.cardFeePercent || 0)}%) → ${formatVndPlain(prepared.cardFee)} (${prepared.cardFeePercent}%)`
      );
    }
    if (Number(existingOrder.totalAmount || 0) !== prepared.totalAmount) {
      changes.push(
        `Tổng thanh toán: ${formatVndPlain(existingOrder.totalAmount || 0)} → ${formatVndPlain(prepared.totalAmount)}`
      );
    }
    if (existingOrder.paymentMethod !== prepared.method) {
      changes.push(`PTTT: ${existingOrder.paymentMethod} → ${prepared.method}`);
    }
    if (
      normalizeSplitSignature(existingOrder.splitPayments || []) !==
      normalizeSplitSignature(prepared.cleanSplitPayments || [])
    ) {
      changes.push(
        `Phân bổ TT: ${formatSplitSummary(existingOrder.splitPayments || [])} → ${formatSplitSummary(prepared.cleanSplitPayments || [])}`
      );
    }
    if (Number(existingOrder.debtAmount || 0) !== prepared.debtAmount) {
      changes.push(
        `Công nợ: ${formatVndPlain(existingOrder.debtAmount || 0)} → ${formatVndPlain(prepared.debtAmount)}`
      );
    }
    if (!wasPaid && !nextIsDraft) {
      changes.push('Trạng thái: DRAFT → PAID (đã trừ tồn Kho Tầng 1)');
    }
    if (prepared.cleanNote !== existingOrder.note) {
      changes.push(`Ghi chú: "${existingOrder.note || ''}" → "${prepared.cleanNote}"`);
    }
    if (changes.length === 0) {
      changes.push('Cập nhật thông tin hóa đơn');
    }

    const logEntry: IOrderEditLog = {
      _id: `el_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      action: 'EDIT_BILL',
      at: new Date(),
      by: ctx.user?.userId || 'ADMIN',
      byName: ctx.user?.fullName || 'Quản trị viên',
      byRole: ctx.user?.role || 'ADMIN',
      reason,
      changes,
    };
    const nextLogs = [
      ...(Array.isArray(existingOrder.editLogs) ? existingOrder.editLogs : []),
      logEntry,
    ];

    const updatedOrder = await orderRepo.updateById(existingOrder._id, {
      customerId: nextCustomerId,
      customerName: prepared.finalCustomerName,
      customerPhone: prepared.cleanPhone,
      items: prepared.orderItems,
      rawSubtotal: prepared.rawSubtotal,
      itemDiscountTotal: prepared.itemDiscountTotal,
      subtotal: prepared.subtotal,
      billDiscountType: prepared.cleanBillDiscType,
      billDiscountValue: prepared.cleanBillDiscValue,
      billDiscountAmount: prepared.billDiscountAmount,
      paymentMethod: prepared.method,
      paymentMethodDetail: prepared.cleanPaymentDetail,
      splitPayments: prepared.cleanSplitPayments,
      hasCardFee: prepared.applyCardFee,
      cardFeePercent: prepared.cardFeePercent,
      cardFee: prepared.cardFee,
      totalAmount: prepared.totalAmount,
      paidAmount: prepared.paidAmount,
      debtAmount: prepared.debtAmount,
      initialDebtAmount: prepared.initialDebtAmount,
      debtStatus: prepared.debtStatus,
      debtDueDate: prepared.debtDueDate,
      note: prepared.cleanNote,
      status: nextIsDraft ? 'DRAFT' : 'PAID',
      createdBy: nextCreatedBy,
      createdByName: nextCreatedByName,
      confirmedBy: nextIsDraft
        ? ''
        : existingOrder.confirmedBy || ctx.user?.userId || nextCreatedBy,
      confirmedByName: nextIsDraft
        ? ''
        : existingOrder.confirmedByName || ctx.user?.fullName || nextCreatedByName,
      confirmedAt: nextIsDraft ? null : resolvedTime.targetDate,
      createdAt: resolvedTime.targetDate,
      shiftDate: resolvedTime.shiftDate,
      shiftCode: resolvedTime.shiftCode,
      editLogs: nextLogs,
    });

    if (!nextIsDraft) {
      const oldPhoneClean = String(existingOrder.customerPhone || '').replace(/\s+/g, '').trim();
      if (wasPaid && oldPhoneClean && oldPhoneClean !== prepared.cleanPhone) {
        await syncCustomerLastOrderAt(existingOrder.customerId, oldPhoneClean);
      }
      await syncCustomerLastOrderAt(nextCustomerId, prepared.cleanPhone);
    }

    return { updatedOrder, isFinancialLocked: false };
  });

  return ok(tx.updatedOrder, {
    isFinancialLocked: tx.isFinancialLocked,
  });
}
