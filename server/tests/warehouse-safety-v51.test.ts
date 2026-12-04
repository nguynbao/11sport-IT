import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, clearDatabase, disconnectDatabase } from '../src/config/db';
import { seedDatabaseIfNeeded } from '../src/config/seed';
import { productRepo, staffRepo, stockMovementRepo } from '../src/repositories';
import { isLegacyPasswordHash, verifyPassword } from '../src/shared/auth';
import { normalizeVariants, nextSequentialRefCode, resolveExistingVariantSpec, applyFloorDelta } from '../src/services/inventory';

const app = createApp();

describe('v5.1 Warehouse Safety, Sequential Codes, Soft-Delete & Scrypt Password Upgrade', () => {
  let categoryId = '';

  beforeAll(async () => {
    process.env.FORCE_MEMORY_DB = 'true';
    await connectDatabase();
    await clearDatabase();
    await seedDatabaseIfNeeded();

    const catRes = await request(app)
      .post('/api/v1/categories')
      .send({ code: 'VOT', name: 'Vợt', skuCode: 'V' });
    expect(catRes.status).toBe(201);
    categoryId = catRes.body.data._id;
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('Scrypt password hash: tương thích ngược SHA-256 cũ và tự nâng cấp lên scrypt khi đăng nhập', async () => {
    const legacyHash = crypto
      .createHash('sha256')
      .update('11sport_salt_Secret123')
      .digest('hex');
    expect(isLegacyPasswordHash(legacyHash)).toBe(true);
    expect(verifyPassword('Secret123', legacyHash)).toBe(true);
    expect(verifyPassword('WrongPass', legacyHash)).toBe(false);

    const createdStaff = await staffRepo.create({
      code: 'NV999',
      username: 'legacy_user_test',
      passwordHash: legacyHash,
      fullName: 'Nhân viên Legacy',
      phone: '0912345678',
      role: 'SALES',
      department: 'SALES',
      status: 'ACTIVE',
    } as any);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'legacy_user_test', password: 'Secret123' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.token).toBeTruthy();

    const reloaded = await staffRepo.findById(createdStaff._id);
    expect(reloaded).toBeTruthy();
    expect(isLegacyPasswordHash(reloaded!.passwordHash)).toBe(false);
    expect(reloaded!.passwordHash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('Secret123', reloaded!.passwordHash)).toBe(true);
  });

  it('nextSequentialRefCode & normalizeVariants: không kẹt mã PXK-0021 khi khuyết số và chuẩn hoá variantCode không lưu legacy', () => {
    const existingPxk = Array.from({ length: 20 }, (_, i) =>
      `PXK-${String(i + 4).padStart(4, '0')}`
    ); // PXK-0004 .. PXK-0023 (20 mã, thiếu 0001..0003)
    expect(nextSequentialRefCode('PXK', existingPxk)).toBe('PXK-0024');
    expect(nextSequentialRefCode('DC', ['CMS-DIEU-CHINH', 'TB-0062', 'DC-0007'])).toBe('DC-0008');

    const normalized = normalizeVariants(
      [
        {
          variantKey: 'CAFE_NONE',
          variantCode: 'VPIKDY119076CAFE',
          barcode: 'VPIKDY119076CAFE',
          color: 'Cafe',
          size: '',
          stockFloor1: 3,
          stockFloor2: 0,
          stock: 3,
        },
      ],
      'VPIKDY119076',
      { newScheme: true }
    );
    expect(normalized[0].variantCode).toBe('VPIKDY119076CA');
    expect((normalized[0] as any).legacyVariantCode).toBeUndefined();
    expect((normalized[0] as any).legacyVariantCodes).toBeUndefined();
  });

  it('resolveExistingVariantSpec: trả hàng đơn cũ khớp biến thể đã đổi tên, không tạo biến thể ma', () => {
    const product: any = {
      code: 'BTHUNDERTEST',
      variants: [
        { variantKey: 'XANHLA_40LO', variantCode: 'BTHUNDERTESTXL40LO', color: 'Xanh Lá', size: '40 LỖ', stockFloor1: 6, stockFloor2: 0, stock: 6 },
        { variantKey: 'DO_40LO', variantCode: 'BTHUNDERTESTDO40LO', color: 'Đỏ', size: '40 LỖ', stockFloor1: 2, stockFloor2: 0, stock: 2 },
      ],
    };
    // Đơn cũ ghi "Xanh Lá" không size -> khớp duy nhất biến thể Xanh Lá / 40 LỖ
    const spec = resolveExistingVariantSpec(product, 'Xanh Lá', '');
    expect(spec).toMatchObject({ color: 'Xanh Lá', size: '40 LỖ', matched: true });
    const next = applyFloorDelta(product, 'FLOOR_1', 1, spec.color, spec.size);
    expect(next.variants.length).toBe(2);
    expect(next.variants.find((v: any) => v.variantKey === 'XANHLA_40LO')!.stockFloor1).toBe(7);

    // Khớp chính xác giữ nguyên; màu không tồn tại -> không đoán
    expect(resolveExistingVariantSpec(product, 'Đỏ', '40 LỖ').matched).toBe(true);
    expect(resolveExistingVariantSpec(product, 'Tím', '').matched).toBe(false);

    // Nhiều biến thể cùng màu -> nhập nhằng, không tự chọn
    const amb: any = {
      code: 'XTEST',
      variants: [
        { variantKey: 'DEN_M', variantCode: 'XTESTDENM', color: 'Đen', size: 'M', stockFloor1: 1, stockFloor2: 0, stock: 1 },
        { variantKey: 'DEN_L', variantCode: 'XTESTDENL', color: 'Đen', size: 'L', stockFloor1: 1, stockFloor2: 0, stock: 1 },
      ],
    };
    expect(resolveExistingVariantSpec(amb, 'Đen', '').matched).toBe(false);
  });

  it('Chuyển kho & điều chỉnh kho: bắt buộc chọn Màu/Size khi sản phẩm có >= 2 biến thể', async () => {
    const createRes = await request(app)
      .post('/api/v1/products')
      .send({
        code: 'VTESTMULTI01',
        name: 'Vợt Test Đa Biến Thể',
        categoryId,
        unit: 'Cái',
        sellingPrice: 2000000,
        costPrice: 1200000,
        variants: [
          { color: 'Đỏ', colorCode: 'DO', size: '', stockFloor1: 5, stockFloor2: 2 },
          { color: 'Xanh', colorCode: 'XA', size: '', stockFloor1: 4, stockFloor2: 3 },
        ],
      });
    expect(createRes.status).toBe(201);
    const pid = createRes.body.data._id;

    const missingVarTransfer = await request(app)
      .post('/api/v1/inventory/transfers')
      .send({
        productId: pid,
        fromWarehouse: 'FLOOR_1',
        toWarehouse: 'FLOOR_2',
        quantity: 2,
      });
    expect(missingVarTransfer.status).toBe(400);
    expect(missingVarTransfer.body.code).toBe('VARIANT_REQUIRED');

    const missingVarAdj = await request(app)
      .post('/api/v1/inventory/adjustments')
      .send({
        productId: pid,
        quantityChange: -1,
        warehouse: 'FLOOR_1',
        reason: 'Kiểm thử thiếu biến thể',
      });
    expect(missingVarAdj.status).toBe(400);
    expect(missingVarAdj.body.code).toBe('VARIANT_REQUIRED');
  });

  it('DELETE /products/:id bảo vệ lịch sử: chặn khi còn tồn, chuyển INACTIVE và giữ StockMovement khi tồn = 0', async () => {
    const createRes = await request(app)
      .post('/api/v1/products')
      .send({
        code: 'VTESTSALE99',
        name: 'Vợt Test Bảo Vệ Xoá',
        categoryId,
        unit: 'Cái',
        sellingPrice: 1500000,
        costPrice: 900000,
        quantity: 2,
        upsertIfExists: true,
      });
    expect(createRes.status).toBe(201);
    const pid = createRes.body.data._id;

    // Bán 1 cái -> còn tồn 1 và đã có đơn hàng + movement SALE
    const sale1 = await request(app)
      .post('/api/v1/orders')
      .send({
        customerName: 'Khách Test',
        customerPhone: '0909123456',
        paymentMethod: 'CASH',
        items: [{ productId: pid, quantity: 1 }],
      });
    expect(sale1.status).toBe(201);

    // Cố xoá khi còn tồn -> 409 PRODUCT_HAS_HISTORY_AND_STOCK
    const blockedDel = await request(app).delete(`/api/v1/products/${pid}`);
    expect(blockedDel.status).toBe(409);
    expect(blockedDel.body.code).toBe('PRODUCT_HAS_HISTORY_AND_STOCK');

    // Bán nốt cái còn lại -> tồn = 0
    const sale2 = await request(app)
      .post('/api/v1/orders')
      .send({
        customerName: 'Khách Test',
        customerPhone: '0909123456',
        paymentMethod: 'CASH',
        items: [{ productId: pid, quantity: 1 }],
      });
    expect(sale2.status).toBe(201);

    // Xoá khi tồn = 0 -> soft-delete sang INACTIVE, giữ nguyên sản phẩm và sổ kho
    const softDel = await request(app).delete(`/api/v1/products/${pid}`);
    expect(softDel.status).toBe(200);
    expect(softDel.body.data.deleted).toBe(false);
    expect(softDel.body.data.deactivated).toBe(true);
    expect(softDel.body.data.status).toBe('INACTIVE');

    const stillExists = await productRepo.findById(pid);
    expect(stillExists).toBeTruthy();
    expect(stillExists!.status).toBe('INACTIVE');

    const movements = await stockMovementRepo.find({ productId: pid });
    expect(movements.length).toBeGreaterThanOrEqual(3); // 1 IMPORT + 2 SALE
  });

  it('completeImport: không sinh movement quantityChange = 0 và đặt actualQuantity = 0 cho dòng chưa xác nhận', async () => {
    const imp = await request(app)
      .post('/api/v1/imports')
      .send({
        defaultCategoryId: categoryId,
        items: [
          {
            productCode: 'VIMPZERO01',
            productName: 'Vợt Nhập Đủ',
            unit: 'Cái',
            expectedQuantity: 3,
            actualQuantity: 3,
            costPrice: 800000,
            isConfirmed: true,
          },
          {
            productCode: 'VIMPZERO02',
            productName: 'Vợt Thực Nhận Không',
            unit: 'Cái',
            expectedQuantity: 2,
            actualQuantity: 0,
            costPrice: 800000,
            isConfirmed: true,
          },
          {
            productCode: 'VIMPZERO03',
            productName: 'Vợt Chưa Xác Nhận',
            unit: 'Cái',
            expectedQuantity: 4,
            actualQuantity: 4,
            costPrice: 800000,
            isConfirmed: false,
          },
        ],
      });
    expect(imp.status).toBe(201);
    const receiptId = imp.body.data._id;

    const done = await request(app).post(`/api/v1/imports/${receiptId}/complete`).send({});
    expect(done.status).toBe(200);
    const doneItems = done.body.data.receipt.items;
    expect(doneItems[0].actualQuantity).toBe(3);
    expect(doneItems[1].actualQuantity).toBe(0);
    expect(doneItems[2].actualQuantity).toBe(0);

    const moves = await stockMovementRepo.find({ referenceId: receiptId });
    expect(moves.length).toBe(1);
    expect(moves[0].quantityChange).toBe(3);
  });
});
