import { productRepo, shopCartRepo, shopProductListingRepo } from '../../repositories';
import { ApiError } from '../../shared/errors';
import { buildVariantKey, normalizeToCompactUpperCode } from '../../shared/productCode';
import { ok, ServiceResult } from '../../shared/result';
import { evaluatePromotions } from '../promotions';
import { getEffectiveListingSalePrice, resolveShopPricing, slugifyVietnamese } from './shop.rules';

export interface CartPreviewLineInput {
  productId: string;
  variantKey?: string;
  variantCode?: string;
  color?: string;
  size?: string;
  quantity: number;
}

function resolveVariantForCart(product: any, item: CartPreviewLineInput) {
  const variants: any[] = Array.isArray(product?.variants) ? product.variants : [];
  if (variants.length === 0) return null;

  const norm = (val: any) => normalizeToCompactUpperCode(String(val || ''));
  if (item.variantCode) {
    const vc = norm(item.variantCode);
    const byCode = variants.find(
      (v) => norm(v.variantCode) === vc || norm(v.barcode) === vc
    );
    if (byCode) return byCode;
  }

  if (item.variantKey) {
    const byKey = variants.find((v) => String(v.variantKey) === String(item.variantKey));
    if (byKey) return byKey;
  }

  if (item.color !== undefined || item.size !== undefined) {
    const k = buildVariantKey(item.color, item.size);
    const byCS = variants.find((v) => String(v.variantKey) === k);
    if (byCS) return byCS;
  }

  return null;
}

