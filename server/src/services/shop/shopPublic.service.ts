import {
  bannerRepo,
  brandRepo,
  categoryRepo,
  contactRequestRepo,
  newsArticleRepo,
  newsCategoryRepo,
  productRepo,
  promotionRepo,
  shopProductListingRepo,
  siteSettingsRepo,
} from '../../repositories';
import { ApiError } from '../../shared/errors';
import { withPagination } from '../../shared/pagination';
import { created, ok, ServiceResult } from '../../shared/result';
import { filterAndRankBySearch } from '../../shared/search';
import { computePromotionEffectiveState } from '../promotions';
import {
  isBannerActiveAt,
  isNewsPublishedAt,
  serializePublicShopProduct,
} from './shop.rules';

const DEFAULT_SETTINGS_SNAPSHOT = {
  key: 'DEFAULT',
  shopName: '11 Sport',
  slogan: 'Đam mê thể thao - Chất lượng hàng đầu',
  logoUrl: '',
  faviconUrl: '',
  hotline: '076.576.3456',
  email: '',
  openingHours: '08:00 - 21:30',
  announcementBar: { enabled: false, text: '', linkUrl: '' },
  copyrightText: '',
  addresses: [
    {
      name: 'Showroom 11 Sport',
      address: '24 Tố Hữu, P. Hòa Cường, TP. Đà Nẵng',
      phone: '076.576.3456',
      mapUrl: '',
    },
  ],
  socials: { facebook: '', zalo: '', tiktok: '', youtube: '', instagram: '' },
  policies: {
    aboutHtml: '',
    warrantyPolicyHtml: '',
    returnPolicyHtml: '',
    shippingPolicyHtml: '',
    privacyPolicyHtml: '',
  },
  seo: {
    defaultTitle: '11 Sport - Cửa hàng dụng cụ & thời trang thể thao',
    defaultDescription: '',
    defaultOgImage: '',
  },
};

export async function loadOrDefaultSiteSettings() {
  const doc = await siteSettingsRepo.findOne({ key: 'DEFAULT' });
  if (doc) return doc;
  return { ...DEFAULT_SETTINGS_SNAPSHOT, updatedAt: new Date() };
}

async function loadPublishedShopCatalog() {
  const [products, listings, categories, brands] = await Promise.all([
    productRepo.find({ status: 'ACTIVE' }, { createdAt: -1 }),
    shopProductListingRepo.find({ isPublished: true }),
    categoryRepo.find({ status: 'ACTIVE' }),
    brandRepo.find({ status: 'ACTIVE' }),
  ]);

  const listingByProductId = new Map(listings.map((l) => [String(l.productId), l]));
  const catById = new Map(categories.map((c) => [String(c._id), c]));
  const brandById = new Map(brands.map((b) => [String(b._id), b]));

  const items: any[] = [];
  for (const p of products) {
    const listing = listingByProductId.get(String(p._id));
    if (!listing) continue;
    const cat = catById.get(String(p.categoryId));
    const br = p.brandId ? brandById.get(String(p.brandId)) : undefined;
    const enrichedProd = {
      ...p,
      categoryName: cat?.name || p.categoryName || '',
      categoryCode: cat?.code || p.categoryCode || '',
      brandName: br?.name || p.brandName || p.brand || '',
      brandCode: br?.code || p.brandCode || '',
    };
    items.push({
      rawProduct: enrichedProd,
      listing,
      serialized: serializePublicShopProduct(enrichedProd, listing, { includeDetails: false }),
    });
  }

  return { items, categories, brands, listingByProductId };
}

