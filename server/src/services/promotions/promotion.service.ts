import { categoryRepo, productRepo, promotionRepo } from "../../repositories";
import type {
  IPromotionConditionCategory,
  IPromotionConditionProduct,
  IPromotionGiftItem,
  PromotionConditionType,
  PromotionDiscountType,
  PromotionStatus,
} from "../../models/Promotion";
import { ApiError } from "../../shared/errors";
import { ServiceContext } from "../../shared/http";
import { created as createdResult, ok, ServiceResult } from "../../shared/result";
import { withPagination } from "../../shared/pagination";
import { resolveVariantPricing } from "../../shared/productCode";
import { filterAndRankBySearch } from "../../shared/search";
import { getFloorStocks } from "../inventory";
import {
  assertPromotionChannelPermission,
  computePromotionEffectiveState,
  normalizePromotionChannels,
  parsePromotionDate,
} from "./promotion.rules";

async function enrichPromotions(promos: any[]) {
  const allProducts = await productRepo.find({});
  const allCategories = await categoryRepo.find({});
  const prodById = new Map(allProducts.map((p) => [String(p._id), p]));
  const catById = new Map(allCategories.map((c) => [String(c._id), c]));
  const now = new Date();

  return promos.map((p) => {
    const { isCurrentlyActive, effectiveStatus } = computePromotionEffectiveState(p, now);

    const conditionProductIds: string[] = Array.isArray(p.conditionProductIds)
      ? p.conditionProductIds.map(String)
      : [];
    const conditionProducts = conditionProductIds.map((pid) => {
      const found = prodById.get(pid);
      const saved = (p.conditionProducts || []).find(
        (cp: any) => String(cp.productId) === pid
      );
      return {
        productId: pid,
        productCode: found?.code || saved?.productCode || '',
        productName: found?.name || saved?.productName || 'Sản phẩm đã xóa',
        unit: found?.unit || saved?.unit || 'Cái',
        sellingPrice: found?.sellingPrice ?? 0,
        stockFloor1: found ? getFloorStocks(found).stockFloor1 : 0,
      };
    });

    const conditionCategoryIds: string[] = Array.isArray(p.conditionCategoryIds)
      ? p.conditionCategoryIds.map(String)
      : [];
    const conditionCategories = conditionCategoryIds.map((cid) => {
      const found = catById.get(cid);
      const saved = (p.conditionCategories || []).find(
        (cc: any) => String(cc.categoryId) === cid
      );
      return {
        categoryId: cid,
        categoryCode: found?.code || saved?.categoryCode || '',
        categoryName: found?.name || saved?.categoryName || 'Danh mục',
      };
    });

    const giftItems = (Array.isArray(p.giftItems) ? p.giftItems : []).map((g: any) => {
      const gid = String(g.productId);
      const found = prodById.get(gid);
      return {
        productId: gid,
        productCode: found?.code || g.productCode || '',
        productName: found?.name || g.productName || 'Sản phẩm tặng',
        unit: found?.unit || g.unit || 'Cái',
        quantity: Math.max(1, Math.round(Number(g.quantity) || 1)),
        sellingPrice: found?.sellingPrice ?? 0,
        stockFloor1: found ? getFloorStocks(found).stockFloor1 : 0,
      };
    });

    const existingChannels = normalizePromotionChannels(p.channels, ['POS']);
    return {
      ...p,
      channels: existingChannels,
      requireCode: Boolean(p.requireCode),
      bannerImage: String(p.bannerImage || ''),
      conditionProductIds,
      conditionProducts,
      conditionCategoryIds,
      conditionCategories,
      giftItems,
      isCurrentlyActive,
      effectiveStatus,
    };
  });
}

// GET /api/v1/promotions

