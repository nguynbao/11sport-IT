import { BSON } from 'mongodb';
import type { Migration } from '../types';
import { buildVariantKey, normalizeToCompactUpperCode } from '../../shared/productCode';
import { resolveExistingVariantSpec } from '../../services/inventory/warehouseFloor.rules';

const NAME = '20261203000005-fix-variant-refs-categories-and-dup-restored';
const BACKUP_COL = '_migration_fix_refs_backup';
const PRIOR_MIG = '20261203000003-restore-deleted-products-and-sync-refs';

// Tên màu tiếng Anh trên sản phẩm cũ -> tên màu biến thể tiếng Việt
const COLOR_EN_VI: Record<string, string> = { RED: 'Đỏ', PINK: 'Hồng', BLUE: 'Xanh Dương' };

/**
 * 1. Đưa color/size của chứng từ cũ (đơn, phiếu nhập, phiếu trả, sổ kho) về ĐÚNG biến thể hiện có
 *    khi ánh xạ được DUY NHẤT một biến thể (tránh tạo biến thể ma khi trả hàng).
 * 2. Sửa danh mục các sản phẩm "Băng đầu" khôi phục nhầm vào Vợt -> Phụ kiện thời trang.
 * 3. Gộp sản phẩm khôi phục trùng với sản phẩm đang bán (RPM V2-Red -> RPM V2 / Đỏ).
 */
