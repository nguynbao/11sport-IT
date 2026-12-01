import {
  bannerRepo,
  brandRepo,
  categoryRepo,
  contactRequestRepo,
  newsArticleRepo,
  newsCategoryRepo,
  productRepo,
  shopProductListingRepo,
  siteSettingsRepo,
} from '../../repositories';
import { ApiError } from '../../shared/errors';
import { ServiceContext } from '../../shared/http';
import { withPagination } from '../../shared/pagination';
import { created, ok, ServiceResult } from '../../shared/result';
import { filterAndRankBySearch } from '../../shared/search';
import { getFloorStocks } from '../inventory';
import {
  assertShopManagerRole,
  BANNER_POSITIONS,
  CONTACT_STATUSES,
  getEffectiveListingSalePrice,
  isListingSaleActive,
  NEWS_STATUSES,
  normalizeSlug,
  parseNonNegativeInt,
  parseOptionalDate,
  resolveShopPricing,
  slugifyVietnamese,
} from './shop.rules';
import { loadOrDefaultSiteSettings } from './shopPublic.service';

async function ensureUniqueProductSlug(slug: string, excludeProductId?: string): Promise<string> {
  const clean = normalizeSlug(slug, 'san-pham');
  const conflict = await shopProductListingRepo.findOne({ slug: clean });
  if (conflict && String(conflict.productId) !== String(excludeProductId || '')) {
    throw new ApiError(409, 'DUPLICATE_SLUG', `Đường dẫn "${clean}" đã được sử dụng cho sản phẩm khác`, {
      slug: 'Đã tồn tại',
    });
  }
  return clean;
}

async function generateAutoUniqueProductSlug(product: any): Promise<string> {
  const base = slugifyVietnamese(`${product.name || ''}-${product.code || ''}`);
  let candidate = base;
  let seq = 2;
  while (true) {
    const conflict = await shopProductListingRepo.findOne({ slug: candidate });
    if (!conflict || String(conflict.productId) === String(product._id)) return candidate;
    candidate = `${base}-${seq++}`;
  }
}

export async function listCmsShopProducts(ctx: ServiceContext, query: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const {
    search,
    categoryId,
    brandId,
    publishStatus = 'ALL',
    onlineStockStatus = 'ALL',
    onSale,
  } = query || {};

  const [products, listings, categories, brands] = await Promise.all([
    productRepo.find({}, { createdAt: -1 }),
    shopProductListingRepo.find({}),
    categoryRepo.find({}),
    brandRepo.find({}),
  ]);

  const listingByPid = new Map(listings.map((l) => [String(l.productId), l]));
  const catById = new Map(categories.map((c) => [String(c._id), c]));
  const brandById = new Map(brands.map((b) => [String(b._id), b]));

  const merged = products.map((p) => {
    const listing = listingByPid.get(String(p._id));
    const floors = getFloorStocks(p);
    const cat = catById.get(String(p.categoryId));
    const br = p.brandId ? brandById.get(String(p.brandId)) : undefined;
    const activeSale = getEffectiveListingSalePrice(listing);
    const pricing = resolveShopPricing(p.sellingPrice, activeSale);

    return {
      productId: String(p._id),
      code: p.code,
      name: p.name,
      status: p.status,
      categoryId: String(p.categoryId || ''),
      categoryName: cat?.name || p.categoryName || '',
      brandId: String(p.brandId || ''),
      brandName: br?.name || p.brandName || p.brand || '',
      unit: p.unit || 'Cái',
      sellingPrice: p.sellingPrice,
      stockFloor1: floors.stockFloor1,
      stockFloor2: floors.stockFloor2,
      stockOnline: floors.stockOnline,
      stock: floors.stock,
      variantCount: floors.variants.length,
      hasListing: Boolean(listing),
      isPublished: Boolean(listing?.isPublished),
      slug: listing?.slug || slugifyVietnamese(`${p.name}-${p.code}`),
      thumbnail: listing?.thumbnail || '',
      badgeText: listing?.badgeText || '',
      configuredSalePrice: Number(listing?.salePrice || 0),
      saleStartAt: listing?.saleStartAt || null,
      saleEndAt: listing?.saleEndAt || null,
      isSaleCurrentlyActive: isListingSaleActive(listing),
      salePrice: pricing.salePrice,
      effectivePrice: pricing.effectivePrice,
      discountPercent: pricing.discountPercent,
      isFeatured: Boolean(listing?.isFeatured),
      isBestSeller: Boolean(listing?.isBestSeller),
      isNewArrival: Boolean(listing?.isNewArrival),
      viewCount: Number(listing?.viewCount || 0),
      shareCount: Number(listing?.shareCount || 0),
      listingUpdatedAt: listing?.updatedAt || null,
    };
  });

  const pubFilter = String(publishStatus).toUpperCase();
  const stockFilter = String(onlineStockStatus).toUpperCase();

  const filtered = merged.filter((row) => {
    if (categoryId && row.categoryId !== String(categoryId)) return false;
    if (brandId && row.brandId !== String(brandId)) return false;
    if (pubFilter === 'PUBLISHED' && !row.isPublished) return false;
    if (pubFilter === 'UNPUBLISHED' && row.isPublished) return false;
    if (stockFilter === 'IN_STOCK' && row.stockOnline <= 0) return false;
    if (stockFilter === 'OUT_OF_STOCK' && row.stockOnline > 0) return false;
    if (stockFilter === 'HAS_ONLINE_NO_LISTING' && !(row.stockOnline > 0 && !row.isPublished)) {
      return false;
    }
    if (String(onSale).toLowerCase() === 'true' && row.salePrice <= 0) return false;
    return true;
  });

  const searched = search
    ? filterAndRankBySearch(filtered, String(search), (r) => [
        { text: r.name, weight: 1.5 },
        { text: r.code, weight: 1.5 },
        { text: r.brandName, weight: 1.1 },
        { text: r.categoryName, weight: 1.0 },
        { text: r.slug, weight: 0.8 },
      ])
    : filtered;

  return withPagination(searched, query, {
    summary: {
      totalProducts: merged.length,
      publishedCount: merged.filter((m) => m.isPublished).length,
      unpublishedCount: merged.filter((m) => !m.isPublished).length,
      onlineInStockCount: merged.filter((m) => m.stockOnline > 0).length,
      hasOnlineNotPublishedCount: merged.filter((m) => m.stockOnline > 0 && !m.isPublished).length,
    },
  });
}

