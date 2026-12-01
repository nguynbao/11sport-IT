import { ApiError } from '../../shared/errors';

export const SHOP_MANAGER_ROLES = ['CEO', 'ADMIN', 'MARKETING'] as const;

export const BANNER_POSITIONS = [
  'HOME_HERO',
  'HOME_SUB',
  'CATEGORY_TOP',
  'POPUP',
  'NEWS_BANNER',
] as const;

export const CONTACT_STATUSES = ['NEW', 'PROCESSING', 'DONE', 'SPAM'] as const;

export const NEWS_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

export function assertShopManagerRole(role?: string, isFallbackUser?: boolean): void {
  if (isFallbackUser) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để sử dụng chức năng quản trị Website');
  }
  const clean = String(role || '').trim().toUpperCase();
  if (!(SHOP_MANAGER_ROLES as readonly string[]).includes(clean)) {
    throw new ApiError(
      403,
      'SHOP_CMS_FORBIDDEN',
      'Chỉ Giám đốc (CEO), Quản lý (ADMIN) hoặc Marketing mới có quyền quản trị Website Shop'
    );
  }
}

export function slugifyVietnamese(raw: string): string {
  const clean = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'item';
}

export function normalizeSlug(raw: any, fallbackSource: string): string {
  const candidate = String(raw || '').trim();
  return slugifyVietnamese(candidate || fallbackSource);
}

export function parseNonNegativeInt(
  raw: any,
  field: string,
  errorCode: string,
  label: string
): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = Math.round(Number(raw));
  if (isNaN(n) || n < 0) {
    throw new ApiError(400, errorCode, `${label} phải là số nguyên không âm`, {
      [field]: 'Không hợp lệ',
    });
  }
  return n;
}

export function parseOptionalDate(raw: any): Date | null {
  if (!raw) return null;
  const d = new Date(String(raw));
  return isNaN(d.getTime()) ? null : d;
}

export function isBannerActiveAt(banner: any, now: Date = new Date()): boolean {
  if (String(banner?.status || '').toUpperCase() !== 'ACTIVE') return false;
  const t = now.getTime();
  if (banner?.startAt) {
    const start = new Date(banner.startAt).getTime();
    if (!isNaN(start) && t < start) return false;
  }
  if (banner?.endAt) {
    const end = new Date(banner.endAt).getTime();
    if (!isNaN(end) && t > end) return false;
  }
  return true;
}

export function isNewsPublishedAt(article: any, now: Date = new Date()): boolean {
  if (String(article?.status || '').toUpperCase() !== 'PUBLISHED') return false;
  if (article?.publishedAt) {
    const pub = new Date(article.publishedAt).getTime();
    if (!isNaN(pub) && pub > now.getTime()) return false;
  }
  return true;
}

export function isListingSaleActive(listing: any, now: Date = new Date()): boolean {
  const rawSale = Math.max(0, Math.round(Number(listing?.salePrice) || 0));
  if (rawSale <= 0) return false;
  const t = now.getTime();
  if (listing?.saleStartAt) {
    const s = new Date(listing.saleStartAt).getTime();
    if (!isNaN(s) && t < s) return false;
  }
  if (listing?.saleEndAt) {
    const e = new Date(listing.saleEndAt).getTime();
    if (!isNaN(e) && t > e) return false;
  }
  return true;
}

export function getEffectiveListingSalePrice(listing: any, now: Date = new Date()): number {
  return isListingSaleActive(listing, now) ? Math.max(0, Math.round(Number(listing?.salePrice) || 0)) : 0;
}

export interface ShopVariantPriceResolution {
  sellingPrice: number;
  salePrice: number;
  effectivePrice: number;
  discountPercent: number;
}

export function resolveShopPricing(
  baseSellingPrice: number,
  listingSalePrice: number,
  variantSellingPrice?: number,
  variantSalePrice?: number
): ShopVariantPriceResolution {
  const selling = Math.max(
    0,
    Math.round(Number(variantSellingPrice && variantSellingPrice > 0 ? variantSellingPrice : baseSellingPrice) || 0)
  );
  const rawSale =
    variantSalePrice && variantSalePrice > 0
      ? Math.round(Number(variantSalePrice) || 0)
      : listingSalePrice && listingSalePrice > 0
      ? Math.round(Number(listingSalePrice) || 0)
      : 0;
  const hasValidSale = rawSale > 0 && selling > 0 && rawSale < selling;
  const effectivePrice = hasValidSale ? rawSale : selling;
  const discountPercent =
    hasValidSale && selling > 0 ? Math.round(((selling - effectivePrice) / selling) * 100) : 0;
  return {
    sellingPrice: selling,
    salePrice: hasValidSale ? effectivePrice : 0,
    effectivePrice,
    discountPercent,
  };
}

/**
 * Chuẩn hoá dữ liệu sản phẩm trả về cho Public Shop API:
 * TUYỆT ĐỐI không bao gồm costPrice, stockFloor1, stockFloor2 hoặc dữ liệu nội bộ.
 */