const migration: Migration = {
  description:
    'Remap color/size chứng từ cũ về biến thể hiện có, sửa danh mục SP khôi phục, gộp SP khôi phục trùng',

  async up({ db, log, write }) {
    const backup = db.collection(BACKUP_COL);
    const prodCol = db.collection('products');
    const catCol = db.collection('categories');
    let products = await prodCol.find({}).toArray();

    const saveBackup = async (kind: string, collection: string, doc: any) => {
      await backup.replaceOne(
        { __migrationName: NAME, kind, collection, docId: doc._id },
        { __migrationName: NAME, kind, collection, docId: doc._id, originalDoc: doc },
        { upsert: true }
      );
    };
    const snapshot = (doc: any) => BSON.deserialize(BSON.serialize(doc));

    // ---- 3. Gộp SP khôi phục trùng mã với SP đang bán ----
    const idMap = new Map<string, { to: any; color: string; size: string }>();
    for (const dup of products) {
      if (dup.status !== 'INACTIVE' || !dup.__migratedBy?.[PRIOR_MIG]?.created) continue;
      const m = /^(.+?)OLD[A-Z0-9]{4}$/.exec(String(dup.code || ''));
      if (!m) continue;
      const live = products.find((p) => p.code === m[1] && p.status === 'ACTIVE');
      if (!live) continue;
      const tail = String(dup.name || '').split('-').pop() || '';
      const viColor = COLOR_EN_VI[normalizeToCompactUpperCode(tail)];
      const variant = (live.variants || []).find(
        (v: any) => viColor && normalizeToCompactUpperCode(v.color) === normalizeToCompactUpperCode(viColor)
      );
      if (!variant) {
        log(`Bỏ qua gộp ${dup.code}: không tìm thấy biến thể màu tương ứng trên ${live.code}`);
        continue;
      }
      idMap.set(String(dup._id), { to: live, color: variant.color, size: variant.size || '' });
    }

    const remapDup = (line: any): boolean => {
      const t = idMap.get(String(line?.productId || ''));
      if (!t) return false;
      line.productId = String(t.to._id);
      if (!line.legacyCode) line.legacyCode = line.productCode;
      line.productCode = t.to.code;
      line.color = t.color;
      line.size = t.size;
      return true;
    };

    // ---- 1. Remap color/size về biến thể hiện có ----
    const prodById = new Map<string, any>(products.map((p) => [String(p._id), p]));
    const stats: Record<string, number> = {};
    const fixLine = (line: any, withVariantCode = false): boolean => {
      if (!line || !(line.color || line.size)) return false;
      const p = prodById.get(String(line.productId || ''));
      if (!p) return false;
      const key = buildVariantKey(line.color, line.size);
      if ((p.variants || []).some((v: any) => v.variantKey === key)) return false;
      const spec = resolveExistingVariantSpec(p, line.color, line.size);
      if (!spec.matched) return false;
      line.color = spec.color;
      line.size = spec.size;
      if (withVariantCode) {
        const v = (p.variants || []).find((x: any) => x.variantKey === buildVariantKey(spec.color, spec.size));
        if (v && line.variantCode && line.variantCode !== v.variantCode) {
          if (!line.legacyVariantCode) line.legacyVariantCode = line.variantCode;
          line.variantCode = v.variantCode;
          line.barcode = v.variantCode;
        }
      }
      return true;
    };

    const collections: { name: string; mutate: (d: any) => boolean }[] = [
      { name: 'orders', mutate: (d) => (d.items || []).map((it: any) => remapDup(it) || fixLine(it)).some(Boolean) },
      { name: 'importreceipts', mutate: (d) => (d.items || []).map((it: any) => remapDup(it) || fixLine(it, true)).some(Boolean) },
      {
        name: 'returnexchanges',
        mutate: (d) =>
          [...(d.returnItems || []), ...(d.exchangeItems || [])].map((it: any) => remapDup(it) || fixLine(it)).some(Boolean),
      },
      { name: 'stockmovements', mutate: (d) => remapDup(d) || fixLine(d) },
      {
        name: 'promotions',
        mutate: (d) => [...(d.conditionProducts || []), ...(d.giftItems || [])].map((it: any) => remapDup(it)).some(Boolean),
      },
    ];

    for (const col of collections) {
      const c = db.collection(col.name);
      const docs = await c.find({}).toArray();
      let n = 0;
      for (const doc of docs) {
        const original = snapshot(doc);
        if (!col.mutate(doc)) continue;
        n += 1;
        await write(`Chuẩn hoá biến thể trên ${col.name} (${doc.orderCode || doc.code || doc.referenceCode || doc._id})`, async () => {
          await saveBackup('ref', col.name, original);
          const { _id, ...rest } = doc;
          await c.replaceOne({ _id }, rest);
        });
      }
      stats[col.name] = n;
    }

    // Xoá SP khôi phục trùng sau khi đã remap
    for (const [dupId, t] of idMap) {
      const dup = prodById.get(dupId);
      await write(`Gộp ${dup.code} vào ${t.to.code} (${t.color}) và xoá bản trùng`, async () => {
        await saveBackup('product_deleted', 'products', snapshot(dup));
        await prodCol.deleteOne({ _id: dup._id });
      });
    }

    // ---- 2. Danh mục "Băng đầu" ----
    products = await prodCol.find({}).toArray();
    const targetCat = await catCol.findOne({ code: 'PKTHOITRANG' });
    let catFixed = 0;
    if (targetCat) {
      for (const p of products) {
        if (p.status !== 'INACTIVE' || !p.__migratedBy?.[PRIOR_MIG]?.created) continue;
        if (!/^băng đầu/i.test(String(p.name || '')) || String(p.categoryId) === String(targetCat._id)) continue;
        catFixed += 1;
        await write(`Sửa danh mục ${p.code} (${p.name}) -> ${targetCat.name}`, async () => {
          await saveBackup('product_replace', 'products', snapshot(p));
          await prodCol.updateOne(
            { _id: p._id },
            { $set: { categoryId: String(targetCat._id), categoryCode: targetCat.code, categoryName: targetCat.name } }
          );
        });
      }
    }

    log(
      `Hoàn tất: remap biến thể ${JSON.stringify(stats)}, gộp ${idMap.size} SP trùng, sửa danh mục ${catFixed} SP`
    );
  },

  async down({ db, write }) {
    const backup = db.collection(BACKUP_COL);
    const recs = await backup.find({ __migrationName: NAME }).toArray();
    for (const r of recs) {
      const { _id, ...rest } = r.originalDoc;
      if (r.kind === 'product_deleted') {
        await write(`Khôi phục SP ${rest.code}`, () => db.collection('products').replaceOne({ _id }, rest, { upsert: true }));
      } else {
        await write(`Hoàn tác ${r.collection} ${_id}`, () => db.collection(r.collection).replaceOne({ _id }, rest));
      }
    }
    await write('Xoá bản sao lưu tạm của migration 0005', () => backup.deleteMany({ __migrationName: NAME }));
  },
};

export default migration;