async function buildAndValidatePromotionPayload(body: any, existingPromo?: any) {
  const name =
    body.name !== undefined
      ? String(body.name || '').trim()
      : existingPromo?.name || '';
  if (!name) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Tên chương trình khuyến mãi là bắt buộc', {
      name: 'Bắt buộc',
    });
  }

  const description =
    body.description !== undefined
      ? String(body.description || '').trim()
      : existingPromo?.description || '';

  const rawStatus = String(body.status ?? existingPromo?.status ?? 'ACTIVE').toUpperCase();
  const status: PromotionStatus = rawStatus === 'PAUSED' ? 'PAUSED' : 'ACTIVE';

  const isPermanent =
    body.isPermanent !== undefined
      ? Boolean(body.isPermanent)
      : existingPromo
      ? Boolean(existingPromo.isPermanent)
      : true;

  let startDate: Date | null = null;
  let endDate: Date | null = null;
  if (!isPermanent) {
    startDate =
      body.startDate !== undefined
        ? parsePromotionDate(body.startDate, false)
        : existingPromo?.startDate
        ? new Date(existingPromo.startDate)
        : null;
    endDate =
      body.endDate !== undefined
        ? parsePromotionDate(body.endDate, true)
        : existingPromo?.endDate
        ? new Date(existingPromo.endDate)
        : null;

    if (!startDate && !endDate) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Vui lòng chọn thời gian bắt đầu hoặc kết thúc (hoặc bật chế độ Chạy vĩnh viễn)',
        { startDate: 'Cần chọn thời gian' }
      );
    }
    if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Thời gian kết thúc phải lớn hơn hoặc bằng thời gian bắt đầu',
        { endDate: 'Không hợp lệ' }
      );
    }
  }

  const rawCondType = String(
    body.conditionType ?? existingPromo?.conditionType ?? 'BUY_PRODUCTS'
  ).toUpperCase();
  const conditionType: PromotionConditionType =
    rawCondType === 'BUY_CATEGORY' || rawCondType === 'ALL_PRODUCTS'
      ? (rawCondType as PromotionConditionType)
      : 'BUY_PRODUCTS';

  const minQuantity = Math.max(
    1,
    Math.round(Number(body.minQuantity ?? existingPromo?.minQuantity ?? 1) || 1)
  );
  const minOrderAmount = Math.max(
    0,
    Math.round(Number(body.minOrderAmount ?? existingPromo?.minOrderAmount ?? 0) || 0)
  );

  const rawProductIds: string[] = Array.isArray(body.conditionProductIds)
    ? body.conditionProductIds.map((x: any) => String(x).trim()).filter(Boolean)
    : existingPromo?.conditionProductIds || [];
  const uniqueProductIds = Array.from(new Set(rawProductIds));

  const conditionProducts: IPromotionConditionProduct[] = [];
  for (const pid of uniqueProductIds) {
    const prod =
      (await productRepo.findById(pid)) ||
      (await productRepo.findOne({ code: pid.toUpperCase() }));
    if (!prod) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', `Không tìm thấy sản phẩm điều kiện: ${pid}`);
    }
    conditionProducts.push({
      productId: String(prod._id),
      productCode: prod.code,
      productName: prod.name,
      unit: prod.unit,
    });
  }

  const rawCategoryIds: string[] = Array.isArray(body.conditionCategoryIds)
    ? body.conditionCategoryIds.map((x: any) => String(x).trim()).filter(Boolean)
    : existingPromo?.conditionCategoryIds || [];
  const uniqueCategoryIds = Array.from(new Set(rawCategoryIds));

  const conditionCategories: IPromotionConditionCategory[] = [];
  for (const cid of uniqueCategoryIds) {
    const cat =
      (await categoryRepo.findById(cid)) ||
      (await categoryRepo.findOne({ code: cid.toUpperCase() }));
    if (!cat) {
      throw new ApiError(404, 'CATEGORY_NOT_FOUND', `Không tìm thấy danh mục điều kiện: ${cid}`);
    }
    conditionCategories.push({
      categoryId: String(cat._id),
      categoryCode: cat.code,
      categoryName: cat.name,
    });
  }

  if (conditionType === 'BUY_PRODUCTS' && conditionProducts.length === 0) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Vui lòng chọn ít nhất 1 sản phẩm điều kiện cho chương trình khuyến mãi',
      { conditionProductIds: 'Chưa chọn sản phẩm' }
    );
  }

  if (conditionType === 'BUY_CATEGORY' && conditionCategories.length === 0) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Vui lòng chọn ít nhất 1 danh mục (Category) điều kiện cho chương trình khuyến mãi',
      { conditionCategoryIds: 'Chưa chọn danh mục' }
    );
  }

  // Quà tặng kèm (giftItems)
  const rawGiftItems: any[] =
    body.giftItems !== undefined
      ? Array.isArray(body.giftItems)
        ? body.giftItems
        : []
      : existingPromo?.giftItems || [];

  const giftByProdId = new Map<string, IPromotionGiftItem>();
  for (const g of rawGiftItems) {
    if (!g || !g.productId) continue;
    const qty = Math.max(1, Math.round(Number(g.quantity) || 1));
    const prod =
      (await productRepo.findById(String(g.productId))) ||
      (await productRepo.findOne({ code: String(g.productId).toUpperCase() }));
    if (!prod) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', `Không tìm thấy sản phẩm tặng kèm: ${g.productId}`);
    }
    const key = String(prod._id);
    const prev = giftByProdId.get(key);
    if (prev) {
      prev.quantity += qty;
    } else {
      giftByProdId.set(key, {
        productId: key,
        productCode: prod.code,
        productName: prod.name,
        unit: prod.unit,
        quantity: qty,
      });
    }
  }
  const giftItems = Array.from(giftByProdId.values());

  const multiplyGiftByConditionQty =
    body.multiplyGiftByConditionQty !== undefined
      ? Boolean(body.multiplyGiftByConditionQty)
      : existingPromo
      ? Boolean(existingPromo.multiplyGiftByConditionQty)
      : true;

  // Giảm giá từng SP
  const rawItemDiscType = String(
    body.itemDiscountType ?? existingPromo?.itemDiscountType ?? 'NONE'
  ).toUpperCase();
  const itemDiscountType: PromotionDiscountType =
    rawItemDiscType === 'PERCENT' || rawItemDiscType === 'AMOUNT'
      ? (rawItemDiscType as PromotionDiscountType)
      : 'NONE';
  const rawItemDiscVal = Math.max(
    0,
    Number(body.itemDiscountValue ?? existingPromo?.itemDiscountValue ?? 0) || 0
  );
  const itemDiscountValue =
    itemDiscountType === 'PERCENT'
      ? Math.min(100, rawItemDiscVal)
      : itemDiscountType === 'AMOUNT'
      ? Math.round(rawItemDiscVal)
      : 0;

  // Giảm giá tổng Bill
  const rawBillDiscType = String(
    body.billDiscountType ?? existingPromo?.billDiscountType ?? 'NONE'
  ).toUpperCase();
  const billDiscountType: PromotionDiscountType =
    rawBillDiscType === 'PERCENT' || rawBillDiscType === 'AMOUNT'
      ? (rawBillDiscType as PromotionDiscountType)
      : 'NONE';
  const rawBillDiscVal = Math.max(
    0,
    Number(body.billDiscountValue ?? existingPromo?.billDiscountValue ?? 0) || 0
  );
  const billDiscountValue =
    billDiscountType === 'PERCENT'
      ? Math.min(100, rawBillDiscVal)
      : billDiscountType === 'AMOUNT'
      ? Math.round(rawBillDiscVal)
      : 0;

  const hasGift = giftItems.length > 0;
  const hasItemDiscount = itemDiscountType !== 'NONE' && itemDiscountValue > 0;
  const hasBillDiscount = billDiscountType !== 'NONE' && billDiscountValue > 0;

  if (!hasGift && !hasItemDiscount && !hasBillDiscount) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Chương trình khuyến mãi phải có ít nhất 1 ưu đãi: Tặng kèm sản phẩm/phụ kiện HOẶC Giảm giá sản phẩm HOẶC Giảm giá tổng Bill',
      { reward: 'Chưa cấu hình ưu đãi' }
    );
  }

  const channels = normalizePromotionChannels(
    body.channels,
    existingPromo ? normalizePromotionChannels(existingPromo.channels, ['POS']) : ['POS']
  );
  const requireCode =
    body.requireCode !== undefined
      ? Boolean(body.requireCode)
      : Boolean(existingPromo?.requireCode);
  const bannerImage =
    body.bannerImage !== undefined
      ? String(body.bannerImage || '').trim()
      : String(existingPromo?.bannerImage || '');

  return {
    name,
    description,
    status,
    isPermanent,
    startDate: isPermanent ? null : startDate,
    endDate: isPermanent ? null : endDate,
    conditionType,
    conditionProductIds: conditionProducts.map((cp) => cp.productId),
    conditionProducts,
    conditionCategoryIds: conditionCategories.map((cc) => cc.categoryId),
    conditionCategories,
    minQuantity,
    minOrderAmount,
    giftItems,
    multiplyGiftByConditionQty,
    itemDiscountType: (hasItemDiscount ? itemDiscountType : 'NONE') as PromotionDiscountType,
    itemDiscountValue: hasItemDiscount ? itemDiscountValue : 0,
    billDiscountType: (hasBillDiscount ? billDiscountType : 'NONE') as PromotionDiscountType,
    billDiscountValue: hasBillDiscount ? billDiscountValue : 0,
    channels,
    requireCode,
    bannerImage,
  };
}

