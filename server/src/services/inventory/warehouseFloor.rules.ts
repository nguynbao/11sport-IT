import type { WarehouseFloor, IProductVariant } from '../../models/Product';
import {
  buildVariantKey,
  generateVariantProductCode,
  buildVariantSku,
  isLegacyProductCode,
  isNewSchemeProduct,
  normalizeToCompactUpperCode,
  suggestColorCode,
} from '../../shared/productCode';

export interface NormalizeVariantOptions {
  /**
   * true  = sản phẩm theo quy chuẩn mới (Mã con = Mã gốc + ColorCode + SizeCode)
   * false = sản phẩm legacy ([Mã gốc][MÀU VIẾT LIỀN][SIZE])
   * Mặc định: suy ra từ baseCode (mã không theo định dạng cũ [A-Z]{2,}[0-9]{6} => mới).
   */
  newScheme?: boolean;
}

function cleanMoney(raw: any): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Math.round(Number(raw));
  if (isNaN(n) || n < 0) return undefined;
  return n;
}

/** Xác định quy chuẩn mã của 1 sản phẩm để truyền vào normalizeVariants */
export function variantOptionsForProduct(product: any): NormalizeVariantOptions {
  return { newScheme: isNewSchemeProduct(product) };
}

export function normalizeFloor(val?: any): WarehouseFloor {
  const upper = String(val || '').trim().toUpperCase();
  if (upper === 'FLOOR_2') return 'FLOOR_2';
  if (upper === 'ONLINE') return 'ONLINE';
  return 'FLOOR_1';
}

export function floorLabel(floor?: any): string {
  const f = normalizeFloor(floor);
  if (f === 'FLOOR_2') return 'Kho Tầng 2';
  if (f === 'ONLINE') return 'Kho Online';
  return 'Kho Tầng 1';
}

/**
 * Chuẩn hóa danh sách mã màu Hex (1 hoặc nhiều màu) của biến thể.
 */
export function sanitizeColorHexes(rawHexes?: any): string[] {
  if (!Array.isArray(rawHexes)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of rawHexes) {
    const clean = String(item || '').trim().toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(clean) || /^#[0-9A-F]{3}$/.test(clean)) {
      if (!seen.has(clean)) {
        seen.add(clean);
        result.push(clean);
      }
    }
  }
  return result;
}

/**
 * Chuẩn hóa danh sách variants của sản phẩm (gộp trùng khóa variantKey nếu có).
 * Tự động gắn Mã con (variantCode / barcode) theo thuộc tính (Màu, Size) từ baseCode (Mã gốc)
 * và đồng bộ colorHexes giữa các biến thể cùng tên màu.
 */
