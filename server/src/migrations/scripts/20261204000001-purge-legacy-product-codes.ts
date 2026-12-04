import fs from 'fs';
import path from 'path';
import { BSON, Db } from 'mongodb';
import type { Migration } from '../types';
import {
  NO_BRAND_CODE,
  buildRootCode,
  buildVariantKey,
  buildVariantSku,
  isLegacyProductCode,
  isValidSkuPart,
  normalizeToCompactUpperCode,
  suggestColorCode,
} from '../../shared/productCode';
import {
  SYSTEM_BRAND_ALIASES,
  SYSTEM_BRAND_NAME,
  assignCategorySkuCodes,
  buildBrandSeedList,
  proposeVersion,
  resolveBrandForProduct,
} from '../../shared/brandVersion';

const NAME = '20261204000001-purge-legacy-product-codes';
const BACKUP_COL = '_migration_purge_legacy_backup';
const REF_COLLECTIONS = [
  'orders',
  'stockmovements',
  'importreceipts',
  'returnexchanges',
  'promotions',
  'shifthandovers',
] as const;

const norm = (v: unknown) => normalizeToCompactUpperCode(String(v ?? ''));
const snapshot = (doc: any) => BSON.deserialize(BSON.serialize(doc));

function bumpVersion(vc: string, n: number): string {
  const s = String(n);
  const out = `${vc.slice(0, Math.max(1, 6 - s.length))}${s}`;
  if (/[A-Z]/.test(out)) return out;
  return `${vc.slice(0, Math.max(0, 5 - s.length))}V${s}`;
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function getStockSummary(db: Db) {
  const res = await db
    .collection('products')
    .aggregate([
      {
        $group: {
          _id: null,
          floor1: { $sum: { $ifNull: ['$stockFloor1', 0] } },
          floor2: { $sum: { $ifNull: ['$stockFloor2', 0] } },
          stock: { $sum: { $ifNull: ['$stock', 0] } },
        },
      },
    ])
    .toArray();
  return {
    floor1: Number(res[0]?.floor1 || 0),
    floor2: Number(res[0]?.floor2 || 0),
    stock: Number(res[0]?.stock || 0),
  };
}

/**
 * Chuyển đổi 100% sản phẩm sang mã chuẩn mới v5.0 (CateCode + BrandCode + VersionCode),
 * đồng bộ tự động mã gốc & mã con mới sang toàn bộ bảng liên quan (orders, stockmovements,
 * importreceipts, returnexchanges, promotions, shifthandovers) và xoá sạch các trường mã cũ
 * (legacyCode, legacyCodes, legacyVariantCode, legacyVariantCodes).
 *
 * Lưu bảng đối chiếu cũ -> mới và danh sách in lại tem nhãn vào server/backups/ (khi chạy local/writable).
 */
const migration: Migration = {
  description:
    'Chuyển toàn bộ sản phẩm sang mã mới v5.0, đồng bộ mọi bảng liên quan theo productId và xoá sạch mã cũ',

  async up({ db, dryRun, log, write }) {
    const prodCol = db.collection('products');
    const brandCol = db.collection('brands');
    const catCol = db.collection('categories');
    const backupCol = db.collection(BACKUP_COL);

    const [categories, existingBrands, products] = await Promise.all([
      catCol.find({}).sort({ createdAt: 1 }).toArray(),
      brandCol.find({}).toArray(),
      prodCol.find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
    ]);

    const stockBefore = await getStockSummary(db);
    const catById = new Map(categories.map((c: any) => [String(c._id), c]));
    const catSkuMap = assignCategorySkuCodes(categories as any[]);

    const brandById = new Map(existingBrands.map((b: any) => [String(b._id), b]));
    const brandByCode = new Map(existingBrands.map((b: any) => [String(b.code || '').toUpperCase(), b]));
    const brandPool = buildBrandSeedList(
      products.map((p: any) => ({
        brand: p.brand,
        brandName: p.brandName,
        name: p.name,
        categoryId: String(p.categoryId || ''),
      })),
      existingBrands.map((b: any) => ({ _id: String(b._id), code: b.code, name: b.name, aliases: b.aliases || [] }))
    ).filter((b) => !b.isSystem);

    // Ưu tiên khoá mã của sản phẩm đã dùng mã mới hoặc đã có sẵn brandCode + versionCode
    const orderedProducts = [...products].sort((a: any, b: any) => {
      const score = (x: any) => {
        const cate = catSkuMap.get(String(x.categoryId)) || '';
        const isAlreadyNew =
          Boolean(x.versionCode && x.brandId && x.code && !isLegacyProductCode(x.code)) &&
          cate !== '' &&
          norm(x.code) === buildRootCode(cate, String(x.brandCode || NO_BRAND_CODE), String(x.versionCode));
        if (isAlreadyNew) return 0;
        if (x.versionCode && x.brandCode) return 1;
        return 2;
      };
      return score(a) - score(b);
    });

    const poolByCode = new Map(brandPool.map((b) => [b.code, b]));

    interface PlannedBrand {
      code: string;
      name: string;
      isSystem: boolean;
      aliases: Set<string>;
      categoryIds: Set<string>;
      existingDoc?: any;
    }
    const plannedBrands = new Map<string, PlannedBrand>();
    for (const b of existingBrands as any[]) {
      const code = String(b.code || '').toUpperCase();
      const seedAliases = poolByCode.get(code)?.aliases || [];
      plannedBrands.set(code, {
        code,
        name: String(b.name || ''),
        isSystem: Boolean(b.isSystem || code === NO_BRAND_CODE),
        aliases: new Set([...(b.aliases || []), ...seedAliases].filter(Boolean)),
        categoryIds: new Set((b.categoryIds || []).map(String)),
        existingDoc: b,
      });
    }
    if (!plannedBrands.has(NO_BRAND_CODE)) {
      plannedBrands.set(NO_BRAND_CODE, {
        code: NO_BRAND_CODE,
        name: SYSTEM_BRAND_NAME,
        isSystem: true,
        aliases: new Set(SYSTEM_BRAND_ALIASES),
        categoryIds: new Set(),
      });
    }

    const usedRoots = new Set<string>();
    const usedAllCodes = new Set<string>();
    const usedTriples = new Set<string>();

    interface PlannedProduct {
      orig: any;
      oldCode: string;
      newCode: string;
      cateCode: string;
      brandCode: string;
      brandName: string;
      versionName: string;
      versionCode: string;
      variants: any[];
      variantChanges: {
        variantKey: string;
        color: string;
        size: string;
        oldVariantCode: string;
        newVariantCode: string;
        stockFloor1: number;
        stockFloor2: number;
        stock: number;
      }[];
      needsProductUpdate: boolean;
    }

    const plannedProducts: PlannedProduct[] = [];

    for (const p of orderedProducts as any[]) {
      const cid = String(p.categoryId || '');
      const cateCode = catSkuMap.get(cid) || 'X';

      // Brand (không khoá cứng NN để còn nhận diện lại brand thật nếu bị gán nhầm trước đây)
      let bCode = '';
      let bName = '';
      const existingBCode = String(p.brandCode || '').toUpperCase();
      if (existingBCode && existingBCode !== NO_BRAND_CODE && isValidSkuPart(existingBCode, 'brand')) {
        const bDoc = (p.brandId && brandById.get(String(p.brandId))) || brandByCode.get(existingBCode);
        bCode = existingBCode;
        bName = String(bDoc?.name || p.brandName || p.brand || existingBCode).trim();
      } else {
        const resolved = resolveBrandForProduct(
          { brand: p.brand, brandName: p.brandName, name: p.name },
          brandPool
        );
        if (resolved.brand) {
          bCode = resolved.brand.code;
          bName = resolved.brand.name;
        } else {
          bCode = NO_BRAND_CODE;
          bName = '';
        }
      }

      if (!plannedBrands.has(bCode)) {
        plannedBrands.set(bCode, {
          code: bCode,
          name: bName || bCode,
          isSystem: bCode === NO_BRAND_CODE,
          aliases: new Set(poolByCode.get(bCode)?.aliases || []),
          categoryIds: new Set(cid ? [cid] : []),
        });
      } else if (cid && bCode !== NO_BRAND_CODE) {
        plannedBrands.get(bCode)!.categoryIds.add(cid);
      }

      // Version
      const hasValidVc = Boolean(p.versionCode && isValidSkuPart(String(p.versionCode).toUpperCase(), 'version'));
      const brandAliases = plannedBrands.get(bCode) ? Array.from(plannedBrands.get(bCode)!.aliases) : [];
      const prop = proposeVersion(String(p.name || ''), bCode === NO_BRAND_CODE ? null : { name: bName, aliases: brandAliases });
      const versionName = hasValidVc ? String(p.versionName || p.name || '').trim() : prop.versionName;
      let baseVc = hasValidVc ? String(p.versionCode).toUpperCase() : prop.versionCode;
      if (!/[A-Z]/.test(baseVc)) baseVc = `${baseVc.slice(0, 5)}V`;

      let versionCode = baseVc;
      let newCode = '';
      for (let n = 2; n < 200; n++) {
        newCode = buildRootCode(cateCode, bCode, versionCode);
        if (isLegacyProductCode(newCode)) {
          versionCode = `${versionCode.slice(0, 5)}V`;
          continue;
        }
        const tripleKey = `${cid}|${bCode}|${versionCode}`;
        if (!usedRoots.has(newCode) && !usedAllCodes.has(newCode) && !usedTriples.has(tripleKey)) {
          usedRoots.add(newCode);
          usedAllCodes.add(newCode);
          usedTriples.add(tripleKey);
          break;
        }
        versionCode = bumpVersion(baseVc, n);
      }

      // Variants
      const rawVariants: any[] = Array.isArray(p.variants) ? p.variants : [];
      const colorMap = new Map<string, string>();
      const usedColorCodes = new Set<string>();
      for (const v of rawVariants) {
        const cc = norm(v.colorCode);
        const ck = norm(v.color);
        if (ck && cc && isValidSkuPart(cc, 'color') && !colorMap.has(ck)) {
          colorMap.set(ck, cc);
          usedColorCodes.add(cc);
        }
      }

      const variantChanges: PlannedProduct['variantChanges'] = [];
      const nextVariants = rawVariants.map((v: any) => {
        const color = String(v.color || '').trim();
        const size = String(v.size || '').trim();
        const vKey = buildVariantKey(color, size);
        const ck = norm(color);
        let cc = '';
        if (ck) {
          cc = colorMap.get(ck) || '';
          if (!cc) {
            cc = suggestColorCode(color, usedColorCodes);
            colorMap.set(ck, cc);
            usedColorCodes.add(cc);
          }
        }
        const newVariantCode = buildVariantSku(newCode, cc, size);
        usedAllCodes.add(newVariantCode);

        const oldVariantCode = String(v.variantCode || v.barcode || '').trim().toUpperCase();
        const f1 = Math.max(0, Math.round(Number(v.stockFloor1) || 0));
        const f2 = Math.max(0, Math.round(Number(v.stockFloor2) || 0));
        const st = Math.max(0, Math.round(Number(v.stock ?? f1 + f2) || 0));

        variantChanges.push({
          variantKey: vKey,
          color,
          size,
          oldVariantCode,
          newVariantCode,
          stockFloor1: f1,
          stockFloor2: f2,
          stock: st,
        });

        const { legacyVariantCode: _lvc, legacyVariantCodes: _lvcs, ...cleanVar } = v;
        const nextVar: Record<string, any> = {
          ...cleanVar,
          variantKey: vKey,
          color,
          size,
          variantCode: newVariantCode,
          barcode: newVariantCode,
          stockFloor1: f1,
          stockFloor2: f2,
          stock: st,
        };
        if (cc) nextVar.colorCode = cc;
        else delete nextVar.colorCode;
        return nextVar;
      });

      const oldCode = String(p.code || '').trim().toUpperCase();
      const hasLegacyOnProd =
        p.legacyCode !== undefined ||
        p.legacyCodes !== undefined ||
        rawVariants.some((v: any) => v.legacyVariantCode !== undefined || v.legacyVariantCodes !== undefined);
      const needsProductUpdate =
        oldCode !== newCode ||
        String(p.barcode || '').toUpperCase() !== newCode ||
        String(p.versionCode || '') !== versionCode ||
        String(p.brandCode || '') !== bCode ||
        !p.brandId ||
        hasLegacyOnProd ||
        variantChanges.some((vc) => vc.oldVariantCode !== vc.newVariantCode);

      plannedProducts.push({
        orig: p,
        oldCode,
        newCode,
        cateCode,
        brandCode: bCode,
        brandName: bName,
        versionName,
        versionCode,
        variants: nextVariants,
        variantChanges,
        needsProductUpdate,
      });
    }

    // Build lookup maps for reference collections
    const planById = new Map<string, PlannedProduct>(plannedProducts.map((pp) => [String(pp.orig._id), pp]));
    const codeMap = new Map<string, string>();
    const variantCodeMap = new Map<string, string>();

    // Pass 1: legacy codes (lowest priority)
    for (const pp of plannedProducts) {
      if (pp.orig.legacyCode) codeMap.set(norm(pp.orig.legacyCode), pp.newCode);
      for (const lc of pp.orig.legacyCodes || []) if (lc) codeMap.set(norm(lc), pp.newCode);
      for (const v of pp.orig.variants || []) {
        const vKey = buildVariantKey(v.color, v.size);
        const targetVar = pp.variantChanges.find((vc) => vc.variantKey === vKey)?.newVariantCode;
        if (!targetVar) continue;
        if (v.legacyVariantCode) variantCodeMap.set(norm(v.legacyVariantCode), targetVar);
        for (const lvc of v.legacyVariantCodes || []) if (lvc) variantCodeMap.set(norm(lvc), targetVar);
      }
    }
    // Pass 2: active old codes override any legacy collisions
    for (const pp of plannedProducts) {
      if (pp.oldCode) codeMap.set(norm(pp.oldCode), pp.newCode);
      for (const vc of pp.variantChanges) {
        if (vc.oldVariantCode) variantCodeMap.set(norm(vc.oldVariantCode), vc.newVariantCode);
      }
    }

    const resolveRefCode = (code: unknown): string | null => {
      const k = norm(code);
      if (!k) return null;
      return codeMap.get(k) || variantCodeMap.get(k) || null;
    };

    // Dry-run summary
    const prodUpdateCount = plannedProducts.filter((pp) => pp.needsProductUpdate).length;
    const brandCreateCount = Array.from(plannedBrands.values()).filter((b) => !b.existingDoc).length;
    log(
      `Kế hoạch: ${plannedProducts.length} SP (${prodUpdateCount} SP cần cập nhật sang mã mới/xoá mã cũ), ` +
        `tạo mới ${brandCreateCount} brand, tồn kho hiện tại T1=${stockBefore.floor1}, T2=${stockBefore.floor2}`
    );

    // Prepare mutation helpers for reference collections
    const syncRefDoc = (colName: string, doc: any): boolean => {
      let changed = false;
      const syncLine = (line: any, withVariant = false) => {
        if (!line || typeof line !== 'object') return;
        if (line.legacyCode !== undefined) {
          delete line.legacyCode;
          changed = true;
        }
        if (line.legacyVariantCode !== undefined) {
          delete line.legacyVariantCode;
          changed = true;
        }
        const pid = String(line.productId || '');
        const pp = pid ? planById.get(pid) : undefined;
        const targetCode = pp ? pp.newCode : resolveRefCode(line.productCode);
        if (targetCode && String(line.productCode || '').trim().toUpperCase() !== targetCode) {
          line.productCode = targetCode;
          changed = true;
        }
        if (withVariant) {
          const vKey = buildVariantKey(line.color, line.size);
          const matchedVar = pp?.variantChanges.find((vc) => vc.variantKey === vKey);
          const targetVarCode =
            matchedVar?.newVariantCode ||
            (line.variantCode ? variantCodeMap.get(norm(line.variantCode)) : undefined) ||
            (pp && pp.variantChanges.length === 0 ? pp.newCode : undefined);
          if (targetVarCode && String(line.variantCode || '').trim().toUpperCase() !== targetVarCode) {
            line.variantCode = targetVarCode;
            changed = true;
          }
          const targetBarcode = targetVarCode || (line.barcode ? resolveRefCode(line.barcode) : undefined);
          if (targetBarcode && String(line.barcode || '').trim().toUpperCase() !== targetBarcode) {
            line.barcode = targetBarcode;
            changed = true;
          }
        }
      };

      if (colName === 'orders') {
        for (const it of doc.items || []) syncLine(it, false);
      } else if (colName === 'stockmovements') {
        syncLine(doc, false);
      } else if (colName === 'importreceipts') {
        for (const it of doc.items || []) syncLine(it, true);
      } else if (colName === 'returnexchanges') {
        for (const it of doc.returnItems || []) syncLine(it, false);
        for (const it of doc.exchangeItems || []) syncLine(it, false);
      } else if (colName === 'promotions') {
        for (const it of doc.conditionProducts || []) syncLine(it, false);
        for (const it of doc.giftItems || []) syncLine(it, false);
      } else if (colName === 'shifthandovers') {
        for (const d of doc.discrepancies || []) {
          if (d.legacyCode !== undefined) {
            delete d.legacyCode;
            changed = true;
          }
          const mapped = resolveRefCode(d.productCode);
          if (mapped && String(d.productCode || '').trim().toUpperCase() !== mapped) {
            d.productCode = mapped;
            changed = true;
          }
        }
      }
      return changed;
    };

    const refCounts: Record<string, number> = {};
    const refSnapshots: Record<string, { orig: any; next: any }[]> = {};
    for (const colName of REF_COLLECTIONS) {
      const docs = await db.collection(colName).find({}).toArray();
      const changedDocs: { orig: any; next: any }[] = [];
      for (const doc of docs) {
        const orig = snapshot(doc);
        const clone = snapshot(doc);
        if (syncRefDoc(colName, clone)) {
          changedDocs.push({ orig, next: clone });
        }
      }
      refCounts[colName] = changedDocs.length;
      refSnapshots[colName] = changedDocs;
    }
    log(`Dự kiến cập nhật chứng từ: ${JSON.stringify(refCounts)}`);

    if (dryRun) {
      await write('Cập nhật mã sản phẩm và xoá mã cũ (dry-run)', async () => undefined);
      return;
    }

    // ---- 1. Backup toàn bộ trước khi ghi (MongoDB backup collection + file mapping & reprint CSV)
    const saveBackupBatch = async (docs: any[]) => {
      if (docs.length === 0) return;
      await backupCol.bulkWrite(
        docs.map((doc) => ({
          replaceOne: {
            filter: { __migrationName: NAME, kind: doc.kind, collection: doc.collection, docId: doc.docId },
            replacement: doc,
            upsert: true,
          },
        }))
      );
    };

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    if (!process.env.VITEST) try {
      const backupDir = path.resolve(__dirname, '../../../backups', `purge-legacy-${stamp}`);
      fs.mkdirSync(backupDir, { recursive: true });
      const mappingData = plannedProducts.map((pp) => ({
        productId: String(pp.orig._id),
        name: pp.orig.name,
        oldCode: pp.oldCode,
        legacyCodes: Array.from(
          new Set([pp.oldCode, pp.orig.legacyCode, ...(pp.orig.legacyCodes || [])].filter(Boolean))
        ),
        newCode: pp.newCode,
        brandCode: pp.brandCode,
        versionCode: pp.versionCode,
        variants: pp.variantChanges.map((vc) => ({
          color: vc.color,
          size: vc.size,
          oldVariantCode: vc.oldVariantCode,
          newVariantCode: vc.newVariantCode,
          stockFloor1: vc.stockFloor1,
          stockFloor2: vc.stockFloor2,
          stock: vc.stock,
        })),
      }));
      fs.writeFileSync(path.join(backupDir, 'legacy-to-new-mapping.json'), JSON.stringify(mappingData, null, 2), 'utf8');

      const mapCsvHeader = 'productId,productName,oldCode,newCode,oldVariantCode,newVariantCode,color,size,stockFloor1,stockFloor2,stock';
      const mapCsvRows: string[] = [mapCsvHeader];
      const reprintRows: string[] = [
        'STT,productCode,variantCode,barcode,productName,color,size,oldCode,oldVariantCode,stockFloor1,stockFloor2,stock,sellingPrice',
      ];
      let rStt = 0;
      for (const pp of plannedProducts) {
        if (pp.variantChanges.length === 0) {
          mapCsvRows.push(
            [
              pp.orig._id,
              pp.orig.name,
              pp.oldCode,
              pp.newCode,
              '',
              '',
              '',
              '',
              pp.orig.stockFloor1 || 0,
              pp.orig.stockFloor2 || 0,
              pp.orig.stock || 0,
            ]
              .map(csvEscape)
              .join(',')
          );
          if (pp.orig.status === 'ACTIVE' && Number(pp.orig.stock || 0) > 0) {
            reprintRows.push(
              [
                ++rStt,
                pp.newCode,
                '',
                pp.newCode,
                pp.orig.name,
                '',
                '',
                pp.oldCode,
                '',
                pp.orig.stockFloor1 || 0,
                pp.orig.stockFloor2 || 0,
                pp.orig.stock || 0,
                pp.orig.sellingPrice || 0,
              ]
                .map(csvEscape)
                .join(',')
            );
          }
        } else {
          for (const vc of pp.variantChanges) {
            mapCsvRows.push(
              [
                pp.orig._id,
                pp.orig.name,
                pp.oldCode,
                pp.newCode,
                vc.oldVariantCode,
                vc.newVariantCode,
                vc.color,
                vc.size,
                vc.stockFloor1,
                vc.stockFloor2,
                vc.stock,
              ]
                .map(csvEscape)
                .join(',')
            );
            if (pp.orig.status === 'ACTIVE' && vc.stock > 0) {
              reprintRows.push(
                [
                  ++rStt,
                  pp.newCode,
                  vc.newVariantCode,
                  vc.newVariantCode,
                  pp.orig.name,
                  vc.color,
                  vc.size,
                  pp.oldCode,
                  vc.oldVariantCode,
                  vc.stockFloor1,
                  vc.stockFloor2,
                  vc.stock,
                  pp.orig.sellingPrice || 0,
                ]
                  .map(csvEscape)
                  .join(',')
              );
            }
          }
        }
      }
      fs.writeFileSync(path.join(backupDir, 'legacy-to-new-mapping.csv'), '\uFEFF' + mapCsvRows.join('\r\n') + '\r\n', 'utf8');
      fs.writeFileSync(path.join(backupDir, 'reprint-labels.csv'), '\uFEFF' + reprintRows.join('\r\n') + '\r\n', 'utf8');
      log(`✔ Đã xuất bảng đối chiếu cũ -> mới & danh sách in tem tại: ${backupDir}`);
    } catch (err: any) {
      log(`⚠ Không ghi được file backup local (${err?.message || err}); vẫn tiếp tục sao lưu trong DB.`);
    }

    // ---- 2. Ghi DB (Brands, Categories, Products, References)
    await write('Sao lưu và đồng bộ Brands + Category skuCode', async () => {
      const now = new Date();
      for (const pb of plannedBrands.values()) {
        if (pb.existingDoc) {
          const prevCats = (pb.existingDoc.categoryIds || []).map(String);
          const mergedCats = Array.from(new Set([...prevCats, ...pb.categoryIds]));
          const prevAliases = (pb.existingDoc.aliases || []).map(String);
          const mergedAliases = Array.from(new Set([...prevAliases, ...pb.aliases]));
          if (!pb.isSystem && (mergedCats.length !== prevCats.length || mergedAliases.length !== prevAliases.length)) {
            await saveBackupBatch([
              { __migrationName: NAME, kind: 'replace', collection: 'brands', docId: pb.existingDoc._id, originalDoc: snapshot(pb.existingDoc) },
            ]);
            await brandCol.updateOne(
              { _id: pb.existingDoc._id },
              { $set: { categoryIds: mergedCats, aliases: mergedAliases, updatedAt: now } }
            );
          }
        } else {
          const ins = await brandCol.insertOne({
            code: pb.code,
            name: pb.name,
            status: 'ACTIVE',
            aliases: pb.isSystem ? SYSTEM_BRAND_ALIASES : Array.from(pb.aliases),
            categoryIds: pb.isSystem ? [] : Array.from(pb.categoryIds),
            isSystem: pb.isSystem,
            createdAt: now,
            updatedAt: now,
          });
          pb.existingDoc = { _id: ins.insertedId, code: pb.code, name: pb.name, isSystem: pb.isSystem };
          await saveBackupBatch([
            { __migrationName: NAME, kind: 'inserted', collection: 'brands', docId: ins.insertedId, originalDoc: { _id: ins.insertedId } },
          ]);
        }
      }

      for (const [cid, sku] of catSkuMap) {
        const cat = catById.get(cid);
        if (cat && !cat.skuCode) {
          await saveBackupBatch([
            { __migrationName: NAME, kind: 'replace', collection: 'categories', docId: cat._id, originalDoc: snapshot(cat) },
          ]);
          await catCol.updateOne({ _id: cat._id }, { $set: { skuCode: sku, updatedAt: now } });
        }
      }
    });

    await write(`Cập nhật ${prodUpdateCount} sản phẩm sang mã mới & xoá legacyCode*`, async () => {
      const now = new Date();
      await saveBackupBatch(
        plannedProducts
          .filter((pp) => pp.needsProductUpdate)
          .map((pp) => ({
            __migrationName: NAME,
            kind: 'replace',
            collection: 'products',
            docId: pp.orig._id,
            originalDoc: snapshot(pp.orig),
          }))
      );
      const ops = plannedProducts
        .filter((pp) => pp.needsProductUpdate)
        .map((pp) => {
          const brandDoc = plannedBrands.get(pp.brandCode)?.existingDoc;
          const isSys = pp.brandCode === NO_BRAND_CODE;
          return {
            updateOne: {
              filter: { _id: pp.orig._id },
              update: {
                $set: {
                  code: pp.newCode,
                  barcode: pp.newCode,
                  brand: isSys ? '' : pp.brandName,
                  brandId: String(brandDoc?._id || pp.orig.brandId || ''),
                  brandCode: pp.brandCode,
                  brandName: isSys ? '' : pp.brandName,
                  versionName: pp.versionName,
                  versionCode: pp.versionCode,
                  variants: pp.variants,
                  updatedAt: now,
                },
                $unset: { legacyCode: '', legacyCodes: '' },
              },
            },
          };
        });
      if (ops.length > 0) await prodCol.bulkWrite(ops);
    });

    for (const colName of REF_COLLECTIONS) {
      const list = refSnapshots[colName];
      if (list.length === 0) continue;
      await write(`Đồng bộ ${list.length} bản ghi trên ${colName} và xoá legacyCode`, async () => {
        await saveBackupBatch(
          list.map((item) => ({
            __migrationName: NAME,
            kind: 'replace',
            collection: colName,
            docId: item.orig._id,
            originalDoc: item.orig,
          }))
        );
        const col = db.collection(colName);
        await col.bulkWrite(
          list.map((item) => {
            const { _id, ...rest } = item.next;
            return { replaceOne: { filter: { _id }, replacement: rest } };
          })
        );
      });
    }

    // ---- 3. Đối soát tự động sau ghi
    const stockAfter = await getStockSummary(db);
    if (stockBefore.floor1 !== stockAfter.floor1 || stockBefore.floor2 !== stockAfter.floor2 || stockBefore.stock !== stockAfter.stock) {
      throw new Error(
        `Đối soát tồn kho KHÔNG khớp! Trước=${JSON.stringify(stockBefore)}, Sau=${JSON.stringify(stockAfter)}. Hãy chạy migrate down để khôi phục.`
      );
    }

    const finalProducts = await prodCol.find({}).toArray();
    const legacyLeftProducts = finalProducts.filter(
      (p: any) =>
        isLegacyProductCode(p.code) ||
        p.legacyCode !== undefined ||
        p.legacyCodes !== undefined ||
        (p.variants || []).some((v: any) => v.legacyVariantCode !== undefined || v.legacyVariantCodes !== undefined)
    );
    if (legacyLeftProducts.length > 0) {
      throw new Error(`Vẫn còn ${legacyLeftProducts.length} sản phẩm mang mã cũ hoặc trường legacyCode*`);
    }

    log(`✔ Hoàn tất migration: ${finalProducts.length} SP dùng 100% mã mới, tồn kho khớp (T1=${stockAfter.floor1}, T2=${stockAfter.floor2}).`);
  },

  async down({ db, write }) {
    const backupCol = db.collection(BACKUP_COL);
    const records = await backupCol.find({ __migrationName: NAME }).toArray();
    for (const r of records) {
      if (r.kind === 'inserted') {
        await write(`Xoá bản ghi mới thêm trên ${r.collection} (${r.docId})`, () =>
          db.collection(r.collection).deleteOne({ _id: r.docId })
        );
      } else if (r.kind === 'replace' && r.originalDoc) {
        const { _id, ...rest } = r.originalDoc;
        await write(`Khôi phục ${r.collection} (${_id})`, () =>
          db.collection(r.collection).replaceOne({ _id }, rest, { upsert: true })
        );
      }
    }
    await write(`Xoá dữ liệu backup tạm của ${NAME}`, () => backupCol.deleteMany({ __migrationName: NAME }));
  },
};

export default migration;
