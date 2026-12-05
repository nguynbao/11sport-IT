import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import {
  connectDatabase,
  clearDatabase,
  disconnectDatabase,
  customerRepo,
  productRepo,
  stockMovementRepo,
} from '../src/config/db';
import { seedDatabaseIfNeeded } from '../src/config/seed';
import { OrderModel } from '../src/models/Order';
import { hashPassword } from '../src/shared/auth';
import { staffRepo } from '../src/repositories';

const app = createApp();

describe('CMS Quản lý Bill nâng cao: Dời ngày, Thêm Bill theo ngày chọn & Chỉnh sửa Bill', () => {
  let adminToken = '';
  let ceoToken = '';
  let accountantToken = '';
  let hrToken = '';
  let salesToken = '';
  let salesStaffId = '';
  let prodAId = '';
  let prodBId = '';

  beforeAll(async () => {
    process.env.FORCE_MEMORY_DB = 'true';
    await connectDatabase();
    await clearDatabase();
    await seedDatabaseIfNeeded();

    // Đăng nhập admin & sales1 mặc định từ seed
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    adminToken = adminLogin.body.data.token;

    const salesLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'sales1', password: '123456' });
    salesToken = salesLogin.body.data.token;
    salesStaffId = salesLogin.body.data.user._id;

    // Tạo thêm CEO, ACCOUNTANT, HR để kiểm thử phân quyền đầy đủ
    await staffRepo.create({
      code: 'NV_CEO_TEST',
      username: 'ceo_bill_test',
      passwordHash: hashPassword('123456'),
      fullName: 'Giám Đốc 11Sport',
      role: 'CEO',
      department: 'OFFICE',
      status: 'ACTIVE',
    });
    await staffRepo.create({
      code: 'NV_ACC_TEST',
      username: 'acc_bill_test',
      passwordHash: hashPassword('123456'),
      fullName: 'Kế Toán Trưởng',
      role: 'ACCOUNTANT',
      department: 'OFFICE',
      status: 'ACTIVE',
    });
    await staffRepo.create({
      code: 'NV_HR_TEST',
      username: 'hr_bill_test',
      passwordHash: hashPassword('123456'),
      fullName: 'Nhân Sự HR',
      role: 'HR',
      department: 'OFFICE',
      status: 'ACTIVE',
    });

    const ceoLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ceo_bill_test', password: '123456' });
    ceoToken = ceoLogin.body.data.token;

    const accLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'acc_bill_test', password: '123456' });
    accountantToken = accLogin.body.data.token;

    const hrLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'hr_bill_test', password: '123456' });
    hrToken = hrLogin.body.data.token;

    // Tạo danh mục & 2 sản phẩm tại Kho Tầng 1
    const catRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'VOT_TEST', name: 'Vợt Thi Đấu', skuCode: 'VT', status: 'ACTIVE' });
    const catId = catRes.body.data._id;

    // Sản phẩm A có đúng 3 cây ở Kho Tầng 1 (để test kịch bản mua sạch kho rồi sửa đơn)
    const prodARes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Vợt Yonex Astrox 100ZZ (VTYONEX100ZZ)',
        categoryId: catId,
        unit: 'Cây',
        quantity: 3,
        targetWarehouse: 'FLOOR_1',
        sellingPrice: 1000000,
        costPrice: 600000,
      });
    prodAId = prodARes.body.data._id;

    // Sản phẩm B có 10 cái ở Kho Tầng 1
    const prodBRes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Quấn Cán Yonex AC102 (PKYONEXAC102)',
        categoryId: catId,
        unit: 'Cuộn',
        quantity: 10,
        targetWarehouse: 'FLOOR_1',
        sellingPrice: 100000,
        costPrice: 50000,
      });
    prodBId = prodBRes.body.data._id;
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('TC-BILL-08: OrderSchema cấu hình createdAt immutable=false để cập nhật được ngày trên MongoDB', () => {
    const createdAtPath = OrderModel.schema.path('createdAt') as any;
    expect(createdAtPath).toBeDefined();
    expect(createdAtPath.options?.immutable).toBe(false);
  });

  it('TC-BILL-01 & TC-BILL-07: Chặn SALES/HR thao tác quản trị bill (403) và bắt buộc reason / ngày hợp lệ (400)', async () => {
    // SALES tạo đơn chọn ngày -> 403
    const salesBackdate = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        orderDate: '2026-11-15',
        reason: 'Sales tự lùi ngày',
        customerName: 'Khách Lẻ',
        customerPhone: '0901000111',
        paymentMethod: 'CASH',
        items: [{ productId: prodBId, quantity: 1 }],
      });
    expect(salesBackdate.status).toBe(403);

    // Tạo 1 đơn chuẩn bởi SALES để thử quyền dời/sửa
    const normalOrderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customerName: 'Khách Chuẩn',
        customerPhone: '0901000222',
        paymentMethod: 'CASH',
        items: [{ productId: prodBId, quantity: 1 }],
      });
    expect(normalOrderRes.status).toBe(201);
    const ordId = normalOrderRes.body.data._id;

    // SALES & HR dời ngày -> 403
    const salesMove = await request(app)
      .patch(`/api/v1/orders/${ordId}/date`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ orderDate: '2026-11-10', reason: 'Thử dời ngày' });
    expect(salesMove.status).toBe(403);

    const hrEdit = await request(app)
      .patch(`/api/v1/orders/${ordId}/admin-edit`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ note: 'HR sửa đơn', reason: 'Thử sửa bill' });
    expect(hrEdit.status).toBe(403);

    // ACCOUNTANT thiếu reason -> 400 EDIT_REASON_REQUIRED
    const missingReason = await request(app)
      .patch(`/api/v1/orders/${ordId}/date`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ orderDate: '2026-11-10', reason: ' ' });
    expect(missingReason.status).toBe(400);
    expect(missingReason.body.code).toBe('EDIT_REASON_REQUIRED');

    // Ngày lịch không tồn tại (2026-02-31) -> 400 INVALID_ORDER_DATE
    const invalidDate = await request(app)
      .patch(`/api/v1/orders/${ordId}/date`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ orderDate: '2026-02-31', reason: 'Kiểm tra ngày sai' });
    expect(invalidDate.status).toBe(400);
    expect(invalidDate.body.code).toBe('INVALID_ORDER_DATE');
  });

  it('TC-BILL-02 & TC-BILL-03: Tạo bill vào ngày chọn, gán Sales, và Dời ngày làm dịch chuyển đúng Báo cáo Doanh thu', async () => {
    // ACCOUNTANT tạo bù bill vào ngày 2026-11-20 (Ca 1, 10:15) gán cho nhân viên sales1
    const createBackdated = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        orderDate: '2026-11-20',
        orderTime: '10:15',
        shiftCode: 'SHIFT_1',
        soldByStaffId: salesStaffId,
        reason: 'Sales quên bấm bill khách mua sáng 20/11',
        customerName: 'Anh Minh Bù Bill',
        customerPhone: '0905888999',
        paymentMethod: 'BANKING',
        items: [{ productId: prodBId, quantity: 2 }],
      });

    expect(createBackdated.status).toBe(201);
    const bill = createBackdated.body.data;
    expect(bill.shiftDate).toBe('2026-11-20');
    expect(bill.shiftCode).toBe('SHIFT_1');
    expect(bill.createdBy).toBe(salesStaffId);
    expect(bill.totalAmount).toBe(200000);
    expect(bill.editLogs).toHaveLength(1);
    expect(bill.editLogs[0].action).toBe('CREATE_CUSTOM_DATE');

    // Kiểm tra Dashboard doanh thu ngày 2026-11-20 có đúng 200.000 VND
    const revNov20 = await request(app)
      .get('/api/v1/reports/revenue-dashboard?from=2026-11-20&to=2026-11-20')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(revNov20.status).toBe(200);
    expect(revNov20.body.data.summary.orderRevenue).toBe(200000);

    // Kiểm tra báo cáo hoạt động nhân viên ngày 2026-11-20 ghi nhận cho sales1
    const actNov20 = await request(app)
      .get(`/api/v1/reports/staff-activity?from=2026-11-20&to=2026-11-20&staffId=${salesStaffId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(actNov20.status).toBe(200);
    expect(actNov20.body.data.sales).toHaveLength(1);
    expect(actNov20.body.data.sales[0].amount).toBe(200000);

    // Bây giờ CEO dời bill đó từ 2026-11-20 sang 2026-11-18 (Ca 2, 19:00)
    const moveRes = await request(app)
      .patch(`/api/v1/orders/${bill._id}/date`)
      .set('Authorization', `Bearer ${ceoToken}`)
      .send({
        orderDate: '2026-11-18',
        orderTime: '19:00',
        shiftCode: 'SHIFT_2',
        reason: 'Đối soát sao kê ngân hàng thực nhận ngày 18/11',
      });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.data.shiftDate).toBe('2026-11-18');
    expect(moveRes.body.data.shiftCode).toBe('SHIFT_2');
    expect(moveRes.body.data.editLogs).toHaveLength(2);
    expect(moveRes.body.data.editLogs[1].action).toBe('MOVE_DATE');

    // Ngày 2026-11-20 phải về 0 VND, ngày 2026-11-18 phải lên 200.000 VND
    const revNov20After = await request(app)
      .get('/api/v1/reports/revenue-dashboard?from=2026-11-20&to=2026-11-20')
      .set('Authorization', `Bearer ${ceoToken}`);
    expect(revNov20After.body.data.summary.orderRevenue).toBe(0);

    const revNov18After = await request(app)
      .get('/api/v1/reports/revenue-dashboard?from=2026-11-18&to=2026-11-18')
      .set('Authorization', `Bearer ${ceoToken}`);
    expect(revNov18After.body.data.summary.orderRevenue).toBe(200000);

    // Lọc danh sách đơn theo khoảng ngày from/to
    const listFiltered = await request(app)
      .get('/api/v1/orders?from=2026-11-18&to=2026-11-18')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(listFiltered.status).toBe(200);
    expect(listFiltered.body.data.map((o: any) => o._id)).toContain(bill._id);
  });

  it('TC-BILL-04: Cho phép chọn ngày tương lai khi tạo bill hoặc dời ngày bill', async () => {
    const futureOrder = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${ceoToken}`)
      .send({
        orderDate: '2027-01-15',
        orderTime: '19:30',
        shiftCode: 'SHIFT_2',
        reason: 'Ghi nhận đơn đặt cọc trước ngày khai giải 15/01/2027',
        customerName: 'Khách Đặt Giải',
        customerPhone: '0912333444',
        paymentMethod: 'CASH',
        items: [{ productId: prodBId, quantity: 1 }],
      });

    expect(futureOrder.status).toBe(201);
    expect(futureOrder.body.data.shiftDate).toBe('2027-01-15');
    expect(futureOrder.body.data.shiftCode).toBe('SHIFT_2');
    const createdDt = new Date(futureOrder.body.data.createdAt);
    expect(createdDt.getFullYear()).toBe(2027);
    expect(createdDt.getMonth()).toBe(0);
    expect(createdDt.getDate()).toBe(15);
    expect(createdDt.getHours()).toBe(19);
    expect(createdDt.getMinutes()).toBe(30);
  });

  it('TC-BILL-05: Chỉnh sửa bill PAID khi tồn Kho Tầng 1 = 0, tự động bù trừ tồn kho & tổng chi tiêu khách hàng', async () => {
    // Mua hết sạch 3 cây prodA (tồn T1 từ 3 -> 0)
    const buyAllRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customerName: 'Khách Mua Vợt',
        customerPhone: '0988777666',
        paymentMethod: 'CASH',
        items: [{ productId: prodAId, quantity: 3 }],
      });
    expect(buyAllRes.status).toBe(201);
    const orderId = buyAllRes.body.data._id;
    expect(buyAllRes.body.data.totalAmount).toBe(3000000);

    const prodAAfterBuy = await productRepo.findById(prodAId);
    expect(prodAAfterBuy?.stockFloor1).toBe(0);

    const prodBBeforeEdit = await productRepo.findById(prodBId);
    const bFloor1Before = Number(prodBBeforeEdit?.stockFloor1 || 0);

    // ACCOUNTANT sửa bill: giảm prodA từ 3 -> 1 (+2 hoàn về T1), thêm prodB 2 cuộn (-2 trừ khỏi T1), đổi CASH -> BANKING
    const editRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        paymentMethod: 'BANKING',
        items: [
          { productId: prodAId, quantity: 1 },
          { productId: prodBId, quantity: 2 },
        ],
        reason: 'Sales bấm nhầm 3 cây vợt, thực tế khách mua 1 vợt + 2 quấn cán CK',
      });

    expect(editRes.status).toBe(200);
    const updated = editRes.body.data;
    expect(updated.totalAmount).toBe(1200000); // 1*1.000.000 + 2*100.000
    expect(updated.paymentMethod).toBe('BANKING');
    expect(updated.editLogs).toHaveLength(1);
    expect(updated.editLogs[0].action).toBe('EDIT_BILL');

    // Kiểm tra tồn kho Tầng 1 sau khi bù trừ
    const prodAAfterEdit = await productRepo.findById(prodAId);
    const prodBAfterEdit = await productRepo.findById(prodBId);
    expect(prodAAfterEdit?.stockFloor1).toBe(2);
    expect(prodBAfterEdit?.stockFloor1).toBe(bFloor1Before - 2);

    // Kiểm tra StockMovement có đủ bút toán hoàn (+2) và xuất thêm (-2)
    const movements = await stockMovementRepo.find({ referenceId: orderId });
    const restoreMove = movements.find(
      (m) => String(m.productId) === String(prodAId) && m.quantityChange === 2
    );
    const addMove = movements.find(
      (m) => String(m.productId) === String(prodBId) && m.quantityChange === -2
    );
    expect(restoreMove).toBeDefined();
    expect(addMove).toBeDefined();

    // Kiểm tra Customer.totalSpent cập nhật từ 3.000.000 -> 1.200.000
    const customer = await customerRepo.findOne({ phone: '0988777666' });
    expect(customer?.totalSpent).toBe(1200000);
  });

  it('TC-BILL-06: Đơn đã phát sinh Trả hàng 1 phần hoặc Thu nợ chỉ cho Dời ngày & sửa khách/ghi chú, chặn sửa SP/tiền', async () => {
    // Tạo đơn có 2 cuộn prodB
    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Khách Sẽ Trả Hàng',
        customerPhone: '0977111222',
        paymentMethod: 'CASH',
        items: [{ productId: prodBId, quantity: 2 }],
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data._id;

    // Thực hiện trả lại 1 cuộn trên CMS
    const retRes = await request(app)
      .post('/api/v1/returns')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        orderId,
        type: 'RETURN',
        refundMethod: 'CASH',
        note: 'Khách trả bớt 1 cuộn',
        returnItems: [{ lineIndex: 0, productId: prodBId, quantity: 1, condition: 'GOOD' }],
      });
    expect(retRes.status).toBe(201);

    // 1. Cho phép dời ngày bình thường
    const moveLockedRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/date`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        orderDate: '2026-11-25',
        shiftCode: 'SHIFT_1',
        reason: 'Dời về đúng ngày bán gốc',
      });
    expect(moveLockedRes.status).toBe(200);
    expect(moveLockedRes.body.data.shiftDate).toBe('2026-11-25');

    // 2. Cho phép sửa tên khách & ghi chú qua admin-edit
    const metaEditRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/admin-edit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Khách Đã Cập Nhật Tên',
        note: 'Đã đối soát hoàn 1 cuộn',
        reason: 'Bổ sung họ tên khách hàng',
      });
    expect(metaEditRes.status).toBe(200);
    expect(metaEditRes.body.data.customerName).toBe('Khách Đã Cập Nhật Tên');

    // 3. Chặn sửa sản phẩm hoặc phương thức thanh toán -> 400 ORDER_LOCKED_BY_RETURN_OR_DEBT
    const blockedFinancialRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/admin-edit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentMethod: 'BANKING',
        reason: 'Thử đổi PTTT trên đơn đã trả hàng',
      });
    expect(blockedFinancialRes.status).toBe(400);
    expect(blockedFinancialRes.body.code).toBe('ORDER_LOCKED_BY_RETURN_OR_DEBT');
  });

  it('TC-BILL-09: Đổi biến thể cùng SP, đổi hẳn sang SP khác + Quà tặng + Phí thẻ + Dời ngày tự cập nhật chuẩn Kho Tầng 1 & Doanh thu/COGS/Lãi gộp', async () => {
    // Tạo sản phẩm Giày có 2 biến thể Màu/Size với giá bán & giá vốn khác nhau
    const catListRes = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${adminToken}`);
    const catId = catListRes.body.data[0]._id;

    const brandRes = await request(app)
      .post('/api/v1/brands')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'ASI',
        name: 'Asics Test',
        categoryIds: [catId],
        status: 'ACTIVE',
      });
    expect(brandRes.status).toBe(201);

    const shoeCreateRes = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: catId,
        brandId: brandRes.body.data._id,
        versionName: 'Gel Resolution 9',
        versionCode: 'RES9',
        unit: 'Đôi',
        sellingPrice: 2000000,
        costPrice: 1200000,
        variants: [
          {
            color: 'Đỏ',
            colorCode: 'DO',
            size: '40',
            sellingPrice: 2000000,
            costPrice: 1200000,
            stockFloor1: 2,
            stockFloor2: 0,
          },
          {
            color: 'Xanh',
            colorCode: 'XA',
            size: '41',
            sellingPrice: 2200000,
            costPrice: 1300000,
            stockFloor1: 3,
            stockFloor2: 0,
          },
        ],
      });
    expect(shoeCreateRes.status).toBe(201);
    const shoeId = shoeCreateRes.body.data._id;

    // Bước 1: Tạo bill ngày 2026-12-02 mua 1 đôi Đỏ - Size 40 (2.000.000, giá vốn 1.200.000)
    const createBillRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        orderDate: '2026-12-02',
        orderTime: '11:00',
        shiftCode: 'SHIFT_1',
        reason: 'Tạo bill kiểm thử đổi biến thể & sản phẩm',
        customerName: 'Khách Đổi Loại SP',
        customerPhone: '0933444555',
        paymentMethod: 'CASH',
        items: [{ productId: shoeId, color: 'Đỏ', size: '40', quantity: 1 }],
      });
    expect(createBillRes.status).toBe(201);
    const billId = createBillRes.body.data._id;

    let shoeDoc = await productRepo.findById(shoeId);
    expect(shoeDoc?.variants?.find((v: any) => v.size === '40')?.stockFloor1).toBe(1);
    expect(shoeDoc?.variants?.find((v: any) => v.size === '41')?.stockFloor1).toBe(3);

    // Bước 2: Sửa Bill đổi sang biến thể khác cùng sản phẩm (Đỏ-40 -> Xanh-41, giá 2.200.000, vốn 1.300.000)
    const swapVariantRes = await request(app)
      .patch(`/api/v1/orders/${billId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        items: [{ productId: shoeId, color: 'Xanh', size: '41', quantity: 1 }],
        reason: 'Sales chọn nhầm size 40 màu Đỏ, khách thực lấy size 41 màu Xanh',
      });
    expect(swapVariantRes.status).toBe(200);
    expect(swapVariantRes.body.data.totalAmount).toBe(2200000);

    shoeDoc = await productRepo.findById(shoeId);
    // Đỏ-40 được hoàn trả về 2, Xanh-41 bị trừ từ 3 xuống 2
    expect(shoeDoc?.variants?.find((v: any) => v.size === '40')?.stockFloor1).toBe(2);
    expect(shoeDoc?.variants?.find((v: any) => v.size === '41')?.stockFloor1).toBe(2);

    const revDec02AfterVar = await request(app)
      .get('/api/v1/reports/revenue-dashboard?from=2026-12-02&to=2026-12-02')
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(revDec02AfterVar.body.data.summary.orderRevenue).toBe(2200000);
    expect(revDec02AfterVar.body.data.summary.cogs).toBe(1300000);
    expect(revDec02AfterVar.body.data.summary.grossProfit).toBe(900000);

    // Bước 3: Thử sửa sang số lượng vượt quá tồn Kho Tầng 1 -> Phải chặn 400 và rollback nguyên vẹn tồn kho
    const overStockRes = await request(app)
      .patch(`/api/v1/orders/${billId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        items: [{ productId: prodAId, quantity: 999 }],
        reason: 'Thử vượt tồn kho Tầng 1',
      });
    expect(overStockRes.status).toBe(400);
    expect(overStockRes.body.code).toBe('INSUFFICIENT_STOCK');
    shoeDoc = await productRepo.findById(shoeId);
    expect(shoeDoc?.variants?.find((v: any) => v.size === '41')?.stockFloor1).toBe(2); // Không bị cộng thừa

    // Bước 4: Đổi hẳn từ Giày sang SP khác (1 Vợt prodA 1.000.000 + 1 Quấn cán prodB TẶNG) + Giảm bill 10% + Thẻ phí 2% + Dời ngày sang 2026-12-03
    const prodABefore = (await productRepo.findById(prodAId))!.stockFloor1;
    const prodBBefore = (await productRepo.findById(prodBId))!.stockFloor1;

    const swapProductAndDateRes = await request(app)
      .patch(`/api/v1/orders/${billId}/admin-edit`)
      .set('Authorization', `Bearer ${ceoToken}`)
      .send({
        orderDate: '2026-12-03',
        orderTime: '18:45',
        shiftCode: 'SHIFT_2',
        paymentMethod: 'CARD',
        hasCardFee: true,
        cardFeePercent: 2,
        billDiscountType: 'PERCENT',
        billDiscountValue: 10,
        items: [
          { productId: prodAId, quantity: 1 },
          { productId: prodBId, quantity: 1, isGift: true },
        ],
        reason: 'Đổi sang đúng mã Vợt khách mua + tặng quấn cán + dời sang ngày 03/12 quẹt thẻ',
      });
    expect(swapProductAndDateRes.status).toBe(200);
    // Subtotal = 1.000.000, giảm bill 10% = 100.000 -> còn 900.000; phí thẻ 2% = 18.000 -> Tổng thanh toán = 918.000
    expect(swapProductAndDateRes.body.data.totalAmount).toBe(918000);
    expect(swapProductAndDateRes.body.data.cardFee).toBe(18000);

    // Kiểm tra Kho Tầng 1: Giày Xanh-41 hoàn về đủ 3; Vợt prodA giảm 1; Quấn cán prodB giảm 1
    shoeDoc = await productRepo.findById(shoeId);
    expect(shoeDoc?.variants?.find((v: any) => v.size === '41')?.stockFloor1).toBe(3);
    expect((await productRepo.findById(prodAId))!.stockFloor1).toBe(prodABefore - 1);
    expect((await productRepo.findById(prodBId))!.stockFloor1).toBe(prodBBefore - 1);

    // Kiểm tra Báo cáo Tồn kho kỳ (closingStock từ Sổ kho StockMovement khớp 100% currentStock thực tế)
    const invRep = await request(app)
      .get('/api/v1/inventory/report')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(invRep.status).toBe(200);
    for (const row of invRep.body.data) {
      expect(row.closingStock).toBe(row.currentStock);
    }

    // Kiểm tra Dashboard Doanh thu: Ngày 02/12 về 0đ; Ngày 03/12 khớp toàn bộ chỉ số kế toán
    const revDec02 = await request(app)
      .get('/api/v1/reports/revenue-dashboard?from=2026-12-02&to=2026-12-02')
      .set('Authorization', `Bearer ${ceoToken}`);
    expect(revDec02.body.data.summary.orderRevenue).toBe(0);
    expect(revDec02.body.data.summary.actualRevenue).toBe(0);

    const revDec03 = await request(app)
      .get('/api/v1/reports/revenue-dashboard?from=2026-12-03&to=2026-12-03')
      .set('Authorization', `Bearer ${ceoToken}`);
    const s03 = revDec03.body.data.summary;
    expect(s03.grossRevenue).toBe(1100000); // 1.000.000 SP bán + 100.000 giá niêm yết quà tặng
    expect(s03.billDiscountTotal).toBe(100000);
    expect(s03.orderRevenue).toBe(900000); // Doanh thu đơn chưa tính phí thẻ
    expect(s03.cardFeeCollected).toBe(18000); // Phí thẻ tách riêng
    expect(s03.actualRevenue).toBe(900000); // Thực thu bán hàng không gồm phí thẻ
    expect(s03.giftRetailValue).toBe(100000); // Giảm trừ quà tặng
    expect(s03.cogs).toBe(650000); // Giá vốn Vợt (600k) + Quấn cán tặng (50k)
    expect(s03.grossProfit).toBe(150000); // 900.000 - 100.000 - 650.000 = 150.000
  });

  it('TC-BILL-10 (PR Review): Đồng bộ Customer.lastOrderAt khi dời ngày lùi/tiến và ghi chi tiết đổi chiết khấu dù tổng tiền không đổi', async () => {
    // Tạo khách hàng mới với 1 đơn ngày 2026-11-25 có giảm giá dòng 10% (100.000 - 10.000 = 90.000)
    const createRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        orderDate: '2026-11-25',
        orderTime: '14:00',
        shiftCode: 'SHIFT_1',
        reason: 'Tạo đơn kiểm thử PR review',
        customerName: 'Khách Kiểm Toán Chiết Khấu',
        customerPhone: '0966555444',
        paymentMethod: 'CASH',
        items: [
          {
            productId: prodBId,
            quantity: 1,
            discountType: 'PERCENT',
            discountValue: 10,
          },
        ],
      });
    expect(createRes.status).toBe(201);
    const ordId = createRes.body.data._id;
    expect(createRes.body.data.totalAmount).toBe(90000);

    let cust = await customerRepo.findOne({ phone: '0966555444' });
    expect(new Date(cust!.lastOrderAt!).toISOString().slice(0, 10)).toBe('2026-11-25');

    // 1. Dời ngày LÙI về 2026-10-05 qua PATCH /orders/:id/date -> Customer.lastOrderAt phải lùi về 2026-10-05
    const moveBackRes = await request(app)
      .patch(`/api/v1/orders/${ordId}/date`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        orderDate: '2026-10-05',
        orderTime: '10:00',
        shiftCode: 'SHIFT_1',
        reason: 'Dời lùi ngày để kiểm tra đồng bộ lastOrderAt',
      });
    expect(moveBackRes.status).toBe(200);
    cust = await customerRepo.findOne({ phone: '0966555444' });
    expect(cust?.lastOrderAt).toBeTruthy();
    expect(new Date(cust!.lastOrderAt!).getFullYear()).toBe(2026);
    expect(new Date(cust!.lastOrderAt!).getMonth()).toBe(9); // Tháng 10 (0-indexed = 9)
    expect(new Date(cust!.lastOrderAt!).getDate()).toBe(5);

    // 2. Đổi chiết khấu dòng 10% -> 0%, bù bằng chiết khấu Bill 10% (tổng tiền vẫn giữ nguyên 90.000 VND!) + dời sang 2026-12-08
    const swapDiscRes = await request(app)
      .patch(`/api/v1/orders/${ordId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        orderDate: '2026-12-08',
        orderTime: '15:30',
        shiftCode: 'SHIFT_1',
        billDiscountType: 'PERCENT',
        billDiscountValue: 10,
        items: [
          {
            productId: prodBId,
            quantity: 1,
            discountType: 'NONE',
            discountValue: 0,
          },
        ],
        reason: 'Chuyển giảm giá từ dòng SP sang giảm tổng Bill',
      });
    expect(swapDiscRes.status).toBe(200);
    expect(swapDiscRes.body.data.totalAmount).toBe(90000); // Tổng tiền không đổi

    const lastLog =
      swapDiscRes.body.data.editLogs[swapDiscRes.body.data.editLogs.length - 1];
    const joinedChanges = (lastLog.changes || []).join(' | ');
    expect(joinedChanges).toContain('Sản phẩm:');
    expect(joinedChanges).toContain('Giảm giá dòng:');
    expect(joinedChanges).toContain('Giảm giá Bill:');

    // Và Customer.lastOrderAt phải tiến lên 2026-12-08
    cust = await customerRepo.findOne({ phone: '0966555444' });
    expect(new Date(cust!.lastOrderAt!).getMonth()).toBe(11); // Tháng 12
    expect(new Date(cust!.lastOrderAt!).getDate()).toBe(8);
  });

  it('TC-BILL-11 (PR Review P1): Không xóa splitPayments khi sửa bill OTHER và kiểm tra khớp đối soát ca computeShiftOrdersSummary', async () => {
    // 1. Tạo bill PAID dùng phương thức OTHER: 1.000.000 = Chuyển khoản 700.000 + Tiền mặt 300.000
    const createSplitRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        orderDate: '2026-12-10',
        orderTime: '10:30',
        shiftCode: 'SHIFT_1',
        reason: 'Tạo bill tách thanh toán kiểm thử P1',
        customerName: 'Khách Tách Thanh Toán',
        customerPhone: '0977888999',
        paymentMethod: 'OTHER',
        paymentMethodDetail: 'Chuyển khoản: 700.000 + Tiền mặt: 300.000',
        splitPayments: [
          { method: 'BANKING', amount: 700000 },
          { method: 'CASH', amount: 300000 },
        ],
        items: [{ productId: prodAId, quantity: 1 }],
      });
    expect(createSplitRes.status).toBe(201);
    const splitOrderId = createSplitRes.body.data._id;

    // 2. Sửa bill trong CMS (vẫn gửi items nhưng không truyền splitPayments mới, tổng tiền không đổi, dời sang 2026-12-11)
    const editSameTotalRes = await request(app)
      .patch(`/api/v1/orders/${splitOrderId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        orderDate: '2026-12-11',
        orderTime: '11:15',
        shiftCode: 'SHIFT_1',
        items: [{ productId: prodAId, quantity: 1 }],
        reason: 'Dời ngày bill tách thanh toán qua Sửa Bill CMS',
      });
    expect(editSameTotalRes.status).toBe(200);
    expect(editSameTotalRes.body.data.splitPayments).toEqual([
      { method: 'BANKING', amount: 700000 },
      { method: 'CASH', amount: 300000 },
    ]);

    // Kiểm tra đối soát ca ngày 2026-12-11 giữ nguyên 700k CK + 300k Tiền mặt (không bị dồn thành 1.000k Tiền mặt)
    const shiftSummaryRes = await request(app)
      .get('/api/v1/orders/current-shift?date=2026-12-11&shiftCode=SHIFT_1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(shiftSummaryRes.status).toBe(200);
    expect(shiftSummaryRes.body.meta.summary.bankingTotal).toBe(700000);
    expect(shiftSummaryRes.body.meta.summary.cashTotal).toBe(300000);

    // 3. Nếu đổi sản phẩm làm thay đổi tổng tiền (1.100.000) mà KHÔNG cập nhật splitPayments -> Phải chặn 400 SPLIT_PAYMENT_MISMATCH & giữ nguyên tồn kho
    const prodBBeforeFail = (await productRepo.findById(prodBId))!.stockFloor1;
    const mismatchRes = await request(app)
      .patch(`/api/v1/orders/${splitOrderId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 1 },
          { productId: prodBId, quantity: 1 },
        ],
        reason: 'Thêm sản phẩm nhưng quên cập nhật tách thanh toán',
      });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.code).toBe('SPLIT_PAYMENT_MISMATCH');
    expect((await productRepo.findById(prodBId))!.stockFloor1).toBe(prodBBeforeFail);

    // 4. Nếu truyền splitPayments rỗng [] làm mất phân bổ cũ -> Phải chặn 400 SPLIT_PAYMENT_REQUIRED
    const emptySplitsRes = await request(app)
      .patch(`/api/v1/orders/${splitOrderId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        items: [{ productId: prodAId, quantity: 1 }],
        splitPayments: [],
        reason: 'Thử xóa trắng splitPayments',
      });
    expect(emptySplitsRes.status).toBe(400);
    expect(emptySplitsRes.body.code).toBe('SPLIT_PAYMENT_REQUIRED');

    // 5. Cập nhật đồng thời items (1.100.000) + splitPayments mới (CK 800k + Thẻ 200k + Công nợ 100k) -> Thành công & khớp đối soát ca
    const updateSplitsRes = await request(app)
      .patch(`/api/v1/orders/${splitOrderId}/admin-edit`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 1 },
          { productId: prodBId, quantity: 1 },
        ],
        splitPayments: [
          { method: 'BANKING', amount: 800000 },
          { method: 'CARD', amount: 200000 },
          { method: 'DEBT', amount: 100000 },
        ],
        reason: 'Bổ sung quấn cán và cập nhật phân bổ thanh toán mới',
      });
    expect(updateSplitsRes.status).toBe(200);
    expect(updateSplitsRes.body.data.totalAmount).toBe(1100000);
    expect(updateSplitsRes.body.data.paidAmount).toBe(1000000);
    expect(updateSplitsRes.body.data.debtAmount).toBe(100000);

    const shiftAfterUpdateRes = await request(app)
      .get('/api/v1/orders/current-shift?date=2026-12-11&shiftCode=SHIFT_1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(shiftAfterUpdateRes.body.meta.summary.totalRevenue).toBe(1100000);
    expect(shiftAfterUpdateRes.body.meta.summary.bankingTotal).toBe(800000);
    expect(shiftAfterUpdateRes.body.meta.summary.cardTotal).toBe(200000);
    expect(shiftAfterUpdateRes.body.meta.summary.cashTotal).toBe(0);
    expect(shiftAfterUpdateRes.body.meta.summary.debtTotal).toBe(100000);
  });
});