async function getActiveWebPromotions(now: Date = new Date()) {
  const allPromos = await promotionRepo.find({}, { createdAt: -1 });
  return allPromos
    .filter((p: any) => {
      const chs = Array.isArray(p.channels) && p.channels.length > 0 ? p.channels : ['POS'];
      if (!chs.includes('WEB')) return false;
      return computePromotionEffectiveState(p, now).isCurrentlyActive;
    })
    .map((p: any) => ({
      _id: p._id,
      code: p.code,
      name: p.name,
      description: p.description || '',
      bannerImage: p.bannerImage || '',
      isPermanent: Boolean(p.isPermanent),
      startDate: p.startDate || null,
      endDate: p.endDate || null,
      conditionType: p.conditionType,
      conditionProductIds: p.conditionProductIds || [],
      conditionCategoryIds: p.conditionCategoryIds || [],
      minQuantity: p.minQuantity || 1,
      minOrderAmount: p.minOrderAmount || 0,
      giftItems: (p.giftItems || []).map((g: any) => ({
        productId: g.productId,
        productCode: g.productCode,
        productName: g.productName,
        unit: g.unit,
        quantity: g.quantity,
      })),
      multiplyGiftByConditionQty: Boolean(p.multiplyGiftByConditionQty),
      itemDiscountType: p.itemDiscountType,
      itemDiscountValue: p.itemDiscountValue,
      billDiscountType: p.billDiscountType,
      billDiscountValue: p.billDiscountValue,
    }));
}

export async function getShopSettings(): Promise<ServiceResult> {
  const settings = await loadOrDefaultSiteSettings();
  return ok(settings, {});
}