export async function getCmsShopProduct(
  ctx: ServiceContext,
  productId: string
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const product =
    (await productRepo.findById(productId)) ||
    (await productRepo.findOne({ code: String(productId).toUpperCase() }));
  if (!product) {
    throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm');
  }

  const listing = await shopProductListingRepo.findOne({ productId: String(product._id) });
  const floors = getFloorStocks(product);

  return ok(
    {
      product: {
        ...product,
        variants: floors.variants,
        stockFloor1: floors.stockFloor1,
        stockFloor2: floors.stockFloor2,
        stockOnline: floors.stockOnline,
        stock: floors.stock,
      },
      listing: listing || {
        productId: String(product._id),
        isPublished: false,
        slug: slugifyVietnamese(`${product.name}-${product.code}`),
        thumbnail: '',
        galleryImages: [],
        videoUrl: '',
        badgeText: '',
        warrantyInfo: '',
        shortDescription: '',
        descriptionHtml: '',
        specs: [],
        salePrice: 0,
        saleStartAt: null,
        saleEndAt: null,
        variantShopConfigs: [],
        isFeatured: false,
        isBestSeller: false,
        isNewArrival: false,
        sortOrder: 0,
        tags: [],
        seoTitle: product.name,
        seoDescription: '',
        seoKeywords: '',
        viewCount: 0,
        shareCount: 0,
      },
    },
    {}
  );
}