export function normalizeVariants(
  rawVariants?: any[],
  baseCode?: string,
  opts?: NormalizeVariantOptions
): IProductVariant[] {
  if (!Array.isArray(rawVariants) || rawVariants.length === 0) return [];
  const map = new Map<string, IProductVariant>();
  const cleanBaseCode = String(baseCode || '').trim();
  const colorHexByColorKey = new Map<string, string[]>();
  const newScheme =
    opts?.newScheme ?? (cleanBaseCode ? !isLegacyProductCode(cleanBaseCode) : false);

  // v5.0: ColorCode thống nhất theo màu trong 1 sản phẩm (1 màu <-> 1 colorCode)
  const colorCodeByColorKey = new Map<string, string>();
  const usedColorCodes = new Set<string>();
  for (const raw of rawVariants) {
    if (!raw || typeof raw !== 'object') continue;
    const cc = normalizeToCompactUpperCode(String(raw.colorCode || ''));
    const ck = normalizeToCompactUpperCode(String(raw.color || ''));
    if (cc && ck && !colorCodeByColorKey.has(ck)) {
      colorCodeByColorKey.set(ck, cc);
      usedColorCodes.add(cc);
    }
  }
  const resolveColorCode = (color: string, rawCode: any): string => {
    const ck = normalizeToCompactUpperCode(color);
    if (!ck) return '';
    const explicit = normalizeToCompactUpperCode(String(rawCode || ''));
    if (colorCodeByColorKey.has(ck)) return colorCodeByColorKey.get(ck)!;
    if (explicit) return explicit;
    if (!newScheme) return '';
    const suggested = suggestColorCode(color, usedColorCodes);
    colorCodeByColorKey.set(ck, suggested);
    usedColorCodes.add(suggested);
    return suggested;
  };

  for (const raw of rawVariants) {
    if (!raw || typeof raw !== 'object') continue;
    const color = String(raw.color || '').trim();
    const size = String(raw.size || '').trim();
    const colorHexes = sanitizeColorHexes(raw.colorHexes);
    const colorKey = color.toLowerCase();
    if (colorKey && colorHexes.length > 0) {
      colorHexByColorKey.set(colorKey, colorHexes);
    }
    const variantKey = buildVariantKey(color, size);
    const f1 = Math.max(0, Math.round(Number(raw.stockFloor1) || 0));
    const f2 = Math.max(0, Math.round(Number(raw.stockFloor2) || 0));
    const fOnline = Math.max(0, Math.round(Number(raw.stockOnline) || 0));
    const explicitStock =
      raw.stock !== undefined ? Math.max(0, Math.round(Number(raw.stock) || 0)) : f1 + f2 + fOnline;
    const finalF1 = f1 === 0 && f2 === 0 && fOnline === 0 && explicitStock > 0 ? explicitStock : f1;
    const finalF2 = f2;
    const finalOnline = fOnline;
    const colorCode = resolveColorCode(color, raw.colorCode);
    const computedVariantCode = cleanBaseCode
      ? newScheme
        ? buildVariantSku(cleanBaseCode, colorCode, size)
        : generateVariantProductCode(cleanBaseCode, color, size)
      : String(raw.variantCode || raw.barcode || '').trim();
    const vSelling = cleanMoney(raw.sellingPrice);
    const vCost = cleanMoney(raw.costPrice);
    const legacyVariantCode = String(raw.legacyVariantCode || '').trim().toUpperCase();
    const legacyVariantCodes: string[] = Array.isArray(raw.legacyVariantCodes)
      ? raw.legacyVariantCodes.map((c: any) => String(c || '').trim().toUpperCase()).filter(Boolean)
      : [];
    const existing = map.get(variantKey);

    if (existing) {
      existing.stockFloor1 += finalF1;
      existing.stockFloor2 += finalF2;
      existing.stockOnline = (existing.stockOnline || 0) + finalOnline;
      existing.stock = existing.stockFloor1 + existing.stockFloor2 + (existing.stockOnline || 0);
      if (computedVariantCode) {
        existing.variantCode = computedVariantCode;
        existing.barcode = computedVariantCode;
      }
      if (colorHexes.length > 0) {
        existing.colorHexes = colorHexes;
      }
      if (!existing.sellingPrice && vSelling) existing.sellingPrice = vSelling;
      if (!existing.costPrice && vCost) existing.costPrice = vCost;
      if (!existing.legacyVariantCode && legacyVariantCode) existing.legacyVariantCode = legacyVariantCode;
      if (legacyVariantCodes.length > 0) {
        existing.legacyVariantCodes = Array.from(
          new Set([...(existing.legacyVariantCodes || []), ...legacyVariantCodes])
        );
      }
    } else {
      const record: IProductVariant = {
        variantKey,
        color,
        colorHexes,
        size,
        variantCode: computedVariantCode,
        barcode: computedVariantCode,
        stockFloor1: finalF1,
        stockFloor2: finalF2,
        stockOnline: finalOnline,
        stock: finalF1 + finalF2 + finalOnline,
      };
      if (colorCode) record.colorCode = colorCode;
      if (vSelling !== undefined) record.sellingPrice = vSelling;
      if (vCost !== undefined) record.costPrice = vCost;
      if (legacyVariantCode) record.legacyVariantCode = legacyVariantCode;
      if (legacyVariantCodes.length > 0) record.legacyVariantCodes = legacyVariantCodes;
      map.set(variantKey, record);
    }
  }

  // Đồng bộ colorHexes cho các size cùng màu nếu có ít nhất 1 biến thể cùng màu đã chọn màu
  const list = Array.from(map.values());
  for (const v of list) {
    const colorKey = (v.color || '').trim().toLowerCase();
    if ((!v.colorHexes || v.colorHexes.length === 0) && colorKey && colorHexByColorKey.has(colorKey)) {
      v.colorHexes = colorHexByColorKey.get(colorKey);
    }
  }

  return list;
}

/**
 * Tính tổng tồn Tầng 1, Tầng 2 và Tổng tồn từ danh sách variants.
 */