export async function getShopCategories(): Promise<ServiceResult> {
  const [{ items }, categories] = await Promise.all([
    loadPublishedShopCatalog(),
    categoryRepo.find({ status: 'ACTIVE' }, { name: 1 }),
  ]);

  const countByCat = new Map<string, { total: number; inStock: number }>();
  for (const it of items) {
    const cid = String(it.serialized.categoryId || '');
    const cur = countByCat.get(cid) || { total: 0, inStock: 0 };
    cur.total += 1;
    if (it.serialized.inStock) cur.inStock += 1;
    countByCat.set(cid, cur);
  }

  const data = categories
    .map((c) => {
      const counts = countByCat.get(String(c._id)) || { total: 0, inStock: 0 };
      return {
        _id: c._id,
        code: c.code,
        skuCode: (c as any).skuCode || '',
        name: c.name,
        imageUrl: (c as any).imageUrl || '',
        sortOrder: Number((c as any).sortOrder || 0),
        publishedProductCount: counts.total,
        inStockProductCount: counts.inStock,
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'));

  return ok(data, { total: data.length });
}

export async function getShopBrands(query: any): Promise<ServiceResult> {
  const categoryId = query?.categoryId ? String(query.categoryId).trim() : '';
  const [{ items }, brands] = await Promise.all([
    loadPublishedShopCatalog(),
    brandRepo.find({ status: 'ACTIVE' }, { name: 1 }),
  ]);

  const countByBrand = new Map<string, number>();
  for (const it of items) {
    if (categoryId && String(it.serialized.categoryId) !== categoryId) continue;
    const bid = String(it.serialized.brandId || '');
    if (bid) countByBrand.set(bid, (countByBrand.get(bid) || 0) + 1);
  }

  const filteredBrands = brands
    .filter((b) => {
      if (b.isSystem && (countByBrand.get(String(b._id)) || 0) === 0) return false;
      if (categoryId && !b.isSystem) {
        return Array.isArray(b.categoryIds) && b.categoryIds.map(String).includes(categoryId);
      }
      return true;
    })
    .map((b) => ({
      _id: b._id,
      code: b.code,
      name: b.name,
      logoUrl: (b as any).logoUrl || '',
      categoryIds: b.categoryIds || [],
      publishedProductCount: countByBrand.get(String(b._id)) || 0,
    }));

  return ok(filteredBrands, { total: filteredBrands.length });
}

function sortPublicProducts(list: any[], sortBy?: string): any[] {
  const s = String(sortBy || 'featured').trim().toLowerCase();
  const copy = [...list];
  if (s === 'price_asc') {
    return copy.sort((a, b) => a.effectivePrice - b.effectivePrice || a.sortOrder - b.sortOrder);
  }
  if (s === 'price_desc') {
    return copy.sort((a, b) => b.effectivePrice - a.effectivePrice || a.sortOrder - b.sortOrder);
  }
  if (s === 'best_discount') {
    return copy.sort((a, b) => b.discountPercent - a.discountPercent || b.viewCount - a.viewCount);
  }
  if (s === 'most_viewed') {
    return copy.sort((a, b) => b.viewCount - a.viewCount || b.shareCount - a.shareCount);
  }
  if (s === 'newest') {
    return copy.sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
  }
  // featured default
  return copy.sort((a, b) => {
    if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return (b.inStock ? 1 : 0) - (a.inStock ? 1 : 0);
  });
}

export async function listShopProducts(query: any): Promise<ServiceResult> {
  const {
    categoryId,
    brandId,
    brandCode,
    search,
    minPrice,
    maxPrice,
    color,
    size,
    onSale,
    inStock,
    isFeatured,
    isBestSeller,
    isNewArrival,
    tag,
    sortBy,
  } = query || {};

  const { items } = await loadPublishedShopCatalog();

  const cleanMin = minPrice !== undefined && minPrice !== '' ? Number(minPrice) : null;
  const cleanMax = maxPrice !== undefined && maxPrice !== '' ? Number(maxPrice) : null;
  const cleanColor = color ? String(color).trim().toLowerCase() : '';
  const cleanSize = size ? String(size).trim().toUpperCase() : '';
  const cleanBrandCode = brandCode ? String(brandCode).trim().toUpperCase() : '';
  const cleanTag = tag ? String(tag).trim().toLowerCase() : '';

  const filtered = items
    .filter(({ rawProduct, serialized }) => {
      if (categoryId && String(serialized.categoryId) !== String(categoryId)) return false;
      if (brandId && String(serialized.brandId) !== String(brandId)) return false;
      if (cleanBrandCode && String(serialized.brandCode || '').toUpperCase() !== cleanBrandCode) {
        return false;
      }
      if (cleanMin !== null && !isNaN(cleanMin) && serialized.effectivePrice < cleanMin) {
        return false;
      }
      if (cleanMax !== null && !isNaN(cleanMax) && serialized.effectivePrice > cleanMax) {
        return false;
      }
      if (String(onSale).toLowerCase() === 'true' && serialized.salePrice <= 0) return false;
      if (String(inStock).toLowerCase() === 'true' && !serialized.inStock) return false;
      if (String(isFeatured).toLowerCase() === 'true' && !serialized.isFeatured) return false;
      if (String(isBestSeller).toLowerCase() === 'true' && !serialized.isBestSeller) return false;
      if (String(isNewArrival).toLowerCase() === 'true' && !serialized.isNewArrival) return false;
      if (cleanTag) {
        const hasTag = (serialized.tags || []).some(
          (t: string) => String(t).trim().toLowerCase() === cleanTag
        );
        if (!hasTag) return false;
      }
      if (cleanColor) {
        const hasColor = (rawProduct.variants || []).some(
          (v: any) => String(v.color || '').trim().toLowerCase() === cleanColor
        );
        if (!hasColor) return false;
      }
      if (cleanSize) {
        const hasSize = (rawProduct.variants || []).some(
          (v: any) => String(v.size || '').trim().toUpperCase() === cleanSize
        );
        if (!hasSize) return false;
      }
      return true;
    })
    .map((x) => x.serialized);

  const searched = search
    ? filterAndRankBySearch(filtered, String(search), (p) => [
        { text: p.name, weight: 1.5 },
        { text: p.code, weight: 1.4 },
        { text: p.brandName, weight: 1.2 },
        { text: p.categoryName, weight: 1.0 },
        { text: p.shortDescription, weight: 0.8 },
        ...(p.tags || []).map((t: string) => ({ text: t, weight: 1.1 })),
      ])
    : sortPublicProducts(filtered, sortBy);

  const pagedQuery = {
    ...query,
    page: query?.page ?? '1',
    pageSize: Math.min(100, Math.max(1, Number(query?.pageSize) || 20)),
  };

  return withPagination(searched, pagedQuery, {
    summary: {
      totalPublished: items.length,
      inStockCount: items.filter((i) => i.serialized.inStock).length,
      onSaleCount: items.filter((i) => i.serialized.salePrice > 0).length,
    },
  });
}

async function resolvePublishedProductBySlugOrId(slugOrId: string) {
  const key = String(slugOrId || '').trim();
  if (!key) return null;

  let listing = await shopProductListingRepo.findOne({
    slug: key.toLowerCase(),
    isPublished: true,
  });
  let product = listing ? await productRepo.findById(String(listing.productId)) : null;

  if (!product) {
    product =
      (await productRepo.findById(key)) ||
      (await productRepo.findOne({ code: key.toUpperCase() }));
    if (product) {
      listing = await shopProductListingRepo.findOne({
        productId: String(product._id),
        isPublished: true,
      });
    }
  }

  if (!product || product.status !== 'ACTIVE' || !listing || !listing.isPublished) {
    return null;
  }

  return { product, listing };
}

export async function getShopProductDetail(slugOrId: string, query: any): Promise<ServiceResult> {
  const found = await resolvePublishedProductBySlugOrId(slugOrId);
  if (!found) {
    throw new ApiError(404, 'SHOP_PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm trên cửa hàng');
  }

  let { product, listing } = found;
  if (String(query?.incrementView).toLowerCase() === 'true') {
    const updatedListing = await shopProductListingRepo.updateById(String(listing._id), {
      viewCount: (Number(listing.viewCount) || 0) + 1,
    });
    if (updatedListing) listing = updatedListing;
  }

  const [cat, br, activePromos, catalog] = await Promise.all([
    product.categoryId ? categoryRepo.findById(String(product.categoryId)) : Promise.resolve(null),
    product.brandId ? brandRepo.findById(String(product.brandId)) : Promise.resolve(null),
    getActiveWebPromotions(),
    loadPublishedShopCatalog(),
  ]);

  const enrichedProd = {
    ...product,
    categoryName: cat?.name || product.categoryName || '',
    categoryCode: cat?.code || product.categoryCode || '',
    brandName: br?.name || product.brandName || product.brand || '',
    brandCode: br?.code || product.brandCode || '',
  };

  const detail = serializePublicShopProduct(enrichedProd, listing, { includeDetails: true });

  const applicablePromotions = activePromos.filter((pr) => {
    if (pr.conditionType === 'ALL_PRODUCTS') return true;
    if (pr.conditionType === 'BUY_PRODUCTS') {
      return pr.conditionProductIds.map(String).includes(String(product._id));
    }
    if (pr.conditionType === 'BUY_CATEGORY') {
      return pr.conditionCategoryIds.map(String).includes(String(product.categoryId));
    }
    return false;
  });

  const relatedProducts = catalog.items
    .filter(
      (it) =>
        String(it.serialized.productId) !== String(product._id) &&
        (String(it.serialized.categoryId) === String(product.categoryId) ||
          (product.brandId && String(it.serialized.brandId) === String(product.brandId)))
    )
    .slice(0, 8)
    .map((it) => it.serialized);

  return ok(
    {
      ...detail,
      activePromotions: applicablePromotions,
      relatedProducts,
    },
    {}
  );
}

export async function shareShopProduct(idOrSlug: string, _body: any): Promise<ServiceResult> {
  const found = await resolvePublishedProductBySlugOrId(idOrSlug);
  if (!found) {
    throw new ApiError(404, 'SHOP_PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm trên cửa hàng');
  }

  const nextCount = (Number(found.listing.shareCount) || 0) + 1;
  const updated = await shopProductListingRepo.updateById(String(found.listing._id), {
    shareCount: nextCount,
  });

  const serialized = serializePublicShopProduct(found.product, updated || found.listing, {
    includeDetails: true,
  });

  return ok(
    {
      productId: serialized.productId,
      slug: serialized.slug,
      shareCount: nextCount,
      openGraph: serialized.openGraph,
    },
    {}
  );
}

export async function getShopBanners(query: any): Promise<ServiceResult> {
  const position = query?.position ? String(query.position).trim().toUpperCase() : '';
  const categoryId = query?.categoryId ? String(query.categoryId).trim() : '';
  const allBanners = await bannerRepo.find({ status: 'ACTIVE' }, { sortOrder: 1, createdAt: -1 });
  const now = new Date();

  const active = allBanners.filter((b) => {
    if (!isBannerActiveAt(b, now)) return false;
    if (position && String(b.position).toUpperCase() !== position) return false;
    if (categoryId && b.targetCategoryId && String(b.targetCategoryId) !== categoryId) return false;
    return true;
  });

  return ok(active, { total: active.length });
}

export async function getShopSales(query: any): Promise<ServiceResult> {
  const [activePromos, { items }] = await Promise.all([
    getActiveWebPromotions(),
    loadPublishedShopCatalog(),
  ]);

  const saleProducts = sortPublicProducts(
    items.filter((i) => i.serialized.salePrice > 0).map((i) => i.serialized),
    'best_discount'
  );

  const pagedQuery = {
    ...query,
    page: query?.page ?? '1',
    pageSize: Math.min(100, Math.max(1, Number(query?.pageSize) || 20)),
  };

  const pagedSaleResult = withPagination(saleProducts, pagedQuery);

  return ok(
    {
      promotions: activePromos,
      saleProducts: pagedSaleResult.data,
    },
    {
      ...(pagedSaleResult.meta || {}),
      totalPromotions: activePromos.length,
    }
  );
}

export async function listShopNewsCategories(): Promise<ServiceResult> {
  const [cats, articles] = await Promise.all([
    newsCategoryRepo.find({ status: 'ACTIVE' }, { sortOrder: 1, name: 1 }),
    newsArticleRepo.find({ status: 'PUBLISHED' }),
  ]);

  const now = new Date();
  const countByCat = new Map<string, number>();
  for (const a of articles) {
    if (!isNewsPublishedAt(a, now)) continue;
    const cid = String(a.categoryId || '');
    countByCat.set(cid, (countByCat.get(cid) || 0) + 1);
  }

  const data = cats.map((c) => ({
    _id: c._id,
    name: c.name,
    slug: c.slug,
    description: c.description || '',
    articleCount: countByCat.get(String(c._id)) || 0,
  }));

  return ok(data, { total: data.length });
}

export async function listShopNews(query: any): Promise<ServiceResult> {
  const { categoryId, search, tag, isFeatured } = query || {};
  const [articles, categories] = await Promise.all([
    newsArticleRepo.find({ status: 'PUBLISHED' }, { publishedAt: -1, createdAt: -1 }),
    newsCategoryRepo.find({ status: 'ACTIVE' }),
  ]);

  const now = new Date();
  const catById = new Map(categories.map((c) => [String(c._id), c]));
  const cleanTag = tag ? String(tag).trim().toLowerCase() : '';

  const published = articles
    .filter((a) => {
      if (!isNewsPublishedAt(a, now)) return false;
      if (categoryId && String(a.categoryId) !== String(categoryId)) return false;
      if (String(isFeatured).toLowerCase() === 'true' && !a.isFeatured) return false;
      if (cleanTag) {
        const hasTag = (a.tags || []).some((t) => String(t).trim().toLowerCase() === cleanTag);
        if (!hasTag) return false;
      }
      return true;
    })
    .map((a) => {
      const cat = catById.get(String(a.categoryId));
      return {
        _id: a._id,
        title: a.title,
        slug: a.slug,
        categoryId: a.categoryId,
        categoryName: cat?.name || '',
        categorySlug: cat?.slug || '',
        thumbnail: a.thumbnail || '',
        summary: a.summary || '',
        tags: a.tags || [],
        isFeatured: Boolean(a.isFeatured),
        publishedAt: a.publishedAt || a.createdAt,
        authorName: a.authorName || '11 Sport',
        viewCount: a.viewCount || 0,
        shareCount: a.shareCount || 0,
      };
    });

  const searched = search
    ? filterAndRankBySearch(published, String(search), (a) => [
        { text: a.title, weight: 1.5 },
        { text: a.summary, weight: 1.0 },
        { text: a.categoryName, weight: 0.9 },
        ...(a.tags || []).map((t: string) => ({ text: t, weight: 1.1 })),
      ])
    : published;

  const pagedQuery = {
    ...query,
    page: query?.page ?? '1',
    pageSize: Math.min(50, Math.max(1, Number(query?.pageSize) || 12)),
  };

  return withPagination(searched, pagedQuery);
}

async function resolvePublishedNewsBySlugOrId(slugOrId: string) {
  const key = String(slugOrId || '').trim();
  if (!key) return null;
  const article =
    (await newsArticleRepo.findOne({ slug: key.toLowerCase(), status: 'PUBLISHED' })) ||
    (await newsArticleRepo.findById(key));
  if (!article || !isNewsPublishedAt(article)) return null;
  return article;
}

export async function getShopNewsDetail(slugOrId: string, query: any): Promise<ServiceResult> {
  let article = await resolvePublishedNewsBySlugOrId(slugOrId);
  if (!article) {
    throw new ApiError(404, 'NEWS_NOT_FOUND', 'Không tìm thấy bài viết');
  }

  if (String(query?.incrementView).toLowerCase() === 'true') {
    const updated = await newsArticleRepo.updateById(String(article._id), {
      viewCount: (Number(article.viewCount) || 0) + 1,
    });
    if (updated) article = updated;
  }

  const [cat, allPublished] = await Promise.all([
    newsCategoryRepo.findById(String(article.categoryId)),
    newsArticleRepo.find({ status: 'PUBLISHED' }, { publishedAt: -1 }),
  ]);

  const now = new Date();
  const relatedArticles = allPublished
    .filter(
      (a) =>
        String(a._id) !== String(article!._id) &&
        isNewsPublishedAt(a, now) &&
        String(a.categoryId) === String(article!.categoryId)
    )
    .slice(0, 4)
    .map((a) => ({
      _id: a._id,
      title: a.title,
      slug: a.slug,
      thumbnail: a.thumbnail || '',
      summary: a.summary || '',
      publishedAt: a.publishedAt || a.createdAt,
    }));

  const { authorId: _omitAuthorId, ...safeArticle } = article as any;

  return ok(
    {
      ...safeArticle,
      categoryName: cat?.name || '',
      categorySlug: cat?.slug || '',
      openGraph: {
        title: article.seoTitle || article.title,
        description: article.seoDescription || article.summary || article.title,
        image: article.thumbnail || '',
        urlSlug: `/tin-tuc/${article.slug}`,
      },
      relatedArticles,
    },
    {}
  );
}

export async function shareShopNews(idOrSlug: string, _body: any): Promise<ServiceResult> {
  const article = await resolvePublishedNewsBySlugOrId(idOrSlug);
  if (!article) {
    throw new ApiError(404, 'NEWS_NOT_FOUND', 'Không tìm thấy bài viết');
  }

  const nextCount = (Number(article.shareCount) || 0) + 1;
  await newsArticleRepo.updateById(String(article._id), { shareCount: nextCount });

  return ok(
    {
      articleId: article._id,
      slug: article.slug,
      shareCount: nextCount,
      openGraph: {
        title: article.seoTitle || article.title,
        description: article.seoDescription || article.summary || article.title,
        image: article.thumbnail || '',
        urlSlug: `/tin-tuc/${article.slug}`,
      },
    },
    {}
  );
}

export async function createShopContact(body: any): Promise<ServiceResult> {
  const fullName = String(body?.fullName || '').trim();
  const phone = String(body?.phone || '').trim();
  const email = String(body?.email || '').trim();
  const subject = String(body?.subject || '').trim();
  const message = String(body?.message || '').trim();
  const productId = String(body?.productId || '').trim();
  const sourceUrl = String(body?.sourceUrl || '').trim();

  if (!fullName || !phone || !message) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Vui lòng nhập đầy đủ Họ tên, Số điện thoại và Nội dung liên hệ',
      {
        fullName: !fullName ? 'Bắt buộc' : '',
        phone: !phone ? 'Bắt buộc' : '',
        message: !message ? 'Bắt buộc' : '',
      }
    );
  }

  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length < 8 || digits.length > 15) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Số điện thoại liên hệ không hợp lệ', {
      phone: 'Số điện thoại phải gồm 8–15 chữ số',
    });
  }

  const count = await contactRequestRepo.countDocuments({});
  const code = `LH-${String(count + 1).padStart(4, '0')}`;

  let productCode = '';
  let productName = '';
  let resolvedProductId = productId;
  if (productId) {
    const prod =
      (await productRepo.findById(productId)) ||
      (await productRepo.findOne({ code: productId.toUpperCase() }));
    if (prod) {
      resolvedProductId = String(prod._id);
      productCode = prod.code;
      productName = prod.name;
    }
  }

  const doc = await contactRequestRepo.create({
    code,
    fullName,
    phone,
    email,
    subject,
    message,
    productId: resolvedProductId,
    productCode,
    productName,
    sourceUrl,
    status: 'NEW',
  });

  return created(
    {
      _id: doc._id,
      code: doc.code,
      status: doc.status,
      createdAt: doc.createdAt,
    },
    {}
  );
}