export async function upsertCmsShopProduct(
  ctx: ServiceContext,
  productId: string,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const product = await productRepo.findById(productId);
  if (!product) {
    throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm');
  }

  const existing = await shopProductListingRepo.findOne({ productId: String(product._id) });
  const rawSlug =
    body?.slug !== undefined
      ? String(body.slug || '').trim()
      : existing?.slug || `${product.name}-${product.code}`;
  const slug = body?.slug !== undefined
    ? await ensureUniqueProductSlug(rawSlug, String(product._id))
    : existing?.slug || (await generateAutoUniqueProductSlug(product));

  const salePrice =
    body?.salePrice !== undefined
      ? parseNonNegativeInt(body.salePrice, 'salePrice', 'INVALID_SALE_PRICE', 'Giá khuyến mãi')
      : existing?.salePrice || 0;

  const galleryImages = Array.isArray(body?.galleryImages)
    ? body.galleryImages
        .filter((g: any) => g && String(g.url || '').trim())
        .map((g: any, idx: number) => ({
          url: String(g.url).trim(),
          alt: String(g.alt || '').trim(),
          color: String(g.color || '').trim(),
          sortOrder: g.sortOrder !== undefined ? Number(g.sortOrder) || 0 : idx,
        }))
    : existing?.galleryImages || [];

  const specs = Array.isArray(body?.specs)
    ? body.specs
        .filter((s: any) => s && String(s.label || '').trim() && String(s.value || '').trim())
        .map((s: any) => ({
          label: String(s.label).trim(),
          value: String(s.value).trim(),
        }))
    : existing?.specs || [];

  const variantShopConfigs = Array.isArray(body?.variantShopConfigs)
    ? body.variantShopConfigs
        .filter((c: any) => c && (c.variantKey || c.variantCode))
        .map((c: any) => ({
          variantKey: String(c.variantKey || '').trim(),
          variantCode: String(c.variantCode || '').trim().toUpperCase(),
          ...(c.salePrice !== undefined && c.salePrice !== null && c.salePrice !== ''
            ? {
                salePrice: parseNonNegativeInt(
                  c.salePrice,
                  'variantShopConfigs.salePrice',
                  'INVALID_SALE_PRICE',
                  'Giá sale biến thể'
                ),
              }
            : {}),
          imageUrl: String(c.imageUrl || '').trim(),
        }))
    : existing?.variantShopConfigs || [];

  const tags: string[] = Array.isArray(body?.tags)
    ? Array.from(
        new Set<string>(body.tags.map((t: any) => String(t || '').trim()).filter(Boolean))
      )
    : existing?.tags || [];

  const payload = {
    productId: String(product._id),
    isPublished: body?.isPublished !== undefined ? Boolean(body.isPublished) : Boolean(existing?.isPublished),
    slug,
    thumbnail:
      body?.thumbnail !== undefined
        ? String(body.thumbnail || '').trim()
        : existing?.thumbnail || galleryImages[0]?.url || '',
    galleryImages,
    videoUrl:
      body?.videoUrl !== undefined ? String(body.videoUrl || '').trim() : existing?.videoUrl || '',
    badgeText:
      body?.badgeText !== undefined ? String(body.badgeText || '').trim() : existing?.badgeText || '',
    warrantyInfo:
      body?.warrantyInfo !== undefined
        ? String(body.warrantyInfo || '').trim()
        : existing?.warrantyInfo || '',
    shortDescription:
      body?.shortDescription !== undefined
        ? String(body.shortDescription || '').trim()
        : existing?.shortDescription || '',
    descriptionHtml:
      body?.descriptionHtml !== undefined
        ? String(body.descriptionHtml || '')
        : existing?.descriptionHtml || '',
    specs,
    salePrice,
    saleStartAt:
      body?.saleStartAt !== undefined
        ? parseOptionalDate(body.saleStartAt)
        : existing?.saleStartAt || null,
    saleEndAt:
      body?.saleEndAt !== undefined
        ? parseOptionalDate(body.saleEndAt)
        : existing?.saleEndAt || null,
    variantShopConfigs,
    isFeatured: body?.isFeatured !== undefined ? Boolean(body.isFeatured) : Boolean(existing?.isFeatured),
    isBestSeller: body?.isBestSeller !== undefined ? Boolean(body.isBestSeller) : Boolean(existing?.isBestSeller),
    isNewArrival: body?.isNewArrival !== undefined ? Boolean(body.isNewArrival) : Boolean(existing?.isNewArrival),
    sortOrder:
      body?.sortOrder !== undefined ? Math.round(Number(body.sortOrder) || 0) : existing?.sortOrder || 0,
    tags,
    seoTitle:
      body?.seoTitle !== undefined ? String(body.seoTitle || '').trim() : existing?.seoTitle || '',
    seoDescription:
      body?.seoDescription !== undefined
        ? String(body.seoDescription || '').trim()
        : existing?.seoDescription || '',
    seoKeywords:
      body?.seoKeywords !== undefined
        ? String(body.seoKeywords || '').trim()
        : existing?.seoKeywords || '',
    updatedBy: ctx.user?.userId || '',
    updatedByName: ctx.user?.fullName || '',
  };

  const saved = existing
    ? await shopProductListingRepo.updateById(String(existing._id), payload)
    : await shopProductListingRepo.create(payload);

  return ok(saved, {});
}

