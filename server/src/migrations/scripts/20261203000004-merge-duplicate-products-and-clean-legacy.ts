import { BSON } from 'mongodb';
import type { Migration } from '../types';
import {
  buildRootCode,
  buildVariantKey,
  buildVariantSku,
  normalizeToCompactUpperCode,
  suggestColorCode,
} from '../../shared/productCode';

const NAME = '20261203000004-merge-duplicate-products-and-clean-legacy';
const BACKUP_COL = '_migration_merge_dups_backup';

interface MergeSpec {
  keepCode: string;
  mergeCode: string;
  brandCode: string;
  brandName: string;
  versionName: string;
  versionCode: string;
}

const MERGE_SPECS: MergeSpec[] = [
  {
    keepCode: 'TPILI701246',
    mergeCode: 'TPILI701245',
    brandCode: 'PILI',
    brandName: 'Pili',
    versionName: 'Chân váy A phối viền lẻ',
    versionCode: 'APVLE',
  },
  {
    keepCode: 'TPILI940221',
    mergeCode: 'TPILI350145',
    brandCode: 'PILI',
    brandName: 'Pili',
    versionName: 'Đầm xếp ly bản vai nhỏ',
    versionCode: 'XLYBVN',
  },
  {
    keepCode: 'AKAMITO262650',
    mergeCode: 'AKAMITO262640',
    brandCode: 'KMT',
    brandName: 'Kamito',
    versionName: 'Áo Tshirt Thể thao Unisex V1',
    versionCode: 'TTTUV1',
  },
  {
    keepCode: 'AKAMITO263926',
    mergeCode: 'AKAMITO263924',
    brandCode: 'KMT',
    brandName: 'Kamito',
    versionName: 'Áo T-shirt pickleball Kamito sport',
    versionCode: 'TSPS',
  },
  {
    keepCode: 'AKAMITO262740',
    mergeCode: 'AKAMITO262750',
    brandCode: 'KMT',
    brandName: 'Kamito',
    versionName: 'Áo Polo Nam Dominus 2 Pro',
    versionCode: 'PND2P',
  },
];

/**
 * 1. Gỡ mã cũ VGEARBOX111470 bị trùng trên các vợt Gearbox (vợt không dán mã cũ nên gỡ để triệt tiêu xung đột).
 * 2. Gộp 5 cặp sản phẩm trùng tên về quy chuẩn mã mới v5.0 (CateCode + BrandCode + VersionCode),
 *    cộng dồn tồn kho biến thể, lưu đầy đủ legacyCodes & legacyVariantCodes, cập nhật toàn bộ
 *    6 bảng tham chiếu (orders, stockmovements, importreceipts, returnexchanges, promotions, shifthandovers)
 *    và tính lại chuỗi số dư (balanceBefore/balanceAfter) trên sổ kho của sản phẩm vừa gộp.
 */