export async function getShopHome(): Promise<ServiceResult> {
  const [settings, bannersRes, categoriesRes, catalog, activeSales, newsRes] = await Promise.all([
    loadOrDefaultSiteSettings(),
    getShopBanners({}),
    getShopCategories(),
    loadPublishedShopCatalog(),
    getActiveWebPromotions(),
    listShopNews({ page: 1, pageSize: 6 }),
  ]);

  const groupedBanners: Record<string, any[]> = {
    HOME_HERO: [],
    HOME_SUB: [],
    CATEGORY_TOP: [],
    POPUP: [],
    NEWS_BANNER: [],
  };
  for (const b of bannersRes.data || []) {
    const pos = String(b.position || 'HOME_HERO');
    if (!groupedBanners[pos]) groupedBanners[pos] = [];
    groupedBanners[pos].push(b);
  }

  const allSerialized = catalog.items.map((i) => i.serialized);
  const saleProducts = sortPublicProducts(
    allSerialized.filter((p) => p.salePrice > 0),
    'best_discount'
  ).slice(0, 12);
  const featuredProducts = sortPublicProducts(
    allSerialized.filter((p) => p.isFeatured),
    'featured'
  ).slice(0, 12);
  const newProducts = sortPublicProducts(
    allSerialized.filter((p) => p.isNewArrival || !p.isFeatured),
    'newest'
  ).slice(0, 12);

  return ok(
    {
      settings,
      banners: groupedBanners,
      featuredCategories: (categoriesRes.data || []).slice(0, 12),
      saleProducts,
      featuredProducts,
      newProducts,
      activeSales,
      latestNews: newsRes.data || [],
    },
    {}
  );
}