export async function togglePublishCmsShopProduct(
  ctx: ServiceContext,
  productId: string,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const product = await productRepo.findById(productId);
  if (!product) {
    throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm');
  }

  const isPublished = Boolean(body?.isPublished);
  const existing = await shopProductListingRepo.findOne({ productId: String(product._id) });

  if (existing) {
    const updated = await shopProductListingRepo.updateById(String(existing._id), {
      isPublished,
      updatedBy: ctx.user?.userId || '',
      updatedByName: ctx.user?.fullName || '',
    });
    return ok(updated, {});
  }

  const slug = await generateAutoUniqueProductSlug(product);
  const createdListing = await shopProductListingRepo.create({
    productId: String(product._id),
    isPublished,
    slug,
    updatedBy: ctx.user?.userId || '',
    updatedByName: ctx.user?.fullName || '',
  });
  return ok(createdListing, {});
}

// --- Banner CRUD ---

export async function listCmsBanners(ctx: ServiceContext, query: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const { position, status, search } = query || {};
  const all = await bannerRepo.find({}, { sortOrder: 1, createdAt: -1 });

  const filtered = all.filter((b) => {
    if (position && String(b.position).toUpperCase() !== String(position).toUpperCase()) {
      return false;
    }
    if (status && String(b.status).toUpperCase() !== String(status).toUpperCase()) {
      return false;
    }
    return true;
  });

  const searched = search
    ? filterAndRankBySearch(filtered, String(search), (b) => [
        { text: b.title, weight: 1.5 },
        { text: b.subtitle, weight: 1.0 },
        { text: b.position, weight: 0.8 },
      ])
    : filtered;

  return withPagination(searched, query);
}

export async function createCmsBanner(ctx: ServiceContext, body: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const title = String(body?.title || '').trim();
  const imageUrl = String(body?.imageUrl || '').trim();
  const position = String(body?.position || 'HOME_HERO').trim().toUpperCase();

  if (!title || !imageUrl) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Vui lòng nhập Tiêu đề và URL ảnh Banner', {
      title: !title ? 'Bắt buộc' : '',
      imageUrl: !imageUrl ? 'Bắt buộc' : '',
    });
  }
  if (!(BANNER_POSITIONS as readonly string[]).includes(position)) {
    throw new ApiError(400, 'INVALID_BANNER_POSITION', 'Vị trí banner không hợp lệ', {
      position: 'Không hợp lệ',
    });
  }

  const status = String(body?.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  const doc = await bannerRepo.create({
    title,
    subtitle: String(body?.subtitle || '').trim(),
    position: position as any,
    targetCategoryId: String(body?.targetCategoryId || '').trim(),
    imageUrl,
    mobileImageUrl: String(body?.mobileImageUrl || '').trim(),
    linkUrl: String(body?.linkUrl || '').trim(),
    linkText: String(body?.linkText || '').trim(),
    openInNewTab: Boolean(body?.openInNewTab),
    sortOrder: Math.round(Number(body?.sortOrder) || 0),
    status,
    startAt: parseOptionalDate(body?.startAt),
    endAt: parseOptionalDate(body?.endAt),
    createdBy: ctx.user?.userId || '',
    createdByName: ctx.user?.fullName || '',
  });

  return created(doc, {});
}