// POST /api/v1/promotions

// PATCH /api/v1/promotions/:id

// DELETE /api/v1/promotions/:id

// POST /api/v1/promotions/evaluate

export async function listPromotions(query: any): Promise<ServiceResult> {
  const { activeOnly, status, search, channel } = query || {};
    const allPromos = await promotionRepo.find({}, { createdAt: -1 });
    const enriched = await enrichPromotions(allPromos);
    const filterChannel = channel ? String(channel).trim().toUpperCase() : '';

    const filtered = enriched.filter((p) => {
      if (String(activeOnly).toLowerCase() === 'true' && !p.isCurrentlyActive) {
        return false;
      }
      if (status && p.status !== String(status).toUpperCase()) {
        return false;
      }
      if (filterChannel === 'POS' || filterChannel === 'WEB') {
        const chs = Array.isArray(p.channels) && p.channels.length > 0 ? p.channels : ['POS'];
        if (!chs.includes(filterChannel)) return false;
      }
      return true;
    });

    const searched = search
      ? filterAndRankBySearch(filtered, String(search), (p) => [
          { text: p.code, weight: 1.5 },
          { text: p.name, weight: 1.4 },
          { text: p.description, weight: 0.9 },
          ...p.conditionProducts.map((cp: any) => ({ text: cp.productName, weight: 1.2 })),
          ...p.conditionCategories.map((cc: any) => ({ text: cc.categoryName, weight: 1.1 })),
          ...p.giftItems.map((g: any) => ({ text: g.productName, weight: 1.2 })),
        ])
      : filtered;

    return withPagination(searched, query, {
        activeCount: enriched.filter((x) => x.isCurrentlyActive).length,
      });
}

