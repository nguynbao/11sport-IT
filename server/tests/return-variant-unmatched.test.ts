import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, clearDatabase, disconnectDatabase } from '../src/config/db';
import { seedDatabaseIfNeeded } from '../src/config/seed';
import { orderRepo } from '../src/repositories';

const app = createApp();

describe('Trả hàng GOOD: không cộng tồn vào biến thể không khớp (tránh tồn kho ảo)', () => {
  let categoryId = '';
  let productId = '';
  let orderId = '';

  const getProduct = async () =>
    (await request(app).get('/api/v1/products').set('x-user-id', 'admin')).body.data.find(
      (p: any) => p._id === productId
    );

  beforeAll(async () => {
    process.env.FORCE_MEMORY_DB = 'true';
    await connectDatabase();
    await clearDatabase();
    await seedDatabaseIfNeeded();

    const cat = await request(app)
      .post('/api/v1/categories')
      .set('x-user-id', 'admin')
      .send({ code: 'RVU_TEST', name: 'Return Variant Unmatched', status: 'ACTIVE' });
    categoryId = cat.body.data._id;

    const prod = await request(app)
      .post('/api/v1/products')
      .set('x-user-id', 'admin')
      .send({
        name: 'Áo Thi Đấu Test',
        categoryId,
        unit: 'Cái',
        sellingPrice: 300000,
        costPrice: 150000,
        variants: [
          { color: 'Đỏ', size: 'M', stockFloor1: 5, stockFloor2: 0 },
          { color: 'Đỏ', size: 'L', stockFloor1: 5, stockFloor2: 0 },
        ],
      });
    productId = prod.body.data._id;

    const ord = await request(app)
      .post('/api/v1/orders')
      .set('x-user-id', 'admin')
      .send({
        customerName: 'Khách Test',
        customerPhone: '0909000111',
        paymentMethod: 'CASH',
        items: [{ productId, color: 'Đỏ', size: 'M', quantity: 1 }],
      });
    expect(ord.status).toBe(201);
    orderId = ord.body.data._id;

    // Mô phỏng chứng từ cũ: dòng bán chỉ lưu màu "Đỏ" (không size) trong khi nay có 2 size cùng màu => không ánh xạ duy nhất
    const order: any = await orderRepo.findById(orderId);
    await orderRepo.updateById(orderId, {
      items: order.items.map((it: any) => ({ ...it, size: '' })),
    } as any);
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('chặn trả hàng GOOD khi không khớp duy nhất 1 biến thể, không tạo biến thể mới và không đổi tồn', async () => {
    const before = await getProduct();
    const variantsBefore = before.variants.length;
    const stockBefore = before.stock;

    const body = {
      orderId,
      type: 'RETURN',
      refundMethod: 'CASH',
      note: 'Khách trả hàng',
      returnItems: [{ productId, color: 'Đỏ', quantity: 1, condition: 'GOOD' }],
    };

    const calc = await request(app).post('/api/v1/returns/calculate').set('x-user-id', 'admin').send(body);
    expect(calc.status).toBe(400);
    expect(calc.body.code).toBe('RETURN_VARIANT_UNMATCHED');

    const res = await request(app).post('/api/v1/returns').set('x-user-id', 'admin').send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('RETURN_VARIANT_UNMATCHED');

    const after = await getProduct();
    expect(after.variants.length).toBe(variantsBefore);
    expect(after.stock).toBe(stockBefore);
  });

  it('hàng trả DAMAGED không cộng tồn nên không bị chặn bởi quy tắc này', async () => {
    const res = await request(app)
      .post('/api/v1/returns')
      .set('x-user-id', 'admin')
      .send({
        orderId,
        type: 'RETURN',
        refundMethod: 'CASH',
        note: 'Hàng lỗi, không nhập kho',
        returnItems: [{ productId, color: 'Đỏ', quantity: 1, condition: 'DAMAGED' }],
      });
    expect(res.status).toBe(201);
  });
});