export function summarizeVariants(
  rawVariants?: any[],
  baseCode?: string,
  opts?: NormalizeVariantOptions
): {
  variants: IProductVariant[];
  stockFloor1: number;
  stockFloor2: number;
  stockOnline: number;
  stock: number;
} {
  const variants = normalizeVariants(rawVariants, baseCode, opts);
  const stockFloor1 = variants.reduce((sum, v) => sum + v.stockFloor1, 0);
  const stockFloor2 = variants.reduce((sum, v) => sum + v.stockFloor2, 0);
  const stockOnline = variants.reduce((sum, v) => sum + (v.stockOnline || 0), 0);
  return {
    variants,
    stockFloor1,
    stockFloor2,
    stockOnline,
    stock: stockFloor1 + stockFloor2 + stockOnline,
  };
}

/**
 * Chuẩn hóa tồn kho theo 3 kho (Tầng 1, Tầng 2, Online) từ bản ghi Product.
 * Nếu sản phẩm có variants[], tổng tồn luôn được đồng bộ từ variants[] và mỗi variant đều có variantCode riêng.
 */
export function getFloorStocks(product: any): {
  stockFloor1: number;
  stockFloor2: number;
  stockOnline: number;
  stock: number;
  variants: IProductVariant[];
} {
  const baseCode = String(product?.code || '').trim();
  const variants = normalizeVariants(product?.variants, baseCode, variantOptionsForProduct(product));
  if (variants.length > 0) {
    const f1 = variants.reduce((s, v) => s + v.stockFloor1, 0);
    const f2 = variants.reduce((s, v) => s + v.stockFloor2, 0);
    const fOnline = variants.reduce((s, v) => s + (v.stockOnline || 0), 0);
    return {
      stockFloor1: f1,
      stockFloor2: f2,
      stockOnline: fOnline,
      stock: f1 + f2 + fOnline,
      variants,
    };
  }

  const total = Math.max(0, Number(product?.stock) || 0);
  const hasF1 = product?.stockFloor1 !== undefined && product?.stockFloor1 !== null;
  const hasF2 = product?.stockFloor2 !== undefined && product?.stockFloor2 !== null;
  const hasOnline = product?.stockOnline !== undefined && product?.stockOnline !== null;

  let f1 = Math.max(0, Number(product?.stockFloor1) || 0);
  let f2 = Math.max(0, Number(product?.stockFloor2) || 0);
  let fOnline = Math.max(0, Number(product?.stockOnline) || 0);

  if ((!hasF1 && !hasF2 && !hasOnline) || (f1 === 0 && f2 === 0 && fOnline === 0 && total > 0)) {
    f1 = total;
    f2 = 0;
    fOnline = 0;
  } else if (f1 + f2 + fOnline !== total) {
    const diff = total - (f1 + f2 + fOnline);
    if (f1 + diff >= 0) {
      f1 += diff;
    } else if (f2 + (f1 + diff) >= 0) {
      f2 += f1 + diff;
      f1 = 0;
    } else {
      fOnline = Math.max(0, total - f1 - f2);
    }
  }

  return {
    stockFloor1: f1,
    stockFloor2: f2,
    stockOnline: fOnline,
    stock: f1 + f2 + fOnline,
    variants: [],
  };
}

/**
 * Lấy tồn kho của 1 phân loại (color, size) cụ thể hoặc toàn bộ sản phẩm nếu không truyền color/size.
 */
export function getVariantFloorStocks(
  product: any,
  color?: string,
  size?: string
): {
  stockFloor1: number;
  stockFloor2: number;
  stockOnline: number;
  stock: number;
  matchedVariant?: IProductVariant;
} {
  const cleanColor = String(color || '').trim();
  const cleanSize = String(size || '').trim();
  const base = getFloorStocks(product);

  if (!cleanColor && !cleanSize) {
    return base;
  }

  const targetKey = buildVariantKey(cleanColor, cleanSize);
  const matched = base.variants.find((v) => v.variantKey === targetKey);
  if (matched) {
    return {
      stockFloor1: matched.stockFloor1,
      stockFloor2: matched.stockFloor2,
      stockOnline: matched.stockOnline || 0,
      stock: matched.stock,
      matchedVariant: matched,
    };
  }

  // Nếu sản phẩm chưa chia variants mà chỉ có tồn chung và chưa có phân loại nào khác
  if (base.variants.length === 0) {
    return base;
  }

  return {
    stockFloor1: 0,
    stockFloor2: 0,
    stockOnline: 0,
    stock: 0,
  };
}