export async function updateCmsBanner(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const existing = await bannerRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'BANNER_NOT_FOUND', 'Không tìm thấy banner');
  }

  const patch: Record<string, any> = {};
  if (body?.title !== undefined) {
    const t = String(body.title || '').trim();
    if (!t) throw new ApiError(400, 'VALIDATION_ERROR', 'Tiêu đề banner không được để trống');
    patch.title = t;
  }
  if (body?.subtitle !== undefined) patch.subtitle = String(body.subtitle || '').trim();
  if (body?.position !== undefined) {
    const pos = String(body.position || '').trim().toUpperCase();
    if (!(BANNER_POSITIONS as readonly string[]).includes(pos)) {
      throw new ApiError(400, 'INVALID_BANNER_POSITION', 'Vị trí banner không hợp lệ');
    }
    patch.position = pos;
  }
  if (body?.targetCategoryId !== undefined) {
    patch.targetCategoryId = String(body.targetCategoryId || '').trim();
  }
  if (body?.imageUrl !== undefined) {
    const img = String(body.imageUrl || '').trim();
    if (!img) throw new ApiError(400, 'VALIDATION_ERROR', 'URL ảnh banner không được để trống');
    patch.imageUrl = img;
  }
  if (body?.mobileImageUrl !== undefined) patch.mobileImageUrl = String(body.mobileImageUrl || '').trim();
  if (body?.linkUrl !== undefined) patch.linkUrl = String(body.linkUrl || '').trim();
  if (body?.linkText !== undefined) patch.linkText = String(body.linkText || '').trim();
  if (body?.openInNewTab !== undefined) patch.openInNewTab = Boolean(body.openInNewTab);
  if (body?.sortOrder !== undefined) patch.sortOrder = Math.round(Number(body.sortOrder) || 0);
  if (body?.status !== undefined) {
    patch.status = String(body.status).toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  }
  if (body?.startAt !== undefined) patch.startAt = parseOptionalDate(body.startAt);
  if (body?.endAt !== undefined) patch.endAt = parseOptionalDate(body.endAt);

  const updated = await bannerRepo.updateById(id, patch);
  return ok(updated, {});
}

export async function reorderCmsBanners(ctx: ServiceContext, body: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const items = Array.isArray(body?.items) ? body.items : [];
  const updated: any[] = [];
  for (const item of items) {
    if (!item?.id) continue;
    const doc = await bannerRepo.updateById(String(item.id), {
      sortOrder: Math.round(Number(item.sortOrder) || 0),
    });
    if (doc) updated.push(doc);
  }
  return ok({ updatedCount: updated.length, items: updated }, {});
}

export async function deleteCmsBanner(ctx: ServiceContext, id: string): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await bannerRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'BANNER_NOT_FOUND', 'Không tìm thấy banner');
  }
  await bannerRepo.deleteById(id);
  return ok({ deleted: true, _id: id }, {});
}

// --- News Categories & Articles CRUD ---

export async function listCmsNewsCategories(ctx: ServiceContext): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const [cats, articles] = await Promise.all([
    newsCategoryRepo.find({}, { sortOrder: 1, name: 1 }),
    newsArticleRepo.find({}),
  ]);
  const countMap = new Map<string, number>();
  for (const a of articles) {
    const cid = String(a.categoryId || '');
    countMap.set(cid, (countMap.get(cid) || 0) + 1);
  }
  const data = cats.map((c) => ({
    ...c,
    articleCount: countMap.get(String(c._id)) || 0,
  }));
  return ok(data, { total: data.length });
}

export async function createCmsNewsCategory(
  ctx: ServiceContext,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const name = String(body?.name || '').trim();
  if (!name) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Tên danh mục tin tức là bắt buộc', {
      name: 'Bắt buộc',
    });
  }
  const slug = normalizeSlug(body?.slug, name);
  const dup = await newsCategoryRepo.findOne({ slug });
  if (dup) {
    throw new ApiError(409, 'DUPLICATE_SLUG', `Slug "${slug}" đã tồn tại`, { slug: 'Trùng' });
  }
  const doc = await newsCategoryRepo.create({
    name,
    slug,
    description: String(body?.description || '').trim(),
    sortOrder: Math.round(Number(body?.sortOrder) || 0),
    status: String(body?.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  });
  return created(doc, {});
}

export async function updateCmsNewsCategory(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await newsCategoryRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'NEWS_CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục tin tức');
  }
  const patch: Record<string, any> = {};
  if (body?.name !== undefined) {
    const name = String(body.name || '').trim();
    if (!name) throw new ApiError(400, 'VALIDATION_ERROR', 'Tên danh mục không được để trống');
    patch.name = name;
  }
  if (body?.slug !== undefined) {
    const slug = normalizeSlug(body.slug, patch.name || existing.name);
    const dup = await newsCategoryRepo.findOne({ slug });
    if (dup && String(dup._id) !== String(id)) {
      throw new ApiError(409, 'DUPLICATE_SLUG', `Slug "${slug}" đã tồn tại`);
    }
    patch.slug = slug;
  }
  if (body?.description !== undefined) patch.description = String(body.description || '').trim();
  if (body?.sortOrder !== undefined) patch.sortOrder = Math.round(Number(body.sortOrder) || 0);
  if (body?.status !== undefined) {
    patch.status = String(body.status).toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  }
  const updated = await newsCategoryRepo.updateById(id, patch);
  return ok(updated, {});
}