export async function createPromotion(ctx: ServiceContext, body: any): Promise<ServiceResult> {
    const requestedChannels = normalizePromotionChannels(body?.channels, ['POS']);
    assertPromotionChannelPermission(ctx.user?.role, requestedChannels);
    const payload = await buildAndValidatePromotionPayload(body || {});

    const allPromos = await promotionRepo.find({});
    let nextNum = allPromos.length + 1;
    let code = `KM-${String(nextNum).padStart(4, '0')}`;
    while (allPromos.some((p) => p.code === code)) {
      nextNum++;
      code = `KM-${String(nextNum).padStart(4, '0')}`;
    }

    const created = await promotionRepo.create({
      code,
      ...payload,
      createdBy: ctx.user?.userId || 'ADMIN',
      createdByName: ctx.user?.fullName || 'Quản trị viên',
    });

    const [enriched] = await enrichPromotions([created]);
    return createdResult(enriched, {});
}

export async function updatePromotion(ctx: ServiceContext, id: string, body: any): Promise<ServiceResult> {
    const existing = await promotionRepo.findById(id);
    if (!existing) {
      throw new ApiError(404, 'PROMOTION_NOT_FOUND', 'Không tìm thấy chương trình khuyến mãi');
    }
    const currentChannels = normalizePromotionChannels((existing as any).channels, ['POS']);
    const nextChannels = normalizePromotionChannels(body?.channels, currentChannels);
    assertPromotionChannelPermission(ctx.user?.role, currentChannels);
    assertPromotionChannelPermission(ctx.user?.role, nextChannels);

    const payload = await buildAndValidatePromotionPayload(body || {}, existing);
    const updated = await promotionRepo.updateById(id, payload);
    const [enriched] = await enrichPromotions([updated]);

    return ok(enriched, {});
}