/** Cộng (hoặc trừ) số lượng vào một kho cụ thể (hỗ trợ cả biến thể color + size + colorHexes) */
export function applyFloorDelta(
  product: any,
  floor: WarehouseFloor,
  delta: number,
  color?: string,
  size?: string,
  colorHexes?: string[],
  colorCode?: string
): {
  stockFloor1: number;
  stockFloor2: number;
  stockOnline: number;
  stock: number;
  variants: IProductVariant[];
  balanceBefore: number;
  balanceAfter: number;
} {
  const baseCode = String(product?.code || '').trim();
  const current = getFloorStocks(product);
  const balanceBefore = current.stock;
  const cleanColor = String(color || '').trim();
  const cleanSize = String(size || '').trim();
  const cleanHexes = sanitizeColorHexes(colorHexes);
  const hasVariantSpec = Boolean(cleanColor || cleanSize);

  // Nếu có truyền color/size hoặc sản phẩm đang quản lý theo variants
  if (hasVariantSpec || current.variants.length > 0) {
    const variants = current.variants.map((v) => ({ ...v }));

    // Nếu sản phẩm trước đó có tồn chung (variants rỗng) mà bây giờ thêm biến thể đầu tiên:
    // giữ nguyên tồn cũ vào biến thể DEFAULT (nếu tồn cũ > 0 và biến thể mới khác DEFAULT)
    if (
      variants.length === 0 &&
      (current.stockFloor1 > 0 || current.stockFloor2 > 0 || current.stockOnline > 0) &&
      hasVariantSpec
    ) {
      variants.push({
        variantKey: 'DEFAULT',
        color: '',
        colorHexes: [],
        size: '',
        variantCode: baseCode,
        barcode: baseCode,
        stockFloor1: current.stockFloor1,
        stockFloor2: current.stockFloor2,
        stockOnline: current.stockOnline,
        stock: current.stock,
      });
    }

    const targetKey = hasVariantSpec
      ? buildVariantKey(cleanColor, cleanSize)
      : variants[0]?.variantKey || 'DEFAULT';

    const newScheme = isNewSchemeProduct(product);
    let targetVariant = variants.find((v) => v.variantKey === targetKey);
    if (!targetVariant) {
      // Mã con tính lại theo đúng quy chuẩn ở bước summarizeVariants bên dưới
      const explicitCC = colorCode && cleanColor ? String(colorCode).trim().toUpperCase() : '';
      const existingSameColor = cleanColor
        ? variants.find(
            (v) =>
              v.colorCode &&
              normalizeToCompactUpperCode(String(v.color || '')) ===
                normalizeToCompactUpperCode(cleanColor)
          )
        : undefined;
      const usedCC = new Set(
        variants.map((v) => String(v.colorCode || '').toUpperCase()).filter(Boolean)
      );
      const resolvedCC =
        newScheme && cleanColor
          ? explicitCC || existingSameColor?.colorCode || suggestColorCode(cleanColor, usedCC)
          : '';
      const childCode = baseCode
        ? newScheme
          ? buildVariantSku(baseCode, resolvedCC, cleanSize)
          : generateVariantProductCode(baseCode, cleanColor, cleanSize)
        : '';
      targetVariant = {
        variantKey: targetKey,
        color: cleanColor,
        colorHexes: cleanHexes,
        size: cleanSize,
        variantCode: childCode,
        barcode: childCode,
        stockFloor1: 0,
        stockFloor2: 0,
        stockOnline: 0,
        stock: 0,
      };
      if (resolvedCC) targetVariant.colorCode = resolvedCC;
      variants.push(targetVariant);
    } else if (cleanHexes.length > 0) {
      targetVariant.colorHexes = cleanHexes;
    }

    // Nếu biến thể này có chọn màu mới, đồng bộ cho các size cùng màu trong sản phẩm
    if (cleanColor && cleanHexes.length > 0) {
      const lowerColor = cleanColor.toLowerCase();
      for (const v of variants) {
        if ((v.color || '').trim().toLowerCase() === lowerColor) {
          v.colorHexes = cleanHexes;
        }
      }
    }

    if (floor === 'FLOOR_2') {
      targetVariant.stockFloor2 = Math.max(0, targetVariant.stockFloor2 + delta);
    } else if (floor === 'ONLINE') {
      targetVariant.stockOnline = Math.max(0, (targetVariant.stockOnline || 0) + delta);
    } else {
      targetVariant.stockFloor1 = Math.max(0, targetVariant.stockFloor1 + delta);
    }
    targetVariant.stock =
      targetVariant.stockFloor1 + targetVariant.stockFloor2 + (targetVariant.stockOnline || 0);

    const summary = summarizeVariants(variants, baseCode, variantOptionsForProduct(product));
    return {
      stockFloor1: summary.stockFloor1,
      stockFloor2: summary.stockFloor2,
      stockOnline: summary.stockOnline,
      stock: summary.stock,
      variants: summary.variants,
      balanceBefore,
      balanceAfter: summary.stock,
    };
  }

  let f1 = current.stockFloor1;
  let f2 = current.stockFloor2;
  let fOnline = current.stockOnline;

  if (floor === 'FLOOR_2') {
    f2 = Math.max(0, f2 + delta);
  } else if (floor === 'ONLINE') {
    fOnline = Math.max(0, fOnline + delta);
  } else {
    f1 = Math.max(0, f1 + delta);
  }

  const stock = f1 + f2 + fOnline;

  return {
    stockFloor1: f1,
    stockFloor2: f2,
    stockOnline: fOnline,
    stock,
    variants: [],
    balanceBefore,
    balanceAfter: stock,
  };
}