const migration: Migration = {
  description:
    'Gộp 5 cặp sản phẩm trùng tên về mã chuẩn v5.0 và gỡ xung đột legacyCode VGEARBOX111470',

  async up({ db, log, write }) {
    const prodCol = db.collection('products');
    const brandCol = db.collection('brands');
    const catCol = db.collection('categories');
    const backupCol = db.collection(BACKUP_COL);

    const [allProducts, brands, categories] = await Promise.all([
      prodCol.find({}).toArray(),
      brandCol.find({}).toArray(),
      catCol.find({}).toArray(),
    ]);

    const saveBackup = async (docs: Record<string, any>[]) => {
      if (docs.length === 0) return;
      await backupCol.bulkWrite(
        docs.map((doc) => ({
          replaceOne: {
            filter: { __migrationName: doc.__migrationName, kind: doc.kind, docId: doc.docId },
            replacement: doc,
            upsert: true,
          },
        }))
      );
    };
    const brandByCode = new Map<string, any>(brands.map((b) => [String(b.code).toUpperCase(), b]));
    const catById = new Map<string, any>(categories.map((c) => [String(c._id), c]));

    // 1. Gỡ legacyCode VGEARBOX111470 bị trùng (vợt không dán tem cũ)
    const gbCollide = allProducts.filter(
      (p) =>
        p.legacyCode === 'VGEARBOX111470' ||
        (Array.isArray(p.legacyCodes) && p.legacyCodes.includes('VGEARBOX111470'))
    );
      if (gbCollide.length > 1) {
        for (const p of gbCollide) {
          await write(`Gỡ legacyCode VGEARBOX111470 trùng trên ${p.code}`, async () => {
            const existingGbBackup = await backupCol.findOne({
              __migrationName: NAME,
              kind: 'product_replace',
              docId: p._id,
            });
            if (!existingGbBackup) {
              await saveBackup([
                {
                  __migrationName: NAME,
                  kind: 'product_replace',
                  docId: p._id,
                  originalDoc: p,
                },
              ]);
            }
            const nextLegacies = (Array.isArray(p.legacyCodes) ? p.legacyCodes : []).filter(
              (c: string) => c !== 'VGEARBOX111470'
            );
            const updateOps: Record<string, any> = {};
            if (nextLegacies.length > 0) {
              updateOps.$set = {
                legacyCode: nextLegacies[0],
                legacyCodes: nextLegacies,
              };
            } else {
              updateOps.$unset = { legacyCode: '', legacyCodes: '' };
            }
            await prodCol.updateOne({ _id: p._id }, updateOps);
          });
        }
      }

      // 2. Lập kế hoạch gộp 5 cặp sản phẩm trùng tên về mã mới (hỗ trợ resume nếu lần chạy trước dở dang)
      const existingBackups = await backupCol.find({ __migrationName: NAME }).toArray();
      const backupReplaceByCode = new Map<string, any>();
      const backupInsertByCode = new Map<string, any>();
      const backedUpRefKeys = new Set<string>();
      const backedUpMovementIds = new Set<string>();
      for (const b of existingBackups) {
        if (b.kind === 'product_replace' && b.originalDoc?.code) {
          backupReplaceByCode.set(String(b.originalDoc.code).toUpperCase(), b.originalDoc);
        } else if (b.kind === 'product_insert' && b.originalDoc?.code) {
          backupInsertByCode.set(String(b.originalDoc.code).toUpperCase(), b.originalDoc);
        } else if (b.kind === 'ref_replace' && b.collection && b.docId) {
          backedUpRefKeys.add(`${b.collection}:${String(b.docId)}`);
        } else if (b.kind === 'movement_replace' && b.docId) {
          backedUpMovementIds.add(String(b.docId));
        }
      }

      const idMap = new Map<string, string>(); // oldProductId -> keepProductId
      const rootByOldId = new Map<string, string>(); // oldProductId -> newRootCode
      const rootByOldCode = new Map<string, string>(); // oldRootCode -> newRootCode
      const varMapByKey = new Map<string, string>(); // `${oldPid}|${variantKey}` -> newVariantCode
      const varMapByOldVarCode = new Map<string, string>(); // oldVariantCode -> newVariantCode
      const mergedKeepIds: string[] = [];
      const pendingDeletes: { _id: any; code: string }[] = [];

      for (const spec of MERGE_SPECS) {
        const keepOrigBackup = backupReplaceByCode.get(spec.keepCode.toUpperCase());
        const mergeOrigBackup = backupInsertByCode.get(spec.mergeCode.toUpperCase());
        const liveKeep = await prodCol.findOne({ code: spec.keepCode });
        const liveMerge = await prodCol.findOne({ code: spec.mergeCode });

        const keepProd = keepOrigBackup || liveKeep;
        const mergeProd = mergeOrigBackup || liveMerge;
        if (!keepProd || !mergeProd) {
          log(`Bỏ qua cặp ${spec.keepCode} + ${spec.mergeCode} (đã gộp hoặc không tìm thấy)`);
          continue;
        }

      const cat = catById.get(String(keepProd.categoryId));
      const cateCode = String(cat?.skuCode || 'A').trim().toUpperCase();
      let brand = brandByCode.get(spec.brandCode);
      if (!brand) {
        const now = new Date();
        const ins = await write(`Tạo brand ${spec.brandCode} (${spec.brandName})`, () =>
          brandCol.insertOne({
            code: spec.brandCode,
            name: spec.brandName,
            status: 'ACTIVE',
            aliases: [],
            categoryIds: [String(keepProd.categoryId)],
            isSystem: false,
            createdAt: now,
            updatedAt: now,
          })
        );
        brand = {
          _id: ins?.insertedId,
          code: spec.brandCode,
          name: spec.brandName,
        };
        brandByCode.set(spec.brandCode, brand);
      }

      const newRoot = buildRootCode(cateCode, spec.brandCode, spec.versionCode);
      const conflict = await prodCol.findOne({
        code: newRoot,
        _id: { $nin: [keepProd._id, mergeProd._id] },
      });
      if (conflict) {
        throw new Error(`Mã mới dự kiến ${newRoot} bị trùng với sản phẩm ${conflict.code}`);
      }

      const colorCodeByColorKey = new Map<string, string>();
      const usedColorCodes = new Set<string>();
      for (const src of [keepProd, mergeProd]) {
        for (const v of Array.isArray(src.variants) ? src.variants : []) {
          const cc = normalizeToCompactUpperCode(String(v.colorCode || ''));
          const ck = normalizeToCompactUpperCode(String(v.color || ''));
          if (cc && ck && !colorCodeByColorKey.has(ck)) {
            colorCodeByColorKey.set(ck, cc);
            usedColorCodes.add(cc);
          }
        }
      }

      const mergedVariantsMap = new Map<string, any>();
      for (const src of [keepProd, mergeProd]) {
        const srcId = String(src._id);
        for (const v of Array.isArray(src.variants) ? src.variants : []) {
          const color = String(v.color || '').trim();
          const size = String(v.size || '').trim();
          const vKey = buildVariantKey(color, size);
          const ck = normalizeToCompactUpperCode(color);
          let cc = '';
          if (ck) {
            cc = colorCodeByColorKey.get(ck) || '';
            if (!cc) {
              cc = suggestColorCode(color, usedColorCodes);
              colorCodeByColorKey.set(ck, cc);
              usedColorCodes.add(cc);
            }
          }
          const newVarCode = buildVariantSku(newRoot, cc, size);
          const oldVarCode = String(v.variantCode || v.barcode || '').trim().toUpperCase();
          if (oldVarCode) varMapByOldVarCode.set(oldVarCode, newVarCode);
          varMapByKey.set(`${srcId}|${vKey}`, newVarCode);

          const prevLegacySet = new Set<string>(
            [
              v.legacyVariantCode,
              ...(Array.isArray(v.legacyVariantCodes) ? v.legacyVariantCodes : []),
              oldVarCode,
            ]
              .map((x: any) => String(x || '').trim().toUpperCase())
              .filter((x: string) => Boolean(x) && x !== newVarCode)
          );

          const vf1 = Math.max(0, Math.round(Number(v.stockFloor1) || 0));
          const vf2 = Math.max(0, Math.round(Number(v.stockFloor2) || 0));
          const existing = mergedVariantsMap.get(vKey);

          if (existing) {
            existing.stockFloor1 += vf1;
            existing.stockFloor2 += vf2;
            existing.stock = existing.stockFloor1 + existing.stockFloor2;
            if ((!existing.colorHexes || existing.colorHexes.length === 0) && Array.isArray(v.colorHexes) && v.colorHexes.length > 0) {
              existing.colorHexes = v.colorHexes;
            }
            if (!existing.sellingPrice && v.sellingPrice) existing.sellingPrice = v.sellingPrice;
            if (!existing.costPrice && v.costPrice) existing.costPrice = v.costPrice;
            const mergedLeg = new Set<string>([
              ...(existing.legacyVariantCodes || []),
              ...prevLegacySet,
            ]);
            mergedLeg.delete(newVarCode);
            existing.legacyVariantCodes = Array.from(mergedLeg);
            if (!existing.legacyVariantCode && existing.legacyVariantCodes.length > 0) {
              existing.legacyVariantCode = existing.legacyVariantCodes[0];
            }
          } else {
            const legacyArr = Array.from(prevLegacySet);
            const rec: Record<string, any> = {
              variantKey: vKey,
              variantCode: newVarCode,
              barcode: newVarCode,
              color,
              colorHexes: Array.isArray(v.colorHexes) ? v.colorHexes : [],
              size,
              stockFloor1: vf1,
              stockFloor2: vf2,
              stock: vf1 + vf2,
            };
            if (cc) rec.colorCode = cc;
            if (v.sellingPrice !== undefined) rec.sellingPrice = v.sellingPrice;
            if (v.costPrice !== undefined) rec.costPrice = v.costPrice;
            if (legacyArr.length > 0) {
              rec.legacyVariantCode = legacyArr[0];
              rec.legacyVariantCodes = legacyArr;
            }
            mergedVariantsMap.set(vKey, rec);
          }
        }
      }

      const mergedVariants = Array.from(mergedVariantsMap.values());
      const f1 = mergedVariants.reduce((s, v) => s + v.stockFloor1, 0);
      const f2 = mergedVariants.reduce((s, v) => s + v.stockFloor2, 0);
      const rootLegacySet = new Set<string>(
        [
          keepProd.code,
          mergeProd.code,
          keepProd.legacyCode,
          mergeProd.legacyCode,
          ...(Array.isArray(keepProd.legacyCodes) ? keepProd.legacyCodes : []),
          ...(Array.isArray(mergeProd.legacyCodes) ? mergeProd.legacyCodes : []),
        ]
          .map((x: any) => String(x || '').trim().toUpperCase())
          .filter((x: string) => Boolean(x) && x !== newRoot)
      );
      const rootLegacyArr = Array.from(rootLegacySet);

      const keepId = String(keepProd._id);
      const mergeId = String(mergeProd._id);
      idMap.set(keepId, keepId);
      idMap.set(mergeId, keepId);
      rootByOldId.set(keepId, newRoot);
      rootByOldId.set(mergeId, newRoot);
      for (const lc of [keepProd.code, mergeProd.code, ...rootLegacyArr]) {
        if (lc) rootByOldCode.set(String(lc).toUpperCase(), newRoot);
      }
      mergedKeepIds.push(keepId);
      pendingDeletes.push({ _id: mergeProd._id, code: mergeProd.code });

      await write(
        `Gộp ${keepProd.code} + ${mergeProd.code} -> ${newRoot} (tồn: ${f1 + f2})`,
        async () => {
          const toBackup: Record<string, any>[] = [];
          if (!keepOrigBackup) {
            toBackup.push({
              __migrationName: NAME,
              kind: 'product_replace',
              docId: keepProd._id,
              originalDoc: keepProd,
            });
          }
          if (!mergeOrigBackup) {
            toBackup.push({
              __migrationName: NAME,
              kind: 'product_insert',
              docId: mergeProd._id,
              originalDoc: mergeProd,
            });
          }
          await saveBackup(toBackup);

          // Nếu mã mới vô tình trùng code của mergeProd đang còn sống trên DB, đổi tạm code mergeProd để tránh đụng unique index;
          // chỉ xoá hẳn mergeProd ở bước cuối cùng sau khi đã đồng bộ toàn bộ chứng từ & sổ kho.
          if (liveMerge && String(liveMerge.code || '').toUpperCase() === newRoot) {
            await prodCol.updateOne(
              { _id: mergeProd._id },
              {
                $set: {
                  code: `__MERGING_${String(mergeProd._id).toUpperCase()}`,
                  versionCode: `__M_${String(mergeProd._id).slice(-6).toUpperCase()}`,
                },
              }
            );
          }

          await prodCol.updateOne(
            { _id: keepProd._id },
            {
              $set: {
                code: newRoot,
                barcode: newRoot,
                brand: spec.brandName,
                brandId: brand?._id ? String(brand._id) : keepProd.brandId,
                brandCode: spec.brandCode,
                brandName: spec.brandName,
                versionName: spec.versionName,
                versionCode: spec.versionCode,
                legacyCode: rootLegacyArr[0] || keepProd.code,
                legacyCodes: rootLegacyArr,
                variants: mergedVariants,
                stockFloor1: f1,
                stockFloor2: f2,
                stock: f1 + f2,
                updatedAt: new Date(),
              },
            }
          );
        }
      );
    }

    if (mergedKeepIds.length === 0) {
      log('Không có cặp sản phẩm nào cần gộp');
      return;
    }

    // 3. Đồng bộ 6 bảng tham chiếu về sản phẩm mã mới
    const remapLine = (line: any, withVariant = false): boolean => {
      if (!line || typeof line !== 'object') return false;
      let changed = false;
      const oldPid = String(line.productId || '');
      const oldCodeUpper = String(line.productCode || '').trim().toUpperCase();
      const targetPid = oldPid ? idMap.get(oldPid) : undefined;
      const targetRoot =
        (oldPid && rootByOldId.get(oldPid)) || rootByOldCode.get(oldCodeUpper);

      if (targetPid && targetPid !== oldPid) {
        line.productId = targetPid;
        changed = true;
      }
      if (targetRoot && oldCodeUpper && oldCodeUpper !== targetRoot) {
        if (!line.legacyCode) line.legacyCode = line.productCode;
        line.productCode = targetRoot;
        changed = true;
      }
      if (withVariant && (targetPid || targetRoot)) {
        const vKey = buildVariantKey(line.color, line.size);
        const oldVarUpper = String(line.variantCode || '').trim().toUpperCase();
        const nextVar =
          (oldPid && varMapByKey.get(`${oldPid}|${vKey}`)) ||
          varMapByOldVarCode.get(oldVarUpper);
        if (nextVar && oldVarUpper !== nextVar) {
          if (oldVarUpper && !line.legacyVariantCode) {
            line.legacyVariantCode = line.variantCode;
          }
          line.variantCode = nextVar;
          line.barcode = nextVar;
          changed = true;
        }
      }
      return changed;
    };

    const refCollections: { name: string; mutate: (doc: any) => boolean }[] = [
      {
        name: 'orders',
        mutate: (d) => (d.items || []).map((it: any) => remapLine(it)).some(Boolean),
      },
      {
        name: 'importreceipts',
        mutate: (d) => (d.items || []).map((it: any) => remapLine(it, true)).some(Boolean),
      },
      {
        name: 'returnexchanges',
        mutate: (d) =>
          [...(d.returnItems || []), ...(d.exchangeItems || [])]
            .map((it: any) => remapLine(it))
            .some(Boolean),
      },
      {
        name: 'promotions',
        mutate: (d) => {
          let c = [...(d.conditionProducts || []), ...(d.giftItems || [])]
            .map((it: any) => remapLine(it))
            .some(Boolean);
          if (Array.isArray(d.conditionProductIds)) {
            const next = Array.from(
              new Set(d.conditionProductIds.map((id: any) => idMap.get(String(id)) || String(id)))
            );
            if (next.join(',') !== d.conditionProductIds.map(String).join(',')) {
              d.conditionProductIds = next;
              c = true;
            }
          }
          return c;
        },
      },
      {
        name: 'shifthandovers',
        mutate: (d) =>
          (d.discrepancies || [])
            .map((it: any) => {
              const u = String(it?.productCode || '').trim().toUpperCase();
              const nr = rootByOldCode.get(u);
              if (nr && nr !== u) {
                if (!it.legacyCode) it.legacyCode = it.productCode;
                it.productCode = nr;
                return true;
              }
              return false;
            })
            .some(Boolean),
      },
    ];

    for (const rc of refCollections) {
      const col = db.collection(rc.name);
      const docs = await col.find({}).toArray();
      let count = 0;
      for (const doc of docs) {
        const originalClone = BSON.deserialize(BSON.serialize(doc));
        if (rc.mutate(doc)) {
          count += 1;
          const refKey = `${rc.name}:${String(doc._id)}`;
          await write(`Cập nhật tham chiếu ${rc.name} (${doc.orderCode || doc.code || doc._id})`, async () => {
            if (!backedUpRefKeys.has(refKey)) {
              await backupCol.insertOne({
                __migrationName: NAME,
                kind: 'ref_replace',
                collection: rc.name,
                docId: doc._id,
                originalDoc: originalClone,
              });
              backedUpRefKeys.add(refKey);
            }
            const { _id, ...rest } = doc;
            await col.replaceOne({ _id }, rest);
          });
        }
      }
      if (count > 0) log(`Đã đồng bộ ${count} chứng từ trong ${rc.name}`);
    }

    // 4. Gộp và tính lại chuỗi balanceBefore -> balanceAfter liền mạch trên stockmovements cho 5 SP gộp
    const movCol = db.collection('stockmovements');
    for (const keepId of mergedKeepIds) {
      const sourceIds = Array.from(idMap.entries())
        .filter(([, target]) => target === keepId)
        .map(([src]) => src);
      const newRoot = rootByOldId.get(keepId)!;
      const moves = await movCol
        .find({ productId: { $in: sourceIds } })
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      let running = 0;
      for (const m of moves) {
        const before = running;
        const after = m.type === 'TRANSFER' ? running : running + Number(m.quantityChange || 0);
        running = after;

        const oldCodeUpper = String(m.productCode || '').trim().toUpperCase();
        const nextSet: Record<string, any> = {
          productId: keepId,
          productCode: newRoot,
          balanceBefore: before,
          balanceAfter: after,
        };
        if (!m.legacyCode && oldCodeUpper && oldCodeUpper !== newRoot) {
          nextSet.legacyCode = m.productCode;
        }
        if (
          (m.referenceCode === 'CMS-NHAP-THANG' || m.referenceCode === 'CMS-DIEU-CHINH' || m.type === 'TRANSFER') &&
          sourceIds.includes(String(m.referenceId || ''))
        ) {
          nextSet.referenceId = keepId;
        }

        const movKey = String(m._id);
        await write(`Đồng bộ sổ kho ${newRoot} (${m.type} ${m.quantityChange}: ${before}->${after})`, async () => {
          if (!backedUpMovementIds.has(movKey)) {
            await backupCol.insertOne({
              __migrationName: NAME,
              kind: 'movement_replace',
              docId: m._id,
              originalDoc: m,
            });
            backedUpMovementIds.add(movKey);
          }
          await movCol.updateOne({ _id: m._id }, { $set: nextSet });
        });
      }
    }

    // 5. Xoá sản phẩm nguồn ở bước cuối cùng (sau khi mọi chứng từ & sổ kho đã đồng bộ an toàn)
    for (const del of pendingDeletes) {
      await write(`Xoá sản phẩm nguồn đã gộp ${del.code}`, async () => {
        await prodCol.deleteOne({ _id: del._id });
      });
    }

    log(`Hoàn tất gộp ${mergedKeepIds.length} cặp sản phẩm về mã mới v5.0 và đồng bộ sổ kho`);
  },

  async down({ db, write }) {
    const backupCol = db.collection(BACKUP_COL);
    const records = await backupCol
      .find({ __migrationName: NAME })
      .sort({ _id: -1 })
      .toArray();

    for (const rec of records) {
      if (rec.kind === 'movement_replace') {
        const { _id, ...rest } = rec.originalDoc;
        await write(`Hoàn tác stockmovement ${_id}`, () =>
          db.collection('stockmovements').replaceOne({ _id: rec.docId }, rest)
        );
      } else if (rec.kind === 'ref_replace') {
        const orig = await backupCol.findOne({ _id: rec._id });
        const { _id, ...rest } = orig!.originalDoc;
        await write(`Hoàn tác ${rec.collection} ${_id}`, () =>
          db.collection(rec.collection).replaceOne({ _id: rec.docId }, rest)
        );
      } else if (rec.kind === 'product_insert') {
        const { _id, ...rest } = rec.originalDoc;
        await write(`Khôi phục SP đã gộp ${rec.originalDoc.code}`, () =>
          db.collection('products').replaceOne({ _id: rec.docId }, rest, { upsert: true })
        );
      } else if (rec.kind === 'product_replace') {
        const { _id, ...rest } = rec.originalDoc;
        await write(`Hoàn tác SP ${rec.originalDoc.code}`, () =>
          db.collection('products').replaceOne({ _id: rec.docId }, rest, { upsert: true })
        );
      }
    }

    await write('Xoá dữ liệu sao lưu tạm của migration 0004', () =>
      backupCol.deleteMany({ __migrationName: NAME })
    );
  },
};

export default migration;
