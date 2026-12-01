import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { createApp } from '../src/app';
import { connectDatabase, clearDatabase, disconnectDatabase } from '../src/config/db';
import { seedDatabaseIfNeeded } from '../src/config/seed';

const app = createApp();

describe('Shop API & Kho Online (ONLINE) Integration Tests', () => {
  let adminToken = '';
  let marketingToken = '';
  let salesToken = '';
  let categoryId = '';
  let brandId = '';
  let productId = '';
  let variantKey = '';
  let variantCode = '';
  let newsCatId = '';
  let newsArticleId = '';
  let bannerId = '';
  let contactId = '';

  beforeAll(async () => {
    process.env.FORCE_MEMORY_DB = 'true';
    await connectDatabase();
    await clearDatabase();
    await seedDatabaseIfNeeded();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    adminToken = adminLogin.body.data.token;

    const mktLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'marketing1', password: '123456' });
    marketingToken = mktLogin.body.data.token;

    const salesLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'sales1', password: '123456' });
    salesToken = salesLogin.body.data.token;

    const catRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'GIAY',
        name: 'Giày thể thao',
        skuCode: 'G',
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/cat-giay.png',
        sortOrder: 1,
      });
    expect(catRes.status).toBe(201);
    categoryId = catRes.body.data._id;

    const brandRes = await request(app)
      .post('/api/v1/brands')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'ASC',
        name: 'Asics',
        categoryIds: [categoryId],
        logoUrl: 'https://res.cloudinary.com/demo/image/upload/asics-logo.png',
      });
    expect(brandRes.status).toBe(201);
    brandId = brandRes.body.data._id;

    // Tạo sản phẩm với Tầng 1 = 5, Tầng 2 = 10, Online = 0
    const prodRes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId,
        brandId,
        versionName: 'Court FF3',
        versionCode: 'CFF3',
        unit: 'Đôi',
        sellingPrice: 3500000,
        costPrice: 2200000,
        variants: [
          {
            color: 'Đỏ',
            colorCode: 'DO',
            colorHexes: ['#DC2626'],
            size: '41',
            stockFloor1: 5,
            stockFloor2: 10,
            stockOnline: 0,
          },
        ],
      });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data._id;
    variantKey = prodRes.body.data.variants[0].variantKey;
    variantCode = prodRes.body.data.variants[0].variantCode;
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('AC-01: Chuyển kho từ Kho Tầng 2 sang Kho Online (ONLINE) độc lập và giữ nguyên Kho Tầng 1 cho POS', async () => {
    const tfRes = await request(app)
      .post('/api/v1/inventory/transfers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        color: 'Đỏ',
        size: '41',
        fromWarehouse: 'FLOOR_2',
        toWarehouse: 'ONLINE',
        quantity: 4,
      });

    expect(tfRes.status).toBe(201);
    const updated = tfRes.body.data.products[0];
    expect(updated.stockFloor1).toBe(5);
    expect(updated.stockFloor2).toBe(6);
    expect(updated.stockOnline).toBe(4);
    expect(updated.stock).toBe(15);

    // Chặn xuất vượt tồn Kho Online
    const overRes = await request(app)
      .post('/api/v1/inventory/transfers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        color: 'Đỏ',
        size: '41',
        fromWarehouse: 'ONLINE',
        toWarehouse: 'FLOOR_1',
        quantity: 5,
      });
    expect(overRes.status).toBe(400);
    expect(overRes.body.code).toBe('INSUFFICIENT_FLOOR_STOCK');

    // Khi POS bán 1 đôi -> chỉ trừ Tầng 1, giữ nguyên Kho Online = 4
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customerName: 'Khách POS',
        customerPhone: '0901234567',
        paymentMethod: 'CASH',
        items: [{ productId, color: 'Đỏ', size: '41', quantity: 1 }],
      });
    expect(orderRes.status).toBe(201);

    const checkProd = await request(app)
      .get(`/api/v1/cms/shop/products/${productId}`)
      .set('Authorization', `Bearer ${marketingToken}`);
    expect(checkProd.status).toBe(200);
    expect(checkProd.body.data.product.stockFloor1).toBe(4);
    expect(checkProd.body.data.product.stockOnline).toBe(4);
  });

  it('AC-03: Kiểm soát phân quyền /api/v1/cms/shop/... (chặn Guest và SALES, cho phép MARKETING)', async () => {
    const guestRes = await request(app).get('/api/v1/cms/shop/products');
    expect(guestRes.status).toBe(401);

    const salesRes = await request(app)
      .get('/api/v1/cms/shop/products')
      .set('Authorization', `Bearer ${salesToken}`);
    expect(salesRes.status).toBe(403);
    expect(salesRes.body.code).toBe('SHOP_CMS_FORBIDDEN');

    const mktRes = await request(app)
      .get('/api/v1/cms/shop/products')
      .set('Authorization', `Bearer ${marketingToken}`);
    expect(mktRes.status).toBe(200);
    expect(mktRes.body.meta.summary.hasOnlineNotPublishedCount).toBe(1);
  });

  it('AC-02: Marketing cấu hình hiển thị Web, không lộ costPrice hay stockFloor1/stockFloor2 ở Public Shop API', async () => {
    // Trước khi publish: Public Shop không thấy sản phẩm
    const beforePub = await request(app).get('/api/v1/shop/products');
    expect(beforePub.status).toBe(200);
    expect(beforePub.body.data.length).toBe(0);

    const putRes = await request(app)
      .put(`/api/v1/cms/shop/products/${productId}`)
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        isPublished: true,
        slug: 'asics-court-ff3-do',
        thumbnail: 'https://res.cloudinary.com/demo/image/upload/court-ff3.jpg',
        galleryImages: [
          { url: 'https://res.cloudinary.com/demo/image/upload/court-ff3-1.jpg', color: 'Đỏ' },
        ],
        videoUrl: 'https://www.youtube.com/watch?v=demo',
        badgeText: 'HOT',
        warrantyInfo: 'Bảo hành chính hãng 6 tháng',
        shortDescription: 'Giày tennis/pickleball cao cấp',
        descriptionHtml: '<p>Đế bám sân cực tốt</p>',
        specs: [{ label: 'Trọng lượng', value: '395g' }],
        salePrice: 2990000,
        saleStartAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        saleEndAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        isFeatured: true,
        tags: ['tennis', 'pickleball'],
      });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.isPublished).toBe(true);

    // Kiểm tra categories & brands trả imageUrl / logoUrl
    const shopCats = await request(app).get('/api/v1/shop/categories');
    expect(shopCats.status).toBe(200);
    expect(shopCats.body.data[0].imageUrl).toContain('cat-giay.png');
    expect(shopCats.body.data[0].sortOrder).toBe(1);

    const shopBrands = await request(app).get('/api/v1/shop/brands');
    expect(shopBrands.status).toBe(200);
    expect(shopBrands.body.data.find((b: any) => b.code === 'ASC')?.logoUrl).toContain('asics-logo.png');

    // Public list & detail + incrementView + share
    const listRes = await request(app).get('/api/v1/shop/products?onSale=true&inStock=true');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBe(1);
    const pubItem = listRes.body.data[0];
    expect(pubItem.costPrice).toBeUndefined();
    expect(pubItem.stockFloor1).toBeUndefined();
    expect(pubItem.stockFloor2).toBeUndefined();
    expect(pubItem.stockOnline).toBe(4);
    expect(pubItem.effectivePrice).toBe(2990000);
    expect(pubItem.discountPercent).toBe(15);
    expect(pubItem.videoUrl).toBe('https://www.youtube.com/watch?v=demo');
    expect(pubItem.badgeText).toBe('HOT');

    const detailRes = await request(app).get(
      '/api/v1/shop/products/asics-court-ff3-do?incrementView=true'
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.viewCount).toBe(1);
    expect(detailRes.body.data.warrantyInfo).toBe('Bảo hành chính hãng 6 tháng');
    expect(detailRes.body.data.variants[0].costPrice).toBeUndefined();
    expect(detailRes.body.data.variants[0].stockFloor1).toBeUndefined();
    expect(detailRes.body.data.variants[0].stockOnline).toBe(4);
    expect(detailRes.body.data.openGraph.urlSlug).toBe('/san-pham/asics-court-ff3-do');

    const shareRes = await request(app)
      .post('/api/v1/shop/products/asics-court-ff3-do/share')
      .send({ channel: 'ZALO' });
    expect(shareRes.status).toBe(200);
    expect(shareRes.body.data.shareCount).toBe(1);
  });

  it('AC-04: Cart Preview & Guest Cart Session kiểm tra tồn Kho Online và áp dụng khuyến mãi Web', async () => {
    // Marketing tạo khuyến mãi chỉ dành cho kênh WEB
    const promoRes = await request(app)
      .post('/api/v1/promotions')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        name: 'Giảm 100k đơn Web',
        channels: ['WEB'],
        conditionType: 'ALL_PRODUCTS',
        minQuantity: 1,
        billDiscountType: 'AMOUNT',
        billDiscountValue: 100000,
      });
    expect(promoRes.status).toBe(201);

    // Marketing không được phép tạo khuyến mãi cho kênh POS
    const posPromoRes = await request(app)
      .post('/api/v1/promotions')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        name: 'Giảm tại quầy',
        channels: ['POS'],
        conditionType: 'ALL_PRODUCTS',
        minQuantity: 1,
        billDiscountType: 'AMOUNT',
        billDiscountValue: 50000,
      });
    expect(posPromoRes.status).toBe(403);

    // Preview vượt tồn Kho Online (tồn Online = 4, đặt = 6)
    const exceedRes = await request(app)
      .post('/api/v1/shop/cart/preview')
      .send({
        items: [{ productId, variantKey, variantCode, quantity: 6 }],
      });
    expect(exceedRes.status).toBe(200);
    expect(exceedRes.body.data.items[0].availableStock).toBe(4);
    expect(exceedRes.body.data.items[0].exceedsStock).toBe(true);
    expect(exceedRes.body.data.items[0].isValid).toBe(false);
    expect(exceedRes.body.data.items[0].issueCode).toBe('EXCEEDS_ONLINE_STOCK');
    expect(exceedRes.body.data.summary.canProceedToDemoCheckout).toBe(false);

    // Lưu Guest Cart bằng color + size (không gửi variantKey/variantCode) & kiểm tra mã voucher requireCode
    const voucherRes = await request(app)
      .post('/api/v1/promotions')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        name: 'Mã giảm thêm 50k',
        channels: ['WEB'],
        requireCode: true,
        conditionType: 'ALL_PRODUCTS',
        minQuantity: 1,
        billDiscountType: 'AMOUNT',
        billDiscountValue: 50000,
      });
    expect(voucherRes.status).toBe(201);
    const voucherCode = voucherRes.body.data.code;

    const sessionId = 'guest-session-123456';
    const saveCartRes = await request(app)
      .put(`/api/v1/shop/cart/${sessionId}`)
      .send({
        items: [{ productId, color: 'Đỏ', size: '41', quantity: 2 }],
        promotionCode: 'WRONG_CODE',
      });
    expect(saveCartRes.status).toBe(200);
    expect(saveCartRes.body.data.promotionCodeStatus).toBe('INVALID');
    expect(saveCartRes.body.data.summary.subtotal).toBe(5980000);
    expect(saveCartRes.body.data.summary.promotionDiscount).toBe(100000);
    expect(saveCartRes.body.data.summary.estimatedTotal).toBe(5880000);
    expect(saveCartRes.body.data.summary.canProceedToDemoCheckout).toBe(true);

    const getCartRes = await request(app).get(`/api/v1/shop/cart/${sessionId}`);
    expect(getCartRes.status).toBe(200);
    expect(getCartRes.body.data.items.length).toBe(1);
    expect(getCartRes.body.data.items[0].variantCode).toBe(variantCode);

    const voucherApplyRes = await request(app)
      .post('/api/v1/shop/cart/preview')
      .send({
        items: [{ productId, color: 'Đỏ', size: '41', quantity: 2 }],
        promotionCode: voucherCode,
      });
    expect(voucherApplyRes.status).toBe(200);
    expect(voucherApplyRes.body.data.promotionCodeStatus).toBe('APPLIED');

    const delCartRes = await request(app).delete(`/api/v1/shop/cart/${sessionId}`);
    expect(delCartRes.status).toBe(200);
  });

  it('AC-05: Banner, Sale, Tin tức, Chia sẻ bài viết, Liên hệ, SiteSettings & Shop Home', async () => {
    // 1. Banner (kèm targetCategoryId & openInNewTab)
    const bRes = await request(app)
      .post('/api/v1/cms/shop/banners')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        title: 'Flash Sale Cuối Tuần',
        position: 'HOME_HERO',
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/banner.jpg',
        openInNewTab: true,
        sortOrder: 1,
      });
    expect(bRes.status).toBe(201);
    bannerId = bRes.body.data._id;

    await request(app)
      .post('/api/v1/cms/shop/banners')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        title: 'Banner danh mục Giày',
        position: 'CATEGORY_TOP',
        targetCategoryId: categoryId,
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/banner-giay.jpg',
        sortOrder: 1,
      });

    // 2. News Category & Article
    const ncRes = await request(app)
      .post('/api/v1/cms/shop/news-categories')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({ name: 'Tư vấn chọn giày', slug: 'tu-van-chon-giay' });
    expect(ncRes.status).toBe(201);
    newsCatId = ncRes.body.data._id;

    const newsRes = await request(app)
      .post('/api/v1/cms/shop/news')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        title: 'Cách chọn giày Pickleball chuẩn size',
        categoryId: newsCatId,
        contentHtml: '<p>Hướng dẫn chọn size chuẩn...</p>',
        status: 'PUBLISHED',
        isFeatured: true,
      });
    expect(newsRes.status).toBe(201);
    newsArticleId = newsRes.body.data._id;
    const newsSlug = newsRes.body.data.slug;

    // 3. Site Settings (kèm announcementBar & copyrightText)
    const setRes = await request(app)
      .put('/api/v1/cms/shop/settings')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        shopName: '11 Sport Official',
        hotline: '076.576.3456',
        announcementBar: { enabled: true, text: 'Freeship đơn từ 1.000.000đ', linkUrl: '/sale' },
        copyrightText: '© 2026 11 Sport',
        socials: { facebook: 'https://fb.com/11sport' },
      });
    expect(setRes.status).toBe(200);

    // 4. Guest gọi các endpoint Public
    const homeRes = await request(app).get('/api/v1/shop/home');
    expect(homeRes.status).toBe(200);
    expect(homeRes.body.data.settings.shopName).toBe('11 Sport Official');
    expect(homeRes.body.data.settings.announcementBar.enabled).toBe(true);
    expect(homeRes.body.data.settings.copyrightText).toBe('© 2026 11 Sport');
    expect(homeRes.body.data.banners.HOME_HERO.length).toBe(1);
    expect(homeRes.body.data.saleProducts.length).toBe(1);
    expect(homeRes.body.data.activeSales.length).toBe(2);
    expect(homeRes.body.data.latestNews.length).toBe(1);

    const catBannerRes = await request(app).get(
      `/api/v1/shop/banners?position=CATEGORY_TOP&categoryId=${categoryId}`
    );
    expect(catBannerRes.status).toBe(200);
    expect(catBannerRes.body.data.length).toBe(1);

    const salesRes = await request(app).get('/api/v1/shop/sales');
    expect(salesRes.status).toBe(200);
    expect(salesRes.body.data.promotions.length).toBe(2);
    expect(salesRes.body.data.saleProducts.length).toBe(1);

    const newsDetailRes = await request(app).get(`/api/v1/shop/news/${newsSlug}?incrementView=true`);
    expect(newsDetailRes.status).toBe(200);
    expect(newsDetailRes.body.data.viewCount).toBe(1);
    expect(newsDetailRes.body.data.authorId).toBeUndefined();

    const shareNewsRes = await request(app).post(`/api/v1/shop/news/${newsArticleId}/share`);
    expect(shareNewsRes.status).toBe(200);
    expect(shareNewsRes.body.data.shareCount).toBe(1);

    // 5. Guest gửi liên hệ -> CMS cập nhật xử lý
    const contactRes = await request(app)
      .post('/api/v1/shop/contacts')
      .send({
        fullName: 'Trần Minh',
        phone: '0909888777',
        message: 'Tư vấn size 41 mẫu Asics Court FF3',
        productId,
      });
    expect(contactRes.status).toBe(201);
    expect(contactRes.body.data.code).toBe('LH-0001');
    contactId = contactRes.body.data._id;

    const cmsContacts = await request(app)
      .get('/api/v1/cms/shop/contacts?status=NEW')
      .set('Authorization', `Bearer ${marketingToken}`);
    expect(cmsContacts.status).toBe(200);
    expect(cmsContacts.body.data.length).toBe(1);
    expect(cmsContacts.body.data[0].productCode).toBe('GASCCFF3');
    expect(cmsContacts.body.data[0].productName).toContain('Court FF3');

    const updContact = await request(app)
      .patch(`/api/v1/cms/shop/contacts/${contactId}`)
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({ status: 'DONE', staffNote: 'Đã gọi tư vấn xong' });
    expect(updContact.status).toBe(200);
    expect(updContact.body.data.status).toBe('DONE');
    expect(bannerId).toBeTruthy();
  });

  it('AC-06: Cloudinary Signed Upload Signature (SHA-1) & thông báo lỗi rõ khi chưa cấu hình', async () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const unconfRes = await request(app)
      .post('/api/v1/cms/shop/media/signature')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({ folder: '11sport/products' });
    expect(unconfRes.status).toBe(503);
    expect(unconfRes.body.code).toBe('CLOUDINARY_NOT_CONFIGURED');

    process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
    process.env.CLOUDINARY_API_KEY = 'key123';
    process.env.CLOUDINARY_API_SECRET = 'secret456';

    const sigRes = await request(app)
      .post('/api/v1/cms/shop/media/signature')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({ folder: '11sport/products' });
    expect(sigRes.status).toBe(200);
    const { cloudName, apiKey, timestamp, folder, signature, uploadUrl } = sigRes.body.data;
    expect(cloudName).toBe('demo-cloud');
    expect(apiKey).toBe('key123');
    expect(folder).toBe('11sport/products');
    expect(uploadUrl).toBe('https://api.cloudinary.com/v1_1/demo-cloud/image/upload');

    const expectedSig = crypto
      .createHash('sha1')
      .update(`folder=${folder}&timestamp=${timestamp}secret456`)
      .digest('hex');
    expect(signature).toBe(expectedSig);
  });
});