export async function deleteCmsNewsCategory(
  ctx: ServiceContext,
  id: string
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await newsCategoryRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'NEWS_CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục tin tức');
  }
  const articleCount = await newsArticleRepo.countDocuments({ categoryId: String(id) });
  if (articleCount > 0) {
    throw new ApiError(
      409,
      'NEWS_CATEGORY_HAS_ARTICLES',
      'Không thể xóa danh mục đang có bài viết; chỉ được chuyển sang INACTIVE'
    );
  }
  await newsCategoryRepo.deleteById(id);
  return ok({ deleted: true, _id: id }, {});
}

export async function listCmsNews(ctx: ServiceContext, query: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const { categoryId, status, search, isFeatured } = query || {};
  const [articles, categories] = await Promise.all([
    newsArticleRepo.find({}, { createdAt: -1 }),
    newsCategoryRepo.find({}),
  ]);
  const catById = new Map(categories.map((c) => [String(c._id), c]));

  const mapped = articles
    .filter((a) => {
      if (categoryId && String(a.categoryId) !== String(categoryId)) return false;
      if (status && String(a.status).toUpperCase() !== String(status).toUpperCase()) return false;
      if (String(isFeatured).toLowerCase() === 'true' && !a.isFeatured) return false;
      return true;
    })
    .map((a) => ({
      ...a,
      categoryName: catById.get(String(a.categoryId))?.name || '',
    }));

  const searched = search
    ? filterAndRankBySearch(mapped, String(search), (a) => [
        { text: a.title, weight: 1.5 },
        { text: a.summary, weight: 1.0 },
        { text: a.categoryName, weight: 0.9 },
      ])
    : mapped;

  return withPagination(searched, query);
}

export async function getCmsNewsById(ctx: ServiceContext, id: string): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const article = await newsArticleRepo.findById(id);
  if (!article) {
    throw new ApiError(404, 'NEWS_NOT_FOUND', 'Không tìm thấy bài viết');
  }
  return ok(article, {});
}

export async function createCmsNews(ctx: ServiceContext, body: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const title = String(body?.title || '').trim();
  const categoryId = String(body?.categoryId || '').trim();
  const contentHtml = String(body?.contentHtml || '');

  if (!title || !categoryId || !contentHtml.trim()) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Vui lòng nhập Tiêu đề, Danh mục và Nội dung bài viết',
      {
        title: !title ? 'Bắt buộc' : '',
        categoryId: !categoryId ? 'Bắt buộc' : '',
        contentHtml: !contentHtml.trim() ? 'Bắt buộc' : '',
      }
    );
  }

  const cat = await newsCategoryRepo.findById(categoryId);
  if (!cat) {
    throw new ApiError(404, 'NEWS_CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục tin tức');
  }

  let slug = normalizeSlug(body?.slug, title);
  const dup = await newsArticleRepo.findOne({ slug });
  if (dup) {
    if (body?.slug) {
      throw new ApiError(409, 'DUPLICATE_SLUG', `Slug "${slug}" đã tồn tại`);
    }
    slug = `${slug}-${Date.now().toString(36)}`;
  }

  const statusRaw = String(body?.status || 'DRAFT').trim().toUpperCase();
  const status = (NEWS_STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : 'DRAFT';
  const publishedAt =
    status === 'PUBLISHED' ? parseOptionalDate(body?.publishedAt) || new Date() : parseOptionalDate(body?.publishedAt);

  const doc = await newsArticleRepo.create({
    title,
    slug,
    categoryId: String(cat._id),
    thumbnail: String(body?.thumbnail || '').trim(),
    summary: String(body?.summary || '').trim(),
    contentHtml,
    tags: Array.isArray(body?.tags)
      ? Array.from(
          new Set<string>(body.tags.map((t: any) => String(t || '').trim()).filter(Boolean))
        )
      : [],
    isFeatured: Boolean(body?.isFeatured),
    status: status as any,
    publishedAt,
    authorId: ctx.user?.userId || '',
    authorName: ctx.user?.fullName || '11 Sport',
    seoTitle: String(body?.seoTitle || '').trim(),
    seoDescription: String(body?.seoDescription || '').trim(),
  });

  return created(doc, {});
}

