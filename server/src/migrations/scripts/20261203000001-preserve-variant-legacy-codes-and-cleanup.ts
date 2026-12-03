import { ObjectId } from 'mongodb';
import type { Migration } from '../types';
import {
  buildVariantKey,
  buildVariantSku,
  generateVariantProductCode,
  isNewSchemeProduct,
  normalizeToCompactUpperCode,
  suggestColorCode,
} from '../../shared/productCode';

const NAME = '20261203000001-preserve-variant-legacy-codes-and-cleanup';

/**
 * 1. Bảo toàn toàn bộ variantCode hiện hành (trước khi chuẩn hoá colorCode v5.0)
 *    và các variantCode đã từng in trên phiếu nhập (importreceipts) vào legacyVariantCode(s),
 *    đồng thời gán colorCode còn thiếu để các giao dịch sau không làm mất dấu tem cũ.
 * 2. Dọn biến thể DEFAULT rỗng (tồn = 0) bị dư khi sản phẩm đã có biến thể màu/size thật.
 * 3. Gỡ parentSetProductId mồ côi nếu sản phẩm bộ gốc không còn tồn tại.
 */
const migration: Migration = {
  description:
    'Bảo toàn mã biến thể cũ (legacyVariantCodes), dọn biến thể DEFAULT rỗng và gỡ parentSetProductId mồ côi',

  async up({ db, log, write }) {
    const prodCol = db.collection('products');
    const impCol = db.collection('importreceipts');

    const products = await prodCol.find({}).toArray();
    const prodIdSet = new Set(products.map((p) => String(p._id)));

    // Tập hợp toàn bộ mã gốc & mã con hiện có để không gắn nhầm mã đang thuộc về SP khác vào legacyVariantCodes
    const codeOwners = new Map<string, Set<string>>();
    const regOwner = (code: unknown, pid: string) => {
      const c = String(code || '').trim().toUpperCase();
      if (!c) return;
      if (!codeOwners.has(c)) codeOwners.set(c, new Set());
      codeOwners.get(c)!.add(pid);
    };
    for (const p of products) {
      const pid = String(p._id);
      regOwner(p.code, pid);
      for (const v of Array.isArray(p.variants) ? p.variants : []) {
        regOwner(v?.variantCode, pid);
      }
    }

    // Thu thập các variantCode từng lưu trên phiếu nhập theo (productId + variantKey)
    const printedCodesByProdVariant = new Map<string, Set<string>>();
    const receipts = await impCol.find({}).toArray();
    for (const r of receipts) {
      for (const it of Array.isArray(r.items) ? r.items : []) {
        const pid = String(it?.productId || '').trim();
        const vc = String(it?.variantCode || '').trim().toUpperCase();
        if (!pid || !vc || !prodIdSet.has(pid)) continue;
        const vKey = buildVariantKey(it?.color, it?.size);
        const mapKey = `${pid}__${vKey}`;
        if (!printedCodesByProdVariant.has(mapKey)) {
          printedCodesByProdVariant.set(mapKey, new Set());
        }
        printedCodesByProdVariant.get(mapKey)!.add(vc);
      }
    }

    let updatedVariantsCount = 0;
    let cleanedParentCount = 0;

    for (const p of products) {
      if (p.__migratedBy?.[NAME]) continue;

      const pid = String(p._id);
      const baseCode = String(p.code || '').trim().toUpperCase();
      const newScheme = isNewSchemeProduct(p);
      const setFields: Record<string, unknown> = {};
      const snapshot: Record<string, unknown> = {};

      // 1 & 2: Xử lý danh sách biến thể
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        let rawList = p.variants.map((v: any) => ({ ...v }));
        let changed = false;

        // Loại bỏ biến thể DEFAULT rỗng nếu sản phẩm đã có biến thể màu/size khác
        const hasNamedVariant = rawList.some(
          (v: any) => v.variantKey !== 'DEFAULT' && Boolean(v.color || v.size)
        );
        if (hasNamedVariant) {
          const filtered = rawList.filter((v: any) => {
            const isEmptyDefault =
              (v.variantKey === 'DEFAULT' || (!v.color && !v.size)) &&
              (Number(v.stock) || 0) === 0 &&
              (Number(v.stockFloor1) || 0) === 0 &&
              (Number(v.stockFloor2) || 0) === 0;
            return !isEmptyDefault;
          });
          if (filtered.length !== rawList.length) {
            rawList = filtered;
            changed = true;
          }
        }

        // Chuẩn hoá colorCode thống nhất trong cùng sản phẩm
        const colorCodeByColorKey = new Map<string, string>();
        const usedColorCodes = new Set<string>();
        for (const v of rawList) {
          const cc = normalizeToCompactUpperCode(String(v.colorCode || ''));
          const ck = normalizeToCompactUpperCode(String(v.color || ''));
          if (cc && ck && !colorCodeByColorKey.has(ck)) {
            colorCodeByColorKey.set(ck, cc);
            usedColorCodes.add(cc);
          }
        }

        const nextVariants = rawList.map((v: any) => {
          const color = String(v.color || '').trim();
          const size = String(v.size || '').trim();
          const vKey = buildVariantKey(color, size);
          const ck = normalizeToCompactUpperCode(color);
          let resolvedCC = normalizeToCompactUpperCode(String(v.colorCode || ''));
          if (ck) {
            if (colorCodeByColorKey.has(ck)) {
              resolvedCC = colorCodeByColorKey.get(ck)!;
            } else if (resolvedCC) {
              colorCodeByColorKey.set(ck, resolvedCC);
              usedColorCodes.add(resolvedCC);
            } else if (newScheme) {
              resolvedCC = suggestColorCode(color, usedColorCodes);
              colorCodeByColorKey.set(ck, resolvedCC);
              usedColorCodes.add(resolvedCC);
            }
          }

          const prevCode = String(v.variantCode || v.barcode || '').trim().toUpperCase();
          const nextCode = baseCode
            ? newScheme
              ? buildVariantSku(baseCode, resolvedCC, size)
              : generateVariantProductCode(baseCode, color, size)
            : prevCode;

          let legacyVariantCode = String(v.legacyVariantCode || '').trim().toUpperCase();
          const legacySet = new Set<string>(
            Array.isArray(v.legacyVariantCodes)
              ? v.legacyVariantCodes.map((x: any) => String(x || '').trim().toUpperCase()).filter(Boolean)
              : []
          );
          if (legacyVariantCode) legacySet.add(legacyVariantCode);

          const candidatesToPreserve: string[] = [];
          if (prevCode && nextCode && prevCode !== nextCode) {
            candidatesToPreserve.push(prevCode);
          }
          const printed = printedCodesByProdVariant.get(`${pid}__${vKey}`);
          if (printed) {
            for (const pc of printed) {
              if (pc !== nextCode) candidatesToPreserve.push(pc);
            }
          }

          for (const cand of candidatesToPreserve) {
            const owners = codeOwners.get(cand);
            const ownedByOther = owners && Array.from(owners).some((o) => o !== pid);
            if (ownedByOther || cand === baseCode) continue;
            if (!legacyVariantCode) legacyVariantCode = cand;
            legacySet.add(cand);
          }
          if (nextCode) legacySet.delete(nextCode);

          const nextLegacyArr = Array.from(legacySet);
          const prevLegacyArr: string[] = Array.isArray(v.legacyVariantCodes) ? v.legacyVariantCodes : [];

          if (
            nextCode !== v.variantCode ||
            nextCode !== v.barcode ||
            (resolvedCC && resolvedCC !== (v.colorCode || '')) ||
            (legacyVariantCode || undefined) !== (v.legacyVariantCode || undefined) ||
            JSON.stringify(nextLegacyArr) !== JSON.stringify(prevLegacyArr)
          ) {
            changed = true;
          }

          const updatedVar: Record<string, unknown> = {
            ...v,
            variantKey: vKey,
            variantCode: nextCode,
            barcode: nextCode,
          };
          if (resolvedCC) updatedVar.colorCode = resolvedCC;
          if (legacyVariantCode) updatedVar.legacyVariantCode = legacyVariantCode;
          if (nextLegacyArr.length > 0) updatedVar.legacyVariantCodes = nextLegacyArr;
          return updatedVar;
        });

        if (changed) {
          snapshot.variants = p.variants;
          setFields.variants = nextVariants;
          updatedVariantsCount++;
        }
      }

      // 3: Gỡ parentSetProductId mồ côi
      const parentId = String(p.parentSetProductId || '').trim();
      if (parentId && !prodIdSet.has(parentId)) {
        snapshot.parentSetProductId = p.parentSetProductId;
        snapshot.packSize = p.packSize ?? 0;
        setFields.parentSetProductId = '';
        setFields.packSize = 0;
        cleanedParentCount++;
        log(`${p.code}: gỡ parentSetProductId mồ côi (${parentId})`);
      }

      if (Object.keys(setFields).length > 0) {
        await write(`${p.code} cập nhật ${Object.keys(setFields).join(',')}`, () =>
          prodCol.updateOne(
            { _id: new ObjectId(pid) },
            {
              $set: {
                ...setFields,
                [`__migratedBy.${NAME}`]: snapshot,
              },
            }
          )
        );
      }
    }

    log(
      `Hoàn tất: chuẩn hoá/bảo toàn mã con cho ${updatedVariantsCount} sản phẩm, gỡ parentSet mồ côi cho ${cleanedParentCount} sản phẩm`
    );
  },

  async down({ db, write }) {
    const prodCol = db.collection('products');
    const cursor = prodCol.find({ [`__migratedBy.${NAME}`]: { $exists: true } });
    for await (const p of cursor) {
      const snap = p.__migratedBy?.[NAME] || {};
      const restoreSet: Record<string, unknown> = {};
      if ('variants' in snap) restoreSet.variants = snap.variants;
      if ('parentSetProductId' in snap) restoreSet.parentSetProductId = snap.parentSetProductId;
      if ('packSize' in snap) restoreSet.packSize = snap.packSize;

      await write(`${p.code} hoàn tác ${Object.keys(restoreSet).join(',')}`, () =>
        prodCol.updateOne(
          { _id: p._id },
          {
            ...(Object.keys(restoreSet).length > 0 ? { $set: restoreSet } : {}),
            $unset: { [`__migratedBy.${NAME}`]: '' },
          }
        )
      );
    }
  },
};

export default migration;