/**
 * Trừ tồn kho khi bán hàng tại POS hoặc xuất đổi:
 * CHỈ trừ tại Kho Tầng 1 (stockFloor1). Hỗ trợ trừ chính xác vào biến thể (color, size).
 */
export function deductStockForSale(
  product: any,
  qty: number,
  color?: string,
  size?: string
): {
  stockFloor1: number;
  stockFloor2: number;
  stockOnline: number;
  stock: number;
  variants: IProductVariant[];
} {
  const baseCode = String(product?.code || '').trim();
  const current = getFloorStocks(product);
  const amount = Math.max(0, qty);
  const cleanColor = String(color || '').trim();
  const cleanSize = String(size || '').trim();

  if (current.variants.length > 0) {
    const variants = current.variants.map((v) => ({ ...v }));
    const targetKey = cleanColor || cleanSize ? buildVariantKey(cleanColor, cleanSize) : '';
    const matched = targetKey ? variants.find((v) => v.variantKey === targetKey) : undefined;

    if (matched) {
      matched.stockFloor1 = Math.max(0, matched.stockFloor1 - amount);
      matched.stock = matched.stockFloor1 + matched.stockFloor2 + (matched.stockOnline || 0);
    } else {
      // Nếu không chỉ định biến thể cụ thể, trừ lần lượt vào các biến thể đang còn tồn ở Tầng 1
      let remaining = amount;
      for (const v of variants) {
        if (remaining <= 0) break;
        const take = Math.min(v.stockFloor1, remaining);
        v.stockFloor1 -= take;
        v.stock = v.stockFloor1 + v.stockFloor2 + (v.stockOnline || 0);
        remaining -= take;
      }
    }

    const summary = summarizeVariants(variants, baseCode, variantOptionsForProduct(product));
    return {
      stockFloor1: summary.stockFloor1,
      stockFloor2: summary.stockFloor2,
      stockOnline: summary.stockOnline,
      stock: summary.stock,
      variants: summary.variants,
    };
  }

  const f1 = Math.max(0, current.stockFloor1 - amount);
  const f2 = current.stockFloor2;
  const fOnline = current.stockOnline;

  return {
    stockFloor1: f1,
    stockFloor2: f2,
    stockOnline: fOnline,
    stock: f1 + f2 + fOnline,
    variants: [],
  };
}

/**
 * Định dạng tên sản phẩm kèm nhãn (Màu - Size) để hiển thị trên Sổ kho / Hóa đơn.
 */
export function formatProductWithVariant(name: string, color?: string, size?: string): string {
  const base = String(name || '').trim();
  const c = String(color || '').trim();
  const s = String(size || '').trim();
  if (!c && !s) return base;
  const parts: string[] = [];
  if (c) parts.push(`Màu: ${c}`);
  if (s) parts.push(`Size: ${s}`);
  return `${base} (${parts.join(' - ')})`;
}