export async function updateCmsNews(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await newsArticleRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'NEWS_NOT_FOUND', 'Không tìm thấy bài viết');
  }

  const patch: Record<string, any> = {};
  if (body?.title !== undefined) {
    const title = String(body.title || '').trim();
    if (!title) throw new ApiError(400, 'VALIDATION_ERROR', 'Tiêu đề bài viết không được để trống');
    patch.title = title;
  }
  if (body?.slug !== undefined) {
    const slug = normalizeSlug(body.slug, patch.title || existing.title);
    const dup = await newsArticleRepo.findOne({ slug });
    if (dup && String(dup._id) !== String(id)) {
      throw new ApiError(409, 'DUPLICATE_SLUG', `Slug "${slug}" đã tồn tại`);
    }
    patch.slug = slug;
  }
  if (body?.categoryId !== undefined) {
    const cat = await newsCategoryRepo.findById(String(body.categoryId));
    if (!cat) throw new ApiError(404, 'NEWS_CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục tin tức');
    patch.categoryId = String(cat._id);
  }
  if (body?.thumbnail !== undefined) patch.thumbnail = String(body.thumbnail || '').trim();
  if (body?.summary !== undefined) patch.summary = String(body.summary || '').trim();
  if (body?.contentHtml !== undefined) patch.contentHtml = String(body.contentHtml || '');
  if (Array.isArray(body?.tags)) {
    patch.tags = Array.from(
      new Set<string>(body.tags.map((t: any) => String(t || '').trim()).filter(Boolean))
    );
  }
  if (body?.isFeatured !== undefined) patch.isFeatured = Boolean(body.isFeatured);
  if (body?.status !== undefined) {
    const st = String(body.status).trim().toUpperCase();
    if (!(NEWS_STATUSES as readonly string[]).includes(st)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Trạng thái bài viết không hợp lệ');
    }
    patch.status = st;
    if (st === 'PUBLISHED' && !existing.publishedAt && body?.publishedAt === undefined) {
      patch.publishedAt = new Date();
    }
  }
  if (body?.publishedAt !== undefined) patch.publishedAt = parseOptionalDate(body.publishedAt);
  if (body?.seoTitle !== undefined) patch.seoTitle = String(body.seoTitle || '').trim();
  if (body?.seoDescription !== undefined) {
    patch.seoDescription = String(body.seoDescription || '').trim();
  }

  const updated = await newsArticleRepo.updateById(id, patch);
  return ok(updated, {});
}

export async function deleteCmsNews(ctx: ServiceContext, id: string): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await newsArticleRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'NEWS_NOT_FOUND', 'Không tìm thấy bài viết');
  }
  await newsArticleRepo.deleteById(id);
  return ok({ deleted: true, _id: id }, {});
}

// --- Contacts CRUD ---

export async function listCmsContacts(ctx: ServiceContext, query: any): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const { status, search } = query || {};
  const all = await contactRequestRepo.find({}, { createdAt: -1 });

  const filtered = all.filter((c) => {
    if (status && String(c.status).toUpperCase() !== String(status).toUpperCase()) return false;
    return true;
  });

  const searched = search
    ? filterAndRankBySearch(filtered, String(search), (c) => [
        { text: c.code, weight: 1.5 },
        { text: c.fullName, weight: 1.3 },
        { text: c.phone, weight: 1.4 },
        { text: c.email, weight: 1.0 },
        { text: c.subject, weight: 1.1 },
        { text: c.message, weight: 0.9 },
      ])
    : filtered;

  return withPagination(searched, query, {
    summary: {
      total: all.length,
      newCount: all.filter((c) => c.status === 'NEW').length,
      processingCount: all.filter((c) => c.status === 'PROCESSING').length,
      doneCount: all.filter((c) => c.status === 'DONE').length,
      spamCount: all.filter((c) => c.status === 'SPAM').length,
    },
  });
}