export async function buildCartPreviewData(rawItems: any[], promotionCode?: string) {
  const cleanItems: CartPreviewLineInput[] = [];
  const merged = new Map<string, CartPreviewLineInput>();

  for (const raw of Array.isArray(rawItems) ? rawItems : []) {
    const productId = String(raw?.productId || '').trim();
    const qty = Math.round(Number(raw?.quantity) || 0);
    if (!productId || qty <= 0) continue;
    const dedupeKey = `${productId}__${raw?.variantCode || ''}__${raw?.variantKey || ''}__${raw?.color || ''}__${raw?.size || ''}`;
    const existing = merged.get(dedupeKey);
    if (existing) {
      existing.quantity += qty;
    } else {
      merged.set(dedupeKey, {
        productId,
        variantKey: raw?.variantKey ? String(raw.variantKey).trim() : '',
        variantCode: raw?.variantCode ? String(raw.variantCode).trim().toUpperCase() : '',
        color: raw?.color ? String(raw.color).trim() : undefined,
        size: raw?.size ? String(raw.size).trim().toUpperCase() : undefined,
        quantity: qty,
      });
    }
  }
  cleanItems.push(...merged.values());

  const [products, listings] = await Promise.all([
    productRepo.find({}),
    shopProductListingRepo.find({}),
  ]);
  const prodById = new Map(products.map((p) => [String(p._id), p]));
  const listingByProdId = new Map(listings.map((l) => [String(l.productId), l]));

  const evaluatedItems: any[] = [];
  const validItemsForPromo: any[] = [];
  let subtotal = 0;
  let totalQuantity = 0;
  let hasIssues = false;

  for (const input of cleanItems) {
    const product = prodById.get(input.productId);
    const listing = product ? listingByProdId.get(String(product._id)) : undefined;

    if (!product || product.status !== 'ACTIVE') {
      hasIssues = true;
      evaluatedItems.push({
        productId: input.productId,
        quantity: input.quantity,
        isPublished: false,
        inStock: false,
        availableStock: 0,
        exceedsStock: true,
        isValid: false,
        issueCode: 'PRODUCT_NOT_FOUND',
        unitPrice: 0,
        lineTotal: 0,
      });
      continue;
    }

    const isPublished = Boolean(listing?.isPublished);
    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
    const matchedVariant = hasVariants ? resolveVariantForCart(product, input) : null;

    if (hasVariants && !matchedVariant) {
      hasIssues = true;
      evaluatedItems.push({
        productId: String(product._id),
        productCode: product.code,
        slug: listing?.slug || slugifyVietnamese(`${product.name}-${product.code}`),
        productName: product.name,
        thumbnail: listing?.thumbnail || '',
        unit: product.unit || 'Cái',
        variantKey: input.variantKey || '',
        variantCode: input.variantCode || '',
        quantity: input.quantity,
        availableStock: 0,
        inStock: false,
        exceedsStock: true,
        isPublished,
        isValid: false,
        issueCode: 'VARIANT_NOT_FOUND',
        unitPrice: 0,
        lineTotal: 0,
      });
      continue;
    }

    const availableStock = matchedVariant
      ? Math.max(0, Math.round(Number(matchedVariant.stockOnline) || 0))
      : Math.max(0, Math.round(Number(product.stockOnline) || 0));

    const vConfig = matchedVariant
      ? (listing?.variantShopConfigs || []).find(
          (c: any) =>
            String(c.variantKey) === String(matchedVariant.variantKey) ||
            (c.variantCode &&
              String(c.variantCode).toUpperCase() ===
                String(matchedVariant.variantCode || '').toUpperCase())
        )
      : null;

    const pricing = resolveShopPricing(
      product.sellingPrice,
      getEffectiveListingSalePrice(listing),
      matchedVariant?.sellingPrice,
      vConfig?.salePrice
    );

    let issueCode: string | null = null;
    if (!isPublished) {
      issueCode = 'UNPUBLISHED';
    } else if (availableStock <= 0) {
      issueCode = 'OUT_OF_STOCK';
    } else if (input.quantity > availableStock) {
      issueCode = 'EXCEEDS_ONLINE_STOCK';
    }

    const isValid = issueCode === null;
    if (!isValid) hasIssues = true;

    const lineTotal = pricing.effectivePrice * input.quantity;
    subtotal += lineTotal;
    totalQuantity += input.quantity;

    if (isPublished) {
      validItemsForPromo.push({
        productId: String(product._id),
        color: matchedVariant?.color || input.color || '',
        size: matchedVariant?.size || input.size || '',
        quantity: input.quantity,
      });
    }

    evaluatedItems.push({
      productId: String(product._id),
      productCode: product.code,
      slug: listing?.slug || slugifyVietnamese(`${product.name}-${product.code}`),
      productName: product.name,
      thumbnail: vConfig?.imageUrl || listing?.thumbnail || '',
      unit: product.unit || 'Cái',
      variantKey: matchedVariant?.variantKey || '',
      variantCode: matchedVariant?.variantCode || product.code,
      color: matchedVariant?.color || '',
      size: matchedVariant?.size || '',
      quantity: input.quantity,
      availableStock,
      inStock: availableStock > 0,
      exceedsStock: input.quantity > availableStock,
      isPublished,
      isValid,
      issueCode,
      originalUnitPrice: pricing.sellingPrice,
      unitPrice: pricing.effectivePrice,
      lineTotal,
    });
  }

  let appliedPromotions: any[] = [];
  let giftItems: any[] = [];
  let promotionDiscount = 0;
  let resolvedPromoCode = String(promotionCode || '').trim().toUpperCase();
  let promotionCodeStatus: 'NONE' | 'APPLIED' | 'INVALID' | 'NOT_ELIGIBLE' = 'NONE';

  if (validItemsForPromo.length > 0) {
    const evalRes = await evaluatePromotions({
      items: validItemsForPromo,
      channel: 'WEB',
      promotionCode: resolvedPromoCode,
    });
    const promoData = evalRes.data || {};
    appliedPromotions = promoData.appliedPromotions || [];
    resolvedPromoCode = promoData.promotionCode ?? resolvedPromoCode;
    promotionCodeStatus = promoData.promotionCodeStatus ?? (resolvedPromoCode ? 'INVALID' : 'NONE');
    giftItems = (promoData.autoGiftItems || promoData.giftItems || []).map((g: any) => ({
      productId: g.productId,
      productCode: g.productCode,
      productName: g.productName,
      unit: g.unit,
      quantity: g.quantity || g.requestedQuantity || 1,
    }));
    const itemDiscTotal = (promoData.itemDiscounts || []).reduce(
      (s: number, d: any) => {
        const line = evaluatedItems.find((ei) => String(ei.productId) === String(d.productId));
        return s + (Number(d.discountPerUnit) || 0) * (line?.quantity || 0);
      },
      0
    );
    const billDisc = Number(
      promoData.billDiscount?.estimatedDiscountAmount ??
        promoData.bestBillDiscount?.estimatedDiscountAmount ??
        0
    );
    promotionDiscount = Math.min(subtotal, Math.round(itemDiscTotal + billDisc));
  } else if (resolvedPromoCode) {
    promotionCodeStatus = 'NOT_ELIGIBLE';
  }

  const estimatedTotal = Math.max(0, subtotal - promotionDiscount);

  return {
    items: evaluatedItems,
    appliedPromotions,
    giftItems,
    promotionCode: resolvedPromoCode,
    promotionCodeStatus,
    summary: {
      totalQuantity,
      subtotal,
      promotionDiscount,
      estimatedTotal,
      hasIssues,
      canProceedToDemoCheckout: !hasIssues && evaluatedItems.length > 0,
    },
  };
}