export async function deletePromotion(ctx: ServiceContext, id: string): Promise<ServiceResult> {
    const existing = await promotionRepo.findById(id);
    if (!existing) {
      throw new ApiError(404, 'PROMOTION_NOT_FOUND', 'Không tìm thấy chương trình khuyến mãi');
    }
    const currentChannels = normalizePromotionChannels((existing as any).channels, ['POS']);
    assertPromotionChannelPermission(ctx.user?.role, currentChannels);

    await promotionRepo.deleteById(id);
    return ok({
        deleted: true,
        _id: id,
        code: existing.code,
        name: existing.name,
      }, {});
}

export async function evaluatePromotions(body: any): Promise<ServiceResult> {
  const rawItems = Array.isArray(body?.items) ? body.items : [];
  const requestedChannel = String(body?.channel || 'POS').trim().toUpperCase() === 'WEB' ? 'WEB' : 'POS';
  const promotionCode = String(body?.promotionCode || '').trim().toUpperCase();
    const allProducts = await productRepo.find({});
    const prodById = new Map(allProducts.map((p) => [String(p._id), p]));

    const cartItems: { product: any; quantity: number }[] = [];
    for (const ri of rawItems) {
      const qty = Math.round(Number(ri?.quantity) || 0);
      if (!ri?.productId || qty <= 0) continue;
      const prod = prodById.get(String(ri.productId));
      if (prod) {
        // v5.0 (R8): nếu client gửi màu/size thì tính theo giá hiệu lực của biến thể
        const pricing =
          ri.color || ri.size ? resolveVariantPricing(prod, ri.color, ri.size) : null;
        cartItems.push({
          product: pricing ? { ...prod, sellingPrice: pricing.sellingPrice } : prod,
          quantity: qty,
        });
      }
    }

    const allPromos = await promotionRepo.find({}, { createdAt: -1 });
    const enrichedPromos = await enrichPromotions(allPromos);
    const channelActivePromos = enrichedPromos.filter((p) => {
      if (!p.isCurrentlyActive) return false;
      const chs = Array.isArray(p.channels) && p.channels.length > 0 ? p.channels : ['POS'];
      return chs.includes(requestedChannel);
    });
    const activePromos = channelActivePromos.filter((p) => {
      if (!p.requireCode) return true;
      return Boolean(promotionCode && String(p.code || '').toUpperCase() === promotionCode);
    });

    const rawCartAmount = cartItems.reduce(
      (s, ci) => s + (Number(ci.product.sellingPrice) || 0) * ci.quantity,
      0
    );

    const appliedPromotions: any[] = [];
    const giftMap = new Map<
      string,
      {
        productId: string;
        productCode: string;
        productName: string;
        unit: string;
        sellingPrice: number;
        stockFloor1: number;
        requestedQuantity: number;
        promoIds: string[];
        promoNames: string[];
      }
    >();

    const itemDiscountsMap = new Map<
      string,
      {
        productId: string;
        discountType: PromotionDiscountType;
        discountValue: number;
        discountPerUnit: number;
        promoId: string;
        promoName: string;
      }
    >();

    let bestBillDiscount: {
      discountType: PromotionDiscountType;
      discountValue: number;
      estimatedDiscountAmount: number;
      promoId: string;
      promoName: string;
    } | null = null;

    for (const promo of activePromos) {
      let matchingItems: { product: any; quantity: number }[] = [];
      if (promo.conditionType === 'BUY_PRODUCTS') {
        const setIds = new Set((promo.conditionProductIds || []).map(String));
        matchingItems = cartItems.filter((ci) => setIds.has(String(ci.product._id)));
      } else if (promo.conditionType === 'BUY_CATEGORY') {
        const setCatIds = new Set((promo.conditionCategoryIds || []).map(String));
        matchingItems = cartItems.filter((ci) => setCatIds.has(String(ci.product.categoryId)));
      } else {
        matchingItems = [...cartItems];
      }

      const matchedQty = matchingItems.reduce((s, ci) => s + ci.quantity, 0);
      const minQty = Math.max(1, Number(promo.minQuantity) || 1);
      const minOrderAmt = Math.max(0, Number(promo.minOrderAmount) || 0);

      if (matchedQty < minQty || rawCartAmount < minOrderAmt || matchingItems.length === 0) {
        continue;
      }

      const multiplier = promo.multiplyGiftByConditionQty
        ? Math.max(1, Math.floor(matchedQty / minQty))
        : 1;

      appliedPromotions.push({
        _id: promo._id,
        code: promo.code,
        name: promo.name,
        multiplier,
        matchedQty,
      });

      // 1. Quà tặng kèm
      for (const g of promo.giftItems || []) {
        const gid = String(g.productId);
        const prod = prodById.get(gid);
        const stockAtChannel = prod
          ? requestedChannel === 'WEB'
            ? getFloorStocks(prod).stockOnline
            : getFloorStocks(prod).stockFloor1
          : Number(g.stockFloor1) || 0;
        const addQty = Math.max(1, Number(g.quantity) || 1) * multiplier;
        const existing = giftMap.get(gid);
        if (existing) {
          existing.requestedQuantity += addQty;
          if (!existing.promoIds.includes(promo._id)) {
            existing.promoIds.push(promo._id);
            existing.promoNames.push(promo.name);
          }
        } else {
          giftMap.set(gid, {
            productId: gid,
            productCode: prod?.code || g.productCode || '',
            productName: prod?.name || g.productName || '',
            unit: prod?.unit || g.unit || 'Cái',
            sellingPrice: prod?.sellingPrice ?? g.sellingPrice ?? 0,
            stockFloor1: stockAtChannel,
            requestedQuantity: addQty,
            promoIds: [promo._id],
            promoNames: [promo.name],
          });
        }
      }

      // 2. Giảm giá từng SP khớp điều kiện
      if (promo.itemDiscountType !== 'NONE' && promo.itemDiscountValue > 0) {
        for (const ci of matchingItems) {
          const pid = String(ci.product._id);
          const origPrice = Math.round(Number(ci.product.sellingPrice) || 0);
          const discPerUnit =
            promo.itemDiscountType === 'PERCENT'
              ? Math.round((origPrice * promo.itemDiscountValue) / 100)
              : Math.min(origPrice, Math.round(promo.itemDiscountValue));

          const prev = itemDiscountsMap.get(pid);
          if (!prev || discPerUnit > prev.discountPerUnit) {
            itemDiscountsMap.set(pid, {
              productId: pid,
              discountType: promo.itemDiscountType,
              discountValue: promo.itemDiscountValue,
              discountPerUnit: discPerUnit,
              promoId: promo._id,
              promoName: promo.name,
            });
          }
        }
      }

      // 3. Giảm giá tổng Bill
      if (promo.billDiscountType !== 'NONE' && promo.billDiscountValue > 0) {
        const estAmt =
          promo.billDiscountType === 'PERCENT'
            ? Math.round((rawCartAmount * promo.billDiscountValue) / 100)
            : Math.min(rawCartAmount, Math.round(promo.billDiscountValue));
        if (!bestBillDiscount || estAmt > bestBillDiscount.estimatedDiscountAmount) {
          bestBillDiscount = {
            discountType: promo.billDiscountType,
            discountValue: promo.billDiscountValue,
            estimatedDiscountAmount: estAmt,
            promoId: promo._id,
            promoName: promo.name,
          };
        }
      }
    }

    const saleQtyByProdId = new Map(
      cartItems.map((ci) => [String(ci.product._id), ci.quantity])
    );

    const autoGiftItems = Array.from(giftMap.values()).map((g) => {
      const inSaleCart = saleQtyByProdId.get(g.productId) || 0;
      const availableForGift = Math.max(0, g.stockFloor1 - inSaleCart);
      const quantity = Math.min(g.requestedQuantity, availableForGift);
      return {
        ...g,
        quantity,
        stockCapped: quantity < g.requestedQuantity,
      };
    });

    let promotionCodeStatus: 'NONE' | 'APPLIED' | 'INVALID' | 'NOT_ELIGIBLE' = 'NONE';
    if (promotionCode) {
      if (appliedPromotions.some((ap) => String(ap.code || '').toUpperCase() === promotionCode)) {
        promotionCodeStatus = 'APPLIED';
      } else if (
        channelActivePromos.some((p) => String(p.code || '').toUpperCase() === promotionCode)
      ) {
        promotionCodeStatus = 'NOT_ELIGIBLE';
      } else {
        promotionCodeStatus = 'INVALID';
      }
    }

    return ok({
        appliedPromotions,
        autoGiftItems,
        itemDiscounts: Array.from(itemDiscountsMap.values()),
        billDiscount: bestBillDiscount,
        promotionCode,
        promotionCodeStatus,
      }, {});
}

