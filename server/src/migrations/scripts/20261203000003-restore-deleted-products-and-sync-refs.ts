import { ObjectId } from 'mongodb';
import type { Migration } from '../types';

const NAME = '20261203000003-restore-deleted-products-and-sync-refs';

function inferCategoryByCodePrefix(
  productCode: string,
  categories: any[]
): any {
  const upper = String(productCode || '').trim().toUpperCase();
  const findByCode = (c: string) => categories.find((x) => x.code === c);
  if (upper.startsWith('PK')) return findByCode('PKTHOITRANG') || categories[0];
  if (upper.startsWith('BL')) return findByCode('BALOTUI') || categories[0];
  if (upper.startsWith('V')) return findByCode('VOT') || categories[0];
  if (upper.startsWith('G')) return findByCode('GIAY') || categories[0];
  if (upper.startsWith('B')) return findByCode('BONGTHIDAU') || categories[0];
  if (upper.startsWith('P')) return findByCode('PHUKIEN') || categories[0];
  if (upper.startsWith('A') || upper.startsWith('T') || upper.startsWith('Q')) {
    return findByCode('AOQUANVAYPHUKIEN') || categories[0];
  }
  return categories[0];
}

/**
 * 1. Khôi phục bản ghi danh mục (status: INACTIVE, stock: 0) với đúng _id gốc cho các sản phẩm
 *    đã bị xoá cứng trước đây nhưng vẫn đang được tham chiếu bởi đơn hàng / phiếu nhập / phiếu trả.
 * 2. Đồng bộ productCode mới lên bảng promotions và staffCode hiện hành lên bảng attendances.
 * 3. Chuẩn hoá các dòng chưa tick xác nhận (isConfirmed = false, actualQuantity > 0) trên phiếu nhập
 *    COMPLETED về actualQuantity = 0 và xoá các movement IMPORT có quantityChange = 0 rác.
 */