export function serializePublicShopProduct(
  product: any,
  listing: any,
  options: { includeDetails?: boolean } = {}
) {
  const variantsRaw: any[] = Array.isArray(product?.variants) ? product.variants : [];
  const variantConfigList: any[] = Array.isArray(listing?.variantShopConfigs)
    ? listing.variantShopConfigs
    : [];
  const configByKey = new Map<string, any>();
  for (const cfg of variantConfigList) {
    if (cfg?.variantKey) configByKey.set(String(cfg.variantKey), cfg);
    if (cfg?.variantCode) configByKey.set(String(cfg.variantCode).toUpperCase(), cfg);
  }

  const baseSelling = Math.max(0, Math.round(Number(product?.sellingPrice) || 0));
  const listingSale = getEffectiveListingSalePrice(listing);

  const publicVariants = variantsRaw.map((v) => {
    const cfg =
      configByKey.get(String(v.variantKey || '')) ||
      configByKey.get(String(v.variantCode || '').toUpperCase());
    const pricing = resolveShopPricing(baseSelling, listingSale, v.sellingPrice, cfg?.salePrice);
    const stockOnline = Math.max(0, Math.round(Number(v.stockOnline) || 0));
    return {
      variantKey: v.variantKey,
      variantCode: v.variantCode || product.code,
      color: v.color || '',
      colorCode: v.colorCode || '',
      colorHexes: Array.isArray(v.colorHexes) ? v.colorHexes : [],
      size: v.size || '',
      sellingPrice: pricing.sellingPrice,
      salePrice: pricing.salePrice,
      effectivePrice: pricing.effectivePrice,
      discountPercent: pricing.discountPercent,
      stockOnline,
      inStock: stockOnline > 0,
      imageUrl: cfg?.imageUrl || '',
    };
  });

  const stockOnline =
    publicVariants.length > 0
      ? publicVariants.reduce((sum, v) => sum + v.stockOnline, 0)
      : Math.max(0, Math.round(Number(product?.stockOnline) || 0));

  const basePricing = resolveShopPricing(baseSelling, listingSale);

  // Tập hợp danh sách màu sắc & size duy nhất để phục vụ bộ lọc FE
  const colorMap = new Map<string, { color: string; colorHexes: string[] }>();
  const sizeSet = new Set<string>();
  for (const pv of publicVariants) {
    if (pv.color && !colorMap.has(pv.color.toLowerCase())) {
      colorMap.set(pv.color.toLowerCase(), {
        color: pv.color,
        colorHexes: pv.colorHexes,
      });
    }
    if (pv.size) sizeSet.add(pv.size);
  }

  const galleryImages = Array.isArray(listing?.galleryImages)
    ? [...listing.galleryImages].sort((a, b) => (Number(a?.sortOrder) || 0) - (Number(b?.sortOrder) || 0))
    : [];

  const slug = String(listing?.slug || slugifyVietnamese(`${product?.name || ''}-${product?.code || ''}`));

  const baseResult: Record<string, any> = {
    productId: String(product._id),
    code: product.code,
    slug,
    name: product.name,
    categoryId: String(product.categoryId || ''),
    categoryCode: product.categoryCode || '',
    categoryName: product.categoryName || '',
    brandId: String(product.brandId || ''),
    brandCode: product.brandCode || '',
    brandName: product.brandName || product.brand || '',
    versionName: product.versionName || '',
    unit: product.unit || 'Cái',
    thumbnail: listing?.thumbnail || galleryImages[0]?.url || '',
    galleryImages,
    videoUrl: listing?.videoUrl || '',
    badgeText: listing?.badgeText || '',
    shortDescription: listing?.shortDescription || '',
    sellingPrice: basePricing.sellingPrice,
    salePrice: basePricing.salePrice,
    effectivePrice: basePricing.effectivePrice,
    discountPercent: basePricing.discountPercent,
    saleStartAt: listing?.saleStartAt || null,
    saleEndAt: listing?.saleEndAt || null,
    stockOnline,
    inStock: stockOnline > 0,
    isFeatured: Boolean(listing?.isFeatured),
    isBestSeller: Boolean(listing?.isBestSeller),
    isNewArrival: Boolean(listing?.isNewArrival),
    sortOrder: Number(listing?.sortOrder) || 0,
    tags: Array.isArray(listing?.tags) ? listing.tags : [],
    colors: Array.from(colorMap.values()),
    sizes: Array.from(sizeSet),
    viewCount: Math.max(0, Number(listing?.viewCount) || 0),
    shareCount: Math.max(0, Number(listing?.shareCount) || 0),
    updatedAt: listing?.updatedAt || product?.updatedAt,
  };

  if (options.includeDetails) {
    baseResult.descriptionHtml = listing?.descriptionHtml || '';
    baseResult.warrantyInfo = listing?.warrantyInfo || '';
    baseResult.specs = Array.isArray(listing?.specs) ? listing.specs : [];
    baseResult.variants = publicVariants;
    baseResult.seoTitle = listing?.seoTitle || product.name;
    baseResult.seoDescription =
      listing?.seoDescription || listing?.shortDescription || product.name;
    baseResult.seoKeywords = listing?.seoKeywords || '';
    baseResult.openGraph = {
      title: listing?.seoTitle || product.name,
      description: listing?.seoDescription || listing?.shortDescription || product.name,
      image: listing?.thumbnail || galleryImages[0]?.url || '',
      urlSlug: `/san-pham/${slug}`,
    };
  }

  return baseResult;
}
