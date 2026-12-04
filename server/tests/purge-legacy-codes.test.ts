import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { MongoClient, Db, ObjectId } from 'mongodb';
import { createApp } from '../src/app';
import { connectDatabase, clearDatabase, disconnectDatabase } from '../src/config/db';
import { seedDatabaseIfNeeded } from '../src/config/seed';
import {
  orderRepo,
  stockMovementRepo,
  importReceiptRepo,
  returnExchangeRepo,
  promotionRepo,
  shiftHandoverRepo,
} from '../src/repositories';
import purgeMigration from '../src/migrations/scripts/20261204000001-purge-legacy-product-codes';
import { isLegacyProductCode } from '../src/shared/productCode';

describe('v5.2: Xoá mã cũ & tự động đồng bộ mã mới xuyên suốt mọi bảng', () => {
  describe('Migration 20261204000001-purge-legacy-product-codes', () => {
    let mongod: MongoMemoryServer;
    let client: MongoClient;
    let db: Db;

    const ids = {
      catVot: new ObjectId(),
      catAo: new ObjectId(),
      brandPkd: new ObjectId(),
      p1: new ObjectId(), // đã có brandCode + versionCode + legacyCode nhưng code vẫn 6 số
      p2: new ObjectId(), // chưa có versionCode + brandId
      p3: new ObjectId(), // đã là mã mới nhưng còn legacyCode
    };

    beforeAll(async () => {
      mongod = await MongoMemoryServer.create({ binary: { version: '7.0.24' } });
      client = new MongoClient(mongod.getUri());
      await client.connect();
      db = client.db('purge_legacy_test');

      await db.collection('categories').insertMany([
        { _id: ids.catVot, code: 'VOT', name: 'Vợt', skuCode: 'V', status: 'ACTIVE', createdAt: new Date() },
        { _id: ids.catAo, code: 'THOI_TRANG', name: 'Thời trang', skuCode: 'A', status: 'ACTIVE', createdAt: new Date() },
      ]);
      await db.collection('brands').insertOne({
        _id: ids.brandPkd,
        code: 'PKD',
        name: 'Pikdy',
        status: 'ACTIVE',
        aliases: [],
        categoryIds: [String(ids.catVot)],
        isSystem: false,
      });

      await db.collection('products').insertMany([
        {
          _id: ids.p1,
          code: 'VPIKDY344344',
          barcode: 'VPIKDY344344',
          legacyCode: 'VPIKDY344344',
          legacyCodes: ['VPIKDY344344', 'VPIKDY000001'],
          name: 'Pikdy Fusion',
          brand: 'Pikdy',
          brandId: String(ids.brandPkd),
          brandCode: 'PKD',
          brandName: 'Pikdy',
          versionName: 'Fusion',
          versionCode: 'FUSION',
          categoryId: String(ids.catVot),
          unit: 'Cái',
          sellingPrice: 1500000,
          costPrice: 900000,
          stockFloor1: 3,
          stockFloor2: 5,
          stock: 8,
          status: 'ACTIVE',
          variants: [
            {
              variantKey: 'DO_NONE',
              variantCode: 'VPIKDY344344DO',
              barcode: 'VPIKDY344344DO',
              legacyVariantCode: 'VPIKDY000001DO',
              legacyVariantCodes: ['VPIKDY000001DO'],
              color: 'Đỏ',
              size: '',
              stockFloor1: 3,
              stockFloor2: 5,
              stock: 8,
            },
          ],
        },
        {
          _id: ids.p2,
          code: 'VRPM390876',
          barcode: 'VRPM390876',
          name: 'RPM Jade',
          brand: 'RPM',
          categoryId: String(ids.catVot),
          unit: 'Cái',
          sellingPrice: 2000000,
          costPrice: 1200000,
          stockFloor1: 2,
          stockFloor2: 1,
          stock: 3,
          status: 'ACTIVE',
          variants: [
            {
              variantKey: 'XANHLA_NONE',
              variantCode: 'VRPM390876XANHLA',
              barcode: 'VRPM390876XANHLA',
              color: 'Xanh Lá',
              size: '',
              stockFloor1: 2,
              stockFloor2: 1,
              stock: 3,
            },
          ],
        },
        {
          _id: ids.p3,
          code: 'ANNBASIC',
          barcode: 'ANNBASIC',
          legacyCode: 'ANN111222',
          legacyCodes: ['ANN111222'],
          name: 'Áo Basic',
          brandId: 'sys-nn',
          brandCode: 'NN',
          brandName: '',
          versionName: 'Áo Basic',
          versionCode: 'BASIC',
          categoryId: String(ids.catAo),
          unit: 'Chiếc',
          sellingPrice: 199000,
          costPrice: 99000,
          stockFloor1: 4,
          stockFloor2: 0,
          stock: 4,
          status: 'ACTIVE',
          variants: [],
        },
      ]);

      await db.collection('orders').insertOne({
        orderCode: 'HD-TEST-1',
        items: [
          { productId: String(ids.p1), productCode: 'STALE_GARBAGE', legacyCode: 'VPIKDY344344', quantity: 1 },
          { productId: String(ids.p2), productCode: 'VRPM390876', quantity: 1 },
        ],
      });
      await db.collection('stockmovements').insertMany([
        { productId: String(ids.p1), productCode: 'VPIKDY344344', legacyCode: 'VPIKDY000001', quantityChange: 8 },
        { productId: String(ids.p3), productCode: 'ANNBASIC', legacyCode: 'ANN111222', quantityChange: 4 },
      ]);
      await db.collection('importreceipts').insertOne({
        code: 'PN-TEST-1',
        items: [
          {
            productId: String(ids.p1),
            productCode: 'VPIKDY344344',
            legacyCode: 'VPIKDY000001',
            variantCode: 'VPIKDY344344DO',
            legacyVariantCode: 'VPIKDY000001DO',
            barcode: 'VPIKDY344344DO',
            color: 'Đỏ',
            size: '',
          },
        ],
      });
      await db.collection('returnexchanges').insertOne({
        code: 'DT-TEST-1',
        returnItems: [{ productId: String(ids.p1), productCode: 'VPIKDY344344', legacyCode: 'VPIKDY344344', quantity: 1 }],
        exchangeItems: [{ productId: String(ids.p2), productCode: 'VRPM390876', quantity: 1 }],
      });
      await db.collection('promotions').insertOne({
        code: 'KM-TEST',
        conditionProducts: [{ productId: String(ids.p1), productCode: 'VPIKDY344344', legacyCode: 'VPIKDY344344' }],
        giftItems: [{ productId: String(ids.p3), productCode: 'ANNBASIC', legacyCode: 'ANN111222', quantity: 1 }],
      });
      await db.collection('shifthandovers').insertOne({
        date: '2026-12-04',
        discrepancies: [
          { productCode: 'VPIKDY344344DO', legacyCode: 'VPIKDY000001DO', expected: 8, actual: 7 },
          { productCode: 'TONG_VOT', expected: 11, actual: 10 },
        ],
      });
    }, 120000);

    afterAll(async () => {
      await client?.close();
      await mongod?.stop();
    });

    const makeCtx = (dryRun: boolean) => ({
      db,
      dryRun,
      log: () => {},
      write: async <T>(_desc: string, fn: () => Promise<T>) => (dryRun ? undefined : fn()),
    });

    it('dry-run không ghi DB; up() chuyển toàn bộ sang mã mới và xoá sạch legacy*; chạy lại vẫn an toàn; down() hoàn tác được', async () => {
      const beforeProds = await db.collection('products').find({}).toArray();
      await purgeMigration.up(makeCtx(true));
      expect(await db.collection('products').find({}).toArray()).toEqual(beforeProds);

      await purgeMigration.up(makeCtx(false));

      const prods = await db.collection('products').find({}).toArray();
      for (const p of prods) {
        expect(isLegacyProductCode(p.code)).toBe(false);
        expect(p.barcode).toBe(p.code);
        expect(p.legacyCode).toBeUndefined();
        expect(p.legacyCodes).toBeUndefined();
        for (const v of p.variants || []) {
          expect(v.legacyVariantCode).toBeUndefined();
          expect(v.legacyVariantCodes).toBeUndefined();
        }
      }

      const p1 = prods.find((p) => String(p._id) === String(ids.p1))!;
      const p2 = prods.find((p) => String(p._id) === String(ids.p2))!;
      const p3 = prods.find((p) => String(p._id) === String(ids.p3))!;
      expect(p1.code).toBe('VPKDFUSION');
      expect(p1.variants[0].variantCode).toBe('VPKDFUSIONDO');
      expect(p2.code).toBe('VRPMJADE');
      expect(p2.variants[0].variantCode).toBe('VRPMJADEXL');
      expect(p3.code).toBe('ANNBASIC');

      // Kiểm tra mọi bảng liên quan
      const ord = await db.collection('orders').findOne({ orderCode: 'HD-TEST-1' });
      expect(ord!.items[0].productCode).toBe('VPKDFUSION');
      expect(ord!.items[0].legacyCode).toBeUndefined();
      expect(ord!.items[1].productCode).toBe('VRPMJADE');

      const mvs = await db.collection('stockmovements').find({}).toArray();
      expect(mvs.every((m) => m.legacyCode === undefined)).toBe(true);
      expect(mvs.find((m) => m.productId === String(ids.p1))!.productCode).toBe('VPKDFUSION');

      const rc = await db.collection('importreceipts').findOne({ code: 'PN-TEST-1' });
      expect(rc!.items[0].productCode).toBe('VPKDFUSION');
      expect(rc!.items[0].variantCode).toBe('VPKDFUSIONDO');
      expect(rc!.items[0].barcode).toBe('VPKDFUSIONDO');
      expect(rc!.items[0].legacyCode).toBeUndefined();
      expect(rc!.items[0].legacyVariantCode).toBeUndefined();

      const ret = await db.collection('returnexchanges').findOne({ code: 'DT-TEST-1' });
      expect(ret!.returnItems[0].productCode).toBe('VPKDFUSION');
      expect(ret!.returnItems[0].legacyCode).toBeUndefined();
      expect(ret!.exchangeItems[0].productCode).toBe('VRPMJADE');

      const promo = await db.collection('promotions').findOne({ code: 'KM-TEST' });
      expect(promo!.conditionProducts[0].productCode).toBe('VPKDFUSION');
      expect(promo!.conditionProducts[0].legacyCode).toBeUndefined();
      expect(promo!.giftItems[0].legacyCode).toBeUndefined();

      const sh = await db.collection('shifthandovers').findOne({ date: '2026-12-04' });
      expect(sh!.discrepancies[0].productCode).toBe('VPKDFUSIONDO');
      expect(sh!.discrepancies[0].legacyCode).toBeUndefined();
      expect(sh!.discrepancies[1].productCode).toBe('TONG_VOT');

      // Idempotent khi chạy lại lần 2
      await purgeMigration.up(makeCtx(false));
      expect((await db.collection('products').findOne({ _id: ids.p1 }))!.code).toBe('VPKDFUSION');

      // down() hoàn tác về trạng thái ban đầu
      await purgeMigration.down(makeCtx(false));
      const restored = await db.collection('products').findOne({ _id: ids.p1 });
      expect(restored!.code).toBe('VPIKDY344344');
      expect(restored!.legacyCode).toBe('VPIKDY344344');
      const restoredOrd = await db.collection('orders').findOne({ orderCode: 'HD-TEST-1' });
      expect(restoredOrd!.items[0].productCode).toBe('STALE_GARBAGE');
    }, 60000);
  });

  describe('Tự động đồng bộ xuyên bảng khi đổi mã qua API', () => {
    const app = createApp();
    let catId = '';
    let brandId = '';
    let prodId = '';

    beforeAll(async () => {
      process.env.FORCE_MEMORY_DB = 'true';
      await connectDatabase();
      await clearDatabase();
      await seedDatabaseIfNeeded();

      const cat = await request(app).post('/api/v1/categories').send({ code: 'GIAY', name: 'Giày', skuCode: 'G' });
      catId = cat.body.data._id;
      const br = await request(app).post('/api/v1/brands').send({ name: 'Asics', code: 'ASC', categoryIds: [catId] });
      brandId = br.body.data._id;

      const prod = await request(app)
        .post('/api/v1/products')
        .send({
          categoryId: catId,
          brandId,
          versionName: 'Gel Rocket',
          versionCode: 'GR11',
          sellingPrice: 1200000,
          variants: [{ color: 'Đỏ', colorCode: 'DO', size: '40', stockFloor1: 5 }],
        });
      expect(prod.status).toBe(201);
      prodId = prod.body.data._id;

      await orderRepo.create({
        orderCode: 'HD-SYNC-1',
        customerId: 'c1',
        customerName: 'Khách',
        customerPhone: '0900000000',
        items: [
          {
            productId: prodId,
            productCode: 'GASCGR11',
            productName: 'Asics Gel Rocket',
            color: 'Đỏ',
            size: '40',
            unit: 'Đôi',
            unitPrice: 1200000,
            quantity: 1,
            returnedQuantity: 0,
            lineTotal: 1200000,
          },
        ],
        subtotal: 1200000,
        paymentMethod: 'CASH',
        hasCardFee: false,
        cardFeePercent: 0,
        cardFee: 0,
        totalAmount: 1200000,
        note: '',
        status: 'COMPLETED',
        createdBy: 'u1',
        createdByName: 'Admin',
      } as any);

      await stockMovementRepo.create({
        type: 'IMPORT',
        productId: prodId,
        productCode: 'GASCGR11',
        productName: 'Asics Gel Rocket',
        categoryId: catId,
        unit: 'Đôi',
        quantityChange: 5,
        balanceBefore: 0,
        balanceAfter: 5,
        referenceType: 'IMPORT_RECEIPT',
        referenceId: 'r1',
        referenceCode: 'PN-SYNC-1',
        performedBy: 'u1',
        performedByName: 'Admin',
        note: '',
      } as any);

      await importReceiptRepo.create({
        code: 'PN-SYNC-1',
        status: 'COMPLETED',
        defaultCategoryId: catId,
        note: '',
        createdBy: 'u1',
        createdByName: 'Admin',
        items: [
          {
            stt: 1,
            productId: prodId,
            productCode: 'GASCGR11',
            variantCode: 'GASCGR11DO40',
            barcode: 'GASCGR11DO40',
            productName: 'Asics Gel Rocket',
            color: 'Đỏ',
            size: '40',
            categoryId: catId,
            unit: 'Đôi',
            expectedQuantity: 5,
            actualQuantity: 5,
            costPrice: 800000,
            scannedQuantity: 5,
            note: '',
            isChecked: true,
            isConfirmed: true,
            discrepancyNote: '',
          },
        ],
      } as any);

      await returnExchangeRepo.create({
        code: 'DT-SYNC-1',
        orderId: 'o1',
        orderCode: 'HD-SYNC-1',
        customerName: 'Khách',
        customerPhone: '0900000000',
        type: 'EXCHANGE',
        returnItems: [
          {
            productId: prodId,
            productCode: 'GASCGR11',
            productName: 'Asics Gel Rocket',
            unit: 'Đôi',
            unitPrice: 1200000,
            quantity: 1,
            condition: 'GOOD',
            restocked: true,
            lineTotal: 1200000,
          },
        ],
        exchangeItems: [
          {
            productId: prodId,
            productCode: 'GASCGR11',
            productName: 'Asics Gel Rocket',
            unit: 'Đôi',
            unitPrice: 1200000,
            quantity: 1,
            lineTotal: 1200000,
          },
        ],
        returnSubtotal: 1200000,
        refundedCardFee: 0,
        returnTotal: 1200000,
        exchangeTotal: 1200000,
        netDifference: 0,
        refundAmount: 0,
        additionalCharge: 0,
        refundMethod: 'CASH',
        note: '',
        performedBy: 'u1',
        performedByName: 'Admin',
      } as any);

      await promotionRepo.create({
        code: 'KM-SYNC-1',
        name: 'KM test',
        description: '',
        status: 'ACTIVE',
        isPermanent: true,
        conditionType: 'BUY_PRODUCTS',
        conditionProductIds: [prodId],
        conditionProducts: [{ productId: prodId, productCode: 'GASCGR11', productName: 'Asics Gel Rocket', unit: 'Đôi' }],
        conditionCategoryIds: [],
        conditionCategories: [],
        minQuantity: 1,
        minOrderAmount: 0,
        giftItems: [{ productId: prodId, productCode: 'GASCGR11', productName: 'Asics Gel Rocket', unit: 'Đôi', quantity: 1 }],
        multiplyGiftByConditionQty: false,
        itemDiscountType: 'NONE',
        itemDiscountValue: 0,
        billDiscountType: 'NONE',
        billDiscountValue: 0,
        createdBy: 'u1',
        createdByName: 'Admin',
      } as any);

      await shiftHandoverRepo.create({
        date: '2026-12-04',
        shiftCode: 'SHIFT_1',
        fromStaffId: 'u1',
        fromStaffName: 'Admin',
        handoverType: 'TANG_1',
        cashBalance: 0,
        discrepancies: [{ productCode: 'GASCGR11DO40', expected: 5, actual: 4 }],
        status: 'PENDING',
      } as any);
    });

    afterAll(async () => {
      await disconnectDatabase();
    });

    it('Đổi mã gốc và mã biến thể -> tự đồng bộ toàn bộ 6 bảng, không lưu mã cũ', async () => {
      const recodeRes = await request(app)
        .patch(`/api/v1/products/${prodId}`)
        .send({
          allowRecode: true,
          versionCode: 'GR12',
          versionName: 'Gel Rocket 12',
        });
      expect(recodeRes.status).toBe(200);
      expect(recodeRes.body.data.code).toBe('GASCGR12');
      expect(recodeRes.body.data.legacyCode).toBeUndefined();
      expect(recodeRes.body.data.legacyCodes).toBeUndefined();
      expect(recodeRes.body.data.variants[0].variantCode).toBe('GASCGR12DO40');
      expect(recodeRes.body.data.variants[0].legacyVariantCode).toBeUndefined();

      // Sửa riêng colorCode của biến thể -> cũng tự đồng bộ sang importreceipts & shifthandovers
      const varRes = await request(app)
        .patch(`/api/v1/products/${prodId}/variants`)
        .send({ variantCode: 'GASCGR12DO40', colorCode: 'RD' });
      expect(varRes.status).toBe(200);
      expect(varRes.body.data.variants[0].variantCode).toBe('GASCGR12RD40');

      const [ord] = await orderRepo.find({});
      expect(ord.items[0].productCode).toBe('GASCGR12');
      expect((ord.items[0] as any).legacyCode).toBeUndefined();

      const [mv] = await stockMovementRepo.find({ productId: prodId });
      expect(mv.productCode).toBe('GASCGR12');
      expect((mv as any).legacyCode).toBeUndefined();

      const [rc] = await importReceiptRepo.find({});
      expect(rc.items[0].productCode).toBe('GASCGR12');
      expect(rc.items[0].variantCode).toBe('GASCGR12RD40');
      expect(rc.items[0].barcode).toBe('GASCGR12RD40');
      expect((rc.items[0] as any).legacyCode).toBeUndefined();
      expect((rc.items[0] as any).legacyVariantCode).toBeUndefined();

      const [ret] = await returnExchangeRepo.find({});
      expect(ret.returnItems[0].productCode).toBe('GASCGR12');
      expect(ret.exchangeItems[0].productCode).toBe('GASCGR12');

      const [promo] = await promotionRepo.find({});
      expect(promo.conditionProducts[0].productCode).toBe('GASCGR12');
      expect(promo.giftItems[0].productCode).toBe('GASCGR12');

      const [sh] = await shiftHandoverRepo.find({});
      expect(sh.discrepancies[0].productCode).toBe('GASCGR12RD40');
      expect((sh.discrepancies[0] as any).legacyCode).toBeUndefined();
    });

    it('Đổi color hoặc size trên biến thể (giữ nguyên mã gốc) -> tự đồng bộ variantCode & barcode mới', async () => {
      const patchRes = await request(app)
        .patch(`/api/v1/products/${prodId}/variants`)
        .send({
          fromVariantCode: 'GASCGR12RD40',
          color: 'Xanh Dương',
          colorCode: 'XD',
          size: '41',
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.code).toBe('GASCGR12');
      expect(patchRes.body.data.variants[0].variantCode).toBe('GASCGR12XD41');

      const [rc] = await importReceiptRepo.find({});
      expect(rc.items[0].variantCode).toBe('GASCGR12XD41');
      expect(rc.items[0].barcode).toBe('GASCGR12XD41');

      const [sh] = await shiftHandoverRepo.find({});
      expect(sh.discrepancies[0].productCode).toBe('GASCGR12XD41');
    });
  });
});