const migration: Migration = {
  description:
    'Khôi phục danh mục INACTIVE cho SP đã xoá cứng, đồng bộ mã trên promotions/attendances và dọn dòng phiếu nhập rác',

  async up({ db, log, write }) {
    const prodCol = db.collection('products');
    const catCol = db.collection('categories');
    const ordCol = db.collection('orders');
    const impCol = db.collection('importreceipts');
    const retCol = db.collection('returnexchanges');
    const promoCol = db.collection('promotions');
    const staffCol = db.collection('staffs');
    const attCol = db.collection('attendances');
    const movCol = db.collection('stockmovements');

    const [products, categories, orders, receipts, returns, promos, staffs] = await Promise.all([
      prodCol.find({}).toArray(),
      catCol.find({}).toArray(),
      ordCol.find({}).toArray(),
      impCol.find({}).toArray(),
      retCol.find({}).toArray(),
      promoCol.find({}).toArray(),
      staffCol.find({}).toArray(),
    ]);

    const prodById = new Map<string, any>(products.map((p) => [String(p._id), p]));
    const existingCodes = new Set<string>(
      products.map((p) => String(p.code || '').trim().toUpperCase()).filter(Boolean)
    );
    const catById = new Map<string, any>(categories.map((c) => [String(c._id), c]));

    // 1. Thu thập thông tin các sản phẩm đã bị xoá cứng nhưng còn chứng từ tham chiếu
    interface OrphanSpec {
      id: string;
      code: string;
      name: string;
      unit: string;
      sellingPrice: number;
      costPrice: number;
      categoryId: string;
      earliestAt: Date;
    }
    const orphanMap = new Map<string, OrphanSpec>();
    const collectOrphan = (
      pidRaw: unknown,
      info: {
        code?: string;
        name?: string;
        unit?: string;
        sellingPrice?: number;
        costPrice?: number;
        categoryId?: string;
        at?: Date;
      }
    ) => {
      const pid = String(pidRaw || '').trim();
      if (!/^[0-9a-fA-F]{24}$/.test(pid) || prodById.has(pid)) return;
      const cur = orphanMap.get(pid) || {
        id: pid,
        code: '',
        name: '',
        unit: 'Cái',
        sellingPrice: 0,
        costPrice: 0,
        categoryId: '',
        earliestAt: info.at ? new Date(info.at) : new Date(),
      };
      if (!cur.code && info.code) cur.code = String(info.code).trim().toUpperCase();
      if (!cur.name && info.name) {
        cur.name = String(info.name).replace(/\s*\(Màu:.*\)\s*$/i, '').trim() || String(info.name).trim();
      }
      if (info.unit && (!cur.unit || cur.unit === 'Cái')) cur.unit = String(info.unit).trim();
      if (Number(info.sellingPrice) > 0 && cur.sellingPrice <= 0) {
        cur.sellingPrice = Math.round(Number(info.sellingPrice));
      }
      if (Number(info.costPrice) > 0 && cur.costPrice <= 0) {
        cur.costPrice = Math.round(Number(info.costPrice));
      }
      if (!cur.categoryId && info.categoryId && catById.has(String(info.categoryId))) {
        cur.categoryId = String(info.categoryId);
      }
      if (info.at && new Date(info.at) < cur.earliestAt) {
        cur.earliestAt = new Date(info.at);
      }
      orphanMap.set(pid, cur);
    };

    for (const o of orders) {
      for (const it of Array.isArray(o.items) ? o.items : []) {
        collectOrphan(it.productId, {
          code: it.productCode,
          name: it.productName,
          unit: it.unit,
          sellingPrice: it.originalUnitPrice || it.unitPrice,
          costPrice: it.unitCost,
          at: o.createdAt,
        });
      }
    }
    for (const r of returns) {
      for (const it of [...(r.returnItems || []), ...(r.exchangeItems || [])]) {
        collectOrphan(it.productId, {
          code: it.productCode,
          name: it.productName,
          unit: it.unit,
          sellingPrice: it.unitPrice,
          costPrice: it.unitCost,
          at: r.createdAt,
        });
      }
    }
    // Chỉ bổ sung thông tin giá vốn / danh mục từ phiếu nhập cho các SP đã bán/trả ở trên (không tạo lại các dòng nháp chưa từng bán)
    for (const r of receipts) {
      for (const it of Array.isArray(r.items) ? r.items : []) {
        const pid = String(it?.productId || '').trim();
        if (!orphanMap.has(pid)) continue;
        collectOrphan(pid, {
          code: it.productCode,
          name: it.productName,
          unit: it.unit,
          sellingPrice: it.sellingPrice,
          costPrice: it.costPrice,
          categoryId: it.categoryId || r.defaultCategoryId,
          at: r.createdAt,
        });
      }
    }

    let restoredProducts = 0;
    for (const spec of orphanMap.values()) {
      const cat =
        (spec.categoryId && catById.get(spec.categoryId)) ||
        inferCategoryByCodePrefix(spec.code, categories);
      let finalCode = spec.code || `OLD${spec.id.slice(-6).toUpperCase()}`;
      if (existingCodes.has(finalCode)) {
        finalCode = `${finalCode}OLD${spec.id.slice(-4).toUpperCase()}`;
      }
      existingCodes.add(finalCode);

      const now = new Date();
      const doc: Record<string, unknown> = {
        _id: new ObjectId(spec.id),
        code: finalCode,
        name: spec.name || finalCode,
        brand: '',
        modelName: '',
        categoryId: cat ? String(cat._id) : '',
        categoryCode: cat ? String(cat.code) : 'PHUKIEN',
        categoryName: cat ? String(cat.name) : 'Phụ kiện vợt',
        unit: spec.unit || 'Cái',
        sellingPrice: spec.sellingPrice,
        costPrice: spec.costPrice,
        barcode: finalCode,
        variants: [],
        stockFloor1: 0,
        stockFloor2: 0,
        stock: 0,
        note: 'Khôi phục tự động (INACTIVE) từ lịch sử chứng từ để bảo toàn đối soát',
        status: 'INACTIVE',
        createdAt: spec.earliestAt,
        updatedAt: now,
        __migratedBy: { [NAME]: { created: true } },
      };

      restoredProducts += 1;
      await write(`Khôi phục SP INACTIVE ${finalCode} (${spec.id})`, () =>
        prodCol.insertOne(doc as any)
      );
      prodById.set(spec.id, doc);
    }

    // 2A. Đồng bộ productCode hiện hành lên promotions
    let syncedPromos = 0;
    for (const pr of promos) {
      if (pr.__migratedBy?.[NAME]) continue;
      let changed = false;
      const nextCondProds = Array.isArray(pr.conditionProducts)
        ? pr.conditionProducts.map((cp: any) => {
            const p = prodById.get(String(cp?.productId || ''));
            if (p && p.code && p.code !== cp.productCode) {
              changed = true;
              return {
                ...cp,
                legacyCode: cp.legacyCode || cp.productCode,
                productCode: p.code,
                productName: p.name || cp.productName,
              };
            }
            return cp;
          })
        : pr.conditionProducts;

      const nextGiftItems = Array.isArray(pr.giftItems)
        ? pr.giftItems.map((g: any) => {
            const p = prodById.get(String(g?.productId || ''));
            if (p && p.code && p.code !== g.productCode) {
              changed = true;
              return {
                ...g,
                legacyCode: g.legacyCode || g.productCode,
                productCode: p.code,
                productName: p.name || g.productName,
              };
            }
            return g;
          })
        : pr.giftItems;

      if (changed) {
        syncedPromos += 1;
        await write(`Đồng bộ productCode trên khuyến mãi ${pr.code}`, () =>
          promoCol.updateOne(
            { _id: pr._id },
            {
              $set: {
                conditionProducts: nextCondProds,
                giftItems: nextGiftItems,
                [`__migratedBy.${NAME}`]: {
                  conditionProducts: pr.conditionProducts,
                  giftItems: pr.giftItems,
                },
              },
            }
          )
        );
      }
    }

    // 2B. Đồng bộ staffCode hiện hành lên attendances
    const staffById = new Map<string, any>(staffs.map((s) => [String(s._id), s]));
    const attendances = await attCol.find({}).toArray();
    let syncedAtts = 0;
    for (const att of attendances) {
      if (att.__migratedBy?.[NAME]) continue;
      const st = staffById.get(String(att.staffId || ''));
      if (st && st.code && st.code !== att.staffCode) {
        syncedAtts += 1;
        await write(`Chấm công ${att.date} ${att.staffName}: ${att.staffCode} -> ${st.code}`, () =>
          attCol.updateOne(
            { _id: att._id },
            {
              $set: {
                staffCode: st.code,
                [`__migratedBy.${NAME}`]: { oldStaffCode: att.staffCode },
              },
            }
          )
        );
      }
    }

    // 3A. Chuẩn hoá dòng chưa xác nhận (isConfirmed = false, actualQuantity > 0) trên phiếu COMPLETED
    let fixedReceipts = 0;
    for (const r of receipts) {
      if (r.status !== 'COMPLETED' || r.__migratedBy?.[NAME]) continue;
      const items = Array.isArray(r.items) ? r.items : [];
      const hasUnconfirmedQty = items.some(
        (it: any) => !it.isConfirmed && Number(it.actualQuantity) > 0
      );
      if (!hasUnconfirmedQty) continue;

      const nextItems = items.map((it: any) => {
        if (!it.isConfirmed && Number(it.actualQuantity) > 0) {
          const prevNote = String(it.discrepancyNote || '').trim();
          const cleanNote =
            !prevNote || prevNote === 'Khớp đủ'
              ? `Chưa xác nhận kiểm (SL ghi nhận ban đầu: ${it.actualQuantity}) — chưa nhập kho`
              : prevNote;
          return {
            ...it,
            actualQuantity: 0,
            discrepancyNote: cleanNote,
          };
        }
        return it;
      });

      fixedReceipts += 1;
      await write(`Chuẩn hoá dòng chưa xác nhận trên phiếu nhập ${r.code}`, () =>
        impCol.updateOne(
          { _id: r._id },
          {
            $set: {
              items: nextItems,
              [`__migratedBy.${NAME}`]: { oldItems: r.items },
            },
          }
        )
      );
    }

    // 3B. Xoá các movement IMPORT có quantityChange = 0 rác (lưu bản sao vào _migration_backups để có thể khôi phục khi down)
    const zeroMovements = await movCol.find({ type: 'IMPORT', quantityChange: 0 }).toArray();
    if (zeroMovements.length > 0) {
      const backupCol = db.collection('_migration_zero_movements_backup');
      await write(`Sao lưu & dọn ${zeroMovements.length} bút toán IMPORT quantityChange = 0`, async () => {
        await backupCol.bulkWrite(
          zeroMovements.map((m) => ({
            replaceOne: {
              filter: { _id: m._id },
              replacement: { ...m, __migrationName: NAME },
              upsert: true,
            },
          }))
        );
        await movCol.deleteMany({ _id: { $in: zeroMovements.map((m) => m._id) } });
      });
    }

    log(
      `Hoàn tất: khôi phục ${restoredProducts} SP INACTIVE, đồng bộ ${syncedPromos} KM, ${syncedAtts} chấm công, ${fixedReceipts} phiếu nhập, dọn ${zeroMovements.length} movement 0`
    );
  },

  async down({ db, write }) {
    const prodCol = db.collection('products');
    const promoCol = db.collection('promotions');
    const attCol = db.collection('attendances');
    const impCol = db.collection('importreceipts');
    const movCol = db.collection('stockmovements');
    const backupCol = db.collection('_migration_zero_movements_backup');

    await write('Xoá các SP INACTIVE được khôi phục tự động', () =>
      prodCol.deleteMany({ [`__migratedBy.${NAME}.created`]: true })
    );

    for await (const pr of promoCol.find({ [`__migratedBy.${NAME}`]: { $exists: true } })) {
      const snap = pr.__migratedBy[NAME];
      await write(`Hoàn tác mã trên KM ${pr.code}`, () =>
        promoCol.updateOne(
          { _id: pr._id },
          {
            $set: {
              conditionProducts: snap.conditionProducts,
              giftItems: snap.giftItems,
            },
            $unset: { [`__migratedBy.${NAME}`]: '' },
          }
        )
      );
    }

    for await (const att of attCol.find({ [`__migratedBy.${NAME}`]: { $exists: true } })) {
      const oldCode = att.__migratedBy[NAME]?.oldStaffCode;
      await write(`Hoàn tác staffCode chấm công ${att._id}`, () =>
        attCol.updateOne(
          { _id: att._id },
          {
            $set: { staffCode: oldCode },
            $unset: { [`__migratedBy.${NAME}`]: '' },
          }
        )
      );
    }

    for await (const r of impCol.find({ [`__migratedBy.${NAME}`]: { $exists: true } })) {
      const oldItems = r.__migratedBy[NAME]?.oldItems;
      await write(`Hoàn tác phiếu nhập ${r.code}`, () =>
        impCol.updateOne(
          { _id: r._id },
          {
            $set: { items: oldItems },
            $unset: { [`__migratedBy.${NAME}`]: '' },
          }
        )
      );
    }

    const backedUp = await backupCol.find({ __migrationName: NAME }).toArray();
    if (backedUp.length > 0) {
      await write(`Khôi phục ${backedUp.length} movement quantityChange = 0`, async () => {
        const docs = backedUp.map(({ __migrationName, ...rest }) => rest);
        await movCol.insertMany(docs);
        await backupCol.deleteMany({ __migrationName: NAME });
      });
    }
  },
};

export default migration;
