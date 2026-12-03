import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { connectDatabase, clearDatabase, disconnectDatabase } from '../src/config/db';
import { seedDatabaseIfNeeded } from '../src/config/seed';

const app = createApp();

describe('Consignment 2hand Rackets API Tests', () => {
  let adminToken = '';
  let salesToken = '';
  let accountantToken = '';
  let marketingToken = '';
  let racket1Id = '';
  let racket2Id = '';
  let pendingRacketId = '';

  beforeAll(async () => {
    process.env.FORCE_MEMORY_DB = 'true';
    await connectDatabase();
    await clearDatabase();
    await seedDatabaseIfNeeded();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    adminToken = adminLogin.body.data.token;

    const salesLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'sales1', password: '123456' });
    salesToken = salesLogin.body.data.token;

    const accountantLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'accountant1', password: '123456' });
    accountantToken = accountantLogin.body.data.token;

    const marketingLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'marketing1', password: '123456' });
    marketingToken = marketingLogin.body.data.token;
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('1. Rejects unauthenticated requests and enforces role-based access', async () => {
    const unauth = await request(app).get('/api/v1/consignment-rackets');
    expect(unauth.status).toBe(401);
    expect(unauth.body.code).toBe('UNAUTHORIZED');

    // MARKETING cannot view
    const mktRes = await request(app)
      .get('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${marketingToken}`);
    expect(mktRes.status).toBe(403);
    expect(mktRes.body.code).toBe('FORBIDDEN');

    // ACCOUNTANT can view, cannot create
    const accView = await request(app)
      .get('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accView.status).toBe(200);

    const accCreate = await request(app)
      .post('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        name: 'Astrox 100ZZ',
        brand: 'Yonex',
        price: 3200000,
        ownerName: 'Anh Minh',
        ownerPhone: '0901234567',
      });
    expect(accCreate.status).toBe(403);

    // SALES cannot create
    const salesCreate = await request(app)
      .post('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        name: 'Astrox 100ZZ',
        brand: 'Yonex',
        price: 3200000,
        ownerName: 'Anh Minh',
        ownerPhone: '0901234567',
      });
    expect(salesCreate.status).toBe(403);
  });

  it('2. Creates rackets with sequential codes and validates input', async () => {
    const invalidPrice = await request(app)
      .post('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Astrox 77 Pro',
        brand: 'Yonex',
        price: 0,
        ownerName: 'Anh Hùng',
        ownerPhone: '0909111222',
      });
    expect(invalidPrice.status).toBe(400);
    expect(invalidPrice.body.code).toBe('VALIDATION_ERROR');

    const r1 = await request(app)
      .post('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Astrox 100ZZ 4U',
        brand: 'Yonex',
        price: 3500000,
        ownerName: 'Nguyễn Văn A',
        ownerPhone: '0901111111',
        note: 'Còn mới 95%',
        status: 'ON_SALE',
      });
    expect(r1.status).toBe(201);
    expect(r1.body.data.code).toBe('VT2H-0001');
    expect(r1.body.data.status).toBe('ON_SALE');
    expect(r1.body.data.history).toHaveLength(1);
    racket1Id = r1.body.data._id;

    const r2 = await request(app)
      .post('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Halbertec 8000',
        brand: 'Lining',
        price: 2400000,
        ownerName: 'Trần Thị B',
        ownerPhone: '0902222222',
        status: 'ON_SALE',
      });
    expect(r2.status).toBe(201);
    expect(r2.body.data.code).toBe('VT2H-0002');
    racket2Id = r2.body.data._id;

    const r3 = await request(app)
      .post('/api/v1/consignment-rackets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Auraspeed 100X',
        brand: 'Victor',
        price: 2900000,
        ownerName: 'Lê Văn C',
        ownerPhone: '0903333333',
      });
    expect(r3.status).toBe(201);
    expect(r3.body.data.code).toBe('VT2H-0003');
    expect(r3.body.data.status).toBe('PENDING');
    pendingRacketId = r3.body.data._id;
  });

  it('3. Lists, filters, searches, and paginates with accurate meta', async () => {
    const paged = await request(app)
      .get('/api/v1/consignment-rackets?status=ON_SALE&page=1&pageSize=1')
      .set('Authorization', `Bearer ${salesToken}`);
    expect(paged.status).toBe(200);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.pagination).toMatchObject({
      page: 1,
      pageSize: 1,
      total: 2,
      totalPages: 2,
      hasNext: true,
    });
    expect(paged.body.meta.totalRackets).toBe(3);
    expect(paged.body.meta.onSaleCount).toBe(2);
    expect(paged.body.meta.pendingCount).toBe(1);
    expect(paged.body.meta.onSaleValue).toBe(5900000);

    const searchRes = await request(app)
      .get('/api/v1/consignment-rackets?search=Halbertec')
      .set('Authorization', `Bearer ${salesToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].code).toBe('VT2H-0002');
  });

  it('4. Updates racket price and records change in history', async () => {
    const upd = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 3300000, note: 'Giảm giá nhẹ' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.price).toBe(3300000);
    expect(upd.body.data.history).toHaveLength(2);
    expect(upd.body.data.history[1].note).toContain('3500000');

    const detail = await request(app)
      .get(`/api/v1/consignment-rackets/${racket1Id}`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data._id).toBe(racket1Id);

    const missing = await request(app)
      .get('/api/v1/consignment-rackets/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('RACKET_NOT_FOUND');
  });

  it('5. Enforces status transitions, RESERVED validation, and SALES-only-SOLD rule', async () => {
    // SALES cannot reserve
    const salesReserve = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}/status`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ status: 'RESERVED', reservedFor: { name: 'Khách', phone: '0900000000' } });
    expect(salesReserve.status).toBe(403);
    expect(salesReserve.body.code).toBe('FORBIDDEN');

    // ADMIN RESERVED without name/phone -> 400
    const badReserve = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'RESERVED' });
    expect(badReserve.status).toBe(400);
    expect(badReserve.body.code).toBe('VALIDATION_ERROR');

    // ADMIN ON_SALE -> RESERVED -> ON_SALE (clears reservedFor)
    const reserveOk = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'RESERVED',
        reservedFor: { name: 'Khách A', phone: '0988777666', deposit: 500000 },
      });
    expect(reserveOk.status).toBe(200);
    expect(reserveOk.body.data.status).toBe('RESERVED');
    expect(reserveOk.body.data.reservedFor).toMatchObject({
      name: 'Khách A',
      phone: '0988777666',
      deposit: 500000,
    });

    const unreserve = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ON_SALE' });
    expect(unreserve.status).toBe(200);
    expect(unreserve.body.data.reservedFor).toBeNull();

    // Invalid transition: PENDING -> SOLD -> 400
    const invalidTrans = await request(app)
      .patch(`/api/v1/consignment-rackets/${pendingRacketId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SOLD' });
    expect(invalidTrans.status).toBe(400);
    expect(invalidTrans.body.code).toBe('INVALID_STATUS_TRANSITION');

    // SALES marks ON_SALE -> SOLD -> 200
    const salesSold = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}/status`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ status: 'SOLD' });
    expect(salesSold.status).toBe(200);
    expect(salesSold.body.data.status).toBe('SOLD');
    expect(salesSold.body.data.soldAt).toBeTruthy();

    // Editing SOLD racket -> 400 RACKET_LOCKED
    const editLocked = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 3000000 });
    expect(editLocked.status).toBe(400);
    expect(editLocked.body.code).toBe('RACKET_LOCKED');

    // ADMIN marks SOLD -> PAID_OUT
    const paidOut = await request(app)
      .patch(`/api/v1/consignment-rackets/${racket1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'PAID_OUT' });
    expect(paidOut.status).toBe(200);
    expect(paidOut.body.data.paidOutAt).toBeTruthy();
  });

  it('6. Deletes only PENDING rackets and restricts delete to CEO/ADMIN', async () => {
    const salesDel = await request(app)
      .delete(`/api/v1/consignment-rackets/${pendingRacketId}`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(salesDel.status).toBe(403);

    const delNonPending = await request(app)
      .delete(`/api/v1/consignment-rackets/${racket2Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delNonPending.status).toBe(400);
    expect(delNonPending.body.code).toBe('RACKET_LOCKED');

    const delPending = await request(app)
      .delete(`/api/v1/consignment-rackets/${pendingRacketId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delPending.status).toBe(200);
    expect(delPending.body.data.deleted).toBe(true);
  });
});