export async function updateCmsContact(
  ctx: ServiceContext,
  id: string,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await contactRequestRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'CONTACT_NOT_FOUND', 'Không tìm thấy yêu cầu liên hệ');
  }

  const patch: Record<string, any> = {
    handledBy: ctx.user?.userId || '',
    handledByName: ctx.user?.fullName || '',
    handledAt: new Date(),
  };

  if (body?.status !== undefined) {
    const st = String(body.status).trim().toUpperCase();
    if (!(CONTACT_STATUSES as readonly string[]).includes(st)) {
      throw new ApiError(400, 'INVALID_CONTACT_STATUS', 'Trạng thái liên hệ không hợp lệ');
    }
    patch.status = st;
  }
  if (body?.staffNote !== undefined) {
    patch.staffNote = String(body.staffNote || '').trim();
  }

  const updated = await contactRequestRepo.updateById(id, patch);
  return ok(updated, {});
}

export async function deleteCmsContact(ctx: ServiceContext, id: string): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const existing = await contactRequestRepo.findById(id);
  if (!existing) {
    throw new ApiError(404, 'CONTACT_NOT_FOUND', 'Không tìm thấy yêu cầu liên hệ');
  }
  await contactRequestRepo.deleteById(id);
  return ok({ deleted: true, _id: id }, {});
}

// --- Site Settings ---

export async function getCmsSiteSettings(ctx: ServiceContext): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);
  const settings = await loadOrDefaultSiteSettings();
  return ok(settings, {});
}

export async function updateCmsSiteSettings(
  ctx: ServiceContext,
  body: any
): Promise<ServiceResult> {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const current = await loadOrDefaultSiteSettings();
  const existingDoc = await siteSettingsRepo.findOne({ key: 'DEFAULT' });

  const addresses = Array.isArray(body?.addresses)
    ? body.addresses
        .filter((a: any) => a && String(a.name || '').trim() && String(a.address || '').trim())
        .map((a: any) => ({
          name: String(a.name).trim(),
          address: String(a.address).trim(),
          phone: String(a.phone || '').trim(),
          mapUrl: String(a.mapUrl || '').trim(),
        }))
    : current.addresses;

  const payload = {
    key: 'DEFAULT',
    shopName:
      body?.shopName !== undefined ? String(body.shopName || '').trim() || '11 Sport' : current.shopName,
    slogan: body?.slogan !== undefined ? String(body.slogan || '').trim() : current.slogan,
    logoUrl: body?.logoUrl !== undefined ? String(body.logoUrl || '').trim() : current.logoUrl,
    faviconUrl:
      body?.faviconUrl !== undefined ? String(body.faviconUrl || '').trim() : current.faviconUrl,
    hotline: body?.hotline !== undefined ? String(body.hotline || '').trim() : current.hotline,
    email: body?.email !== undefined ? String(body.email || '').trim() : current.email,
    openingHours:
      body?.openingHours !== undefined ? String(body.openingHours || '').trim() : current.openingHours,
    announcementBar:
      body?.announcementBar && typeof body.announcementBar === 'object'
        ? {
            enabled: Boolean(body.announcementBar.enabled),
            text: String(body.announcementBar.text || '').trim(),
            linkUrl: String(body.announcementBar.linkUrl || '').trim(),
          }
        : current.announcementBar || { enabled: false, text: '', linkUrl: '' },
    copyrightText:
      body?.copyrightText !== undefined
        ? String(body.copyrightText || '').trim()
        : current.copyrightText || '',
    addresses,
    socials: {
      ...(current.socials || {}),
      ...(body?.socials && typeof body.socials === 'object' ? body.socials : {}),
    },
    policies: {
      ...(current.policies || {}),
      ...(body?.policies && typeof body.policies === 'object' ? body.policies : {}),
    },
    seo: {
      ...(current.seo || {}),
      ...(body?.seo && typeof body.seo === 'object' ? body.seo : {}),
    },
    updatedBy: ctx.user?.userId || '',
    updatedByName: ctx.user?.fullName || '',
  };

  const saved = existingDoc
    ? await siteSettingsRepo.updateById(String(existingDoc._id), payload)
    : await siteSettingsRepo.create(payload);

  return ok(saved, {});
}