export async function previewShopCart(body: any): Promise<ServiceResult> {
  const data = await buildCartPreviewData(body?.items || [], body?.promotionCode);
  return ok(data, {});
}

function validateSessionId(sessionId: string): string {
  const clean = String(sessionId || '').trim();
  if (!clean || clean.length < 6 || clean.length > 128) {
    throw new ApiError(400, 'INVALID_SESSION_ID', 'Mã phiên giỏ hàng (sessionId) không hợp lệ');
  }
  return clean;
}

export async function getShopCartSession(sessionId: string): Promise<ServiceResult> {
  const sid = validateSessionId(sessionId);
  const cart = await shopCartRepo.findOne({ sessionId: sid });
  if (!cart) {
    const empty = await buildCartPreviewData([], '');
    return ok({ sessionId: sid, ...empty }, {});
  }
  const preview = await buildCartPreviewData(cart.items || [], cart.promotionCode || '');
  return ok({ sessionId: sid, ...preview }, {});
}

export async function saveShopCartSession(sessionId: string, body: any): Promise<ServiceResult> {
  const sid = validateSessionId(sessionId);
  const rawItems = Array.isArray(body?.items) ? body.items : [];
  const cleanStoredItems = rawItems
    .filter((i: any) => i?.productId && Math.round(Number(i.quantity) || 0) > 0)
    .map((i: any) => ({
      productId: String(i.productId).trim(),
      variantKey: i.variantKey ? String(i.variantKey).trim() : '',
      variantCode: i.variantCode ? String(i.variantCode).trim().toUpperCase() : '',
      color: i.color ? String(i.color).trim() : '',
      size: i.size ? String(i.size).trim().toUpperCase() : '',
      quantity: Math.round(Number(i.quantity) || 1),
    }));

  const promotionCode = body?.promotionCode ? String(body.promotionCode).trim().toUpperCase() : '';
  const nextExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const existing = await shopCartRepo.findOne({ sessionId: sid });
  if (existing) {
    await shopCartRepo.updateById(String(existing._id), {
      items: cleanStoredItems,
      promotionCode,
      expiresAt: nextExpiry,
    });
  } else {
    await shopCartRepo.create({
      sessionId: sid,
      items: cleanStoredItems,
      promotionCode,
      expiresAt: nextExpiry,
    });
  }

  const preview = await buildCartPreviewData(cleanStoredItems, promotionCode);
  return ok({ sessionId: sid, ...preview }, {});
}

export async function clearShopCartSession(sessionId: string): Promise<ServiceResult> {
  const sid = validateSessionId(sessionId);
  const existing = await shopCartRepo.findOne({ sessionId: sid });
  if (existing) {
    await shopCartRepo.deleteById(String(existing._id));
  }
  return ok({ sessionId: sid, cleared: true }, {});
}
