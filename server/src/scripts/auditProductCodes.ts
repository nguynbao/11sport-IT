/**
 * AUDIT (CHỈ ĐỌC) toàn bộ dữ liệu liên quan Mã sản phẩm theo quy chuẩn mới v5.0.
 *   npm run audit:codes [-- --strict] [out.json]
 * Không ghi gì vào DB.
 */
import dotenv from 'dotenv';
dotenv.config();

import fs from 'fs';
import { MongoClient } from 'mongodb';
import {
  buildRootCode,
  buildVariantKey,
  buildVariantSku,
  isLegacyProductCode,
  normalizeToCompactUpperCode,
} from '../shared/productCode';

type Issue = { type: string; [k: string]: any };

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/11sportDB';
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const out = args.find((a) => !a.startsWith('--'));
  const client = await MongoClient.connect(uri);
  const db = client.db();
  const issues: Issue[] = [];
  const add = (type: string, data: Record<string, any>) => issues.push({ type, ...data });

  const [categories, products, orders, returns, movements, receipts, promotions, handovers] = await Promise.all(
    ['categories', 'products', 'orders', 'returnexchanges', 'stockmovements', 'importreceipts', 'promotions', 'shifthandovers'].map(
      (c) => db.collection(c).find({}).toArray()
    )
  );

  const catById = new Map(categories.map((c: any) => [String(c._id), c]));
  const prodById = new Map(products.map((p: any) => [String(p._id), p]));
  const prodByCode = new Map<string, any[]>();
  const variantCodeOwners = new Map<string, string[]>();

  // ========== 1. PRODUCTS ==========
  for (const p of products as any[]) {
    const id = String(p._id);
    const code = String(p.code || '');
    prodByCode.set(code, [...(prodByCode.get(code) || []), p]);

    if (isLegacyProductCode(code)) add('PRODUCT_CODE_STILL_LEGACY_6DIGIT', { id, code, name: p.name });
    if (code !== normalizeToCompactUpperCode(code)) add('PRODUCT_CODE_NOT_UPPER_COMPACT', { id, code, name: p.name });
    if ((p.barcode || code) !== code) add('PRODUCT_BARCODE_NE_CODE', { id, code, barcode: p.barcode, name: p.name });
    if (p.legacyCode !== undefined || p.legacyCodes !== undefined) {
      add('PRODUCT_HAS_LEGACY_FIELD', { id, code, legacyCode: p.legacyCode, legacyCodes: p.legacyCodes });
    }

    const cat = catById.get(String(p.categoryId));
    if (!cat) {
      add('PRODUCT_CATEGORY_MISSING', { id, code, name: p.name, categoryId: p.categoryId });
    } else if (cat.skuCode && p.brandCode && p.versionCode) {
      const expectedRoot = buildRootCode(cat.skuCode, p.brandCode, p.versionCode);
      if (code !== expectedRoot) {
        add('PRODUCT_CODE_NE_V5_FORMULA', { id, code, expectedRoot, name: p.name });
      }
    } else {
      add('PRODUCT_MISSING_V5_METADATA', { id, code, name: p.name, brandCode: p.brandCode, versionCode: p.versionCode });
    }

    const variants: any[] = Array.isArray(p.variants) ? p.variants : [];
    const keys = new Set<string>();
    let sumV = 0;
    let sumF1 = 0;
    let sumF2 = 0;
    for (const v of variants) {
      if (v.legacyVariantCode !== undefined || v.legacyVariantCodes !== undefined) {
        add('VARIANT_HAS_LEGACY_FIELD', { id, code, variantCode: v.variantCode, legacyVariantCode: v.legacyVariantCode });
      }
      const expected = buildVariantSku(code, v.colorCode, v.size);
      if (v.variantCode !== expected) {
        add('VARIANT_CODE_MISMATCH', { id, code, name: p.name, color: v.color, size: v.size, stored: v.variantCode, expected });
      }
      if ((v.barcode || v.variantCode) !== v.variantCode) {
        add('VARIANT_BARCODE_NE_VARIANTCODE', { id, code, variantCode: v.variantCode, barcode: v.barcode });
      }
      const k = buildVariantKey(v.color, v.size);
      if (keys.has(k)) add('VARIANT_DUPLICATE_COLOR_SIZE', { id, code, name: p.name, color: v.color, size: v.size });
      keys.add(k);
      if (v.variantCode) variantCodeOwners.set(v.variantCode, [...(variantCodeOwners.get(v.variantCode) || []), id]);
      sumV += Number(v.stock) || 0;
      sumF1 += Number(v.stockFloor1) || 0;
      sumF2 += Number(v.stockFloor2) || 0;
    }
    if (variants.length > 0 && (sumV !== (Number(p.stock) || 0) || sumF1 !== (Number(p.stockFloor1) || 0) || sumF2 !== (Number(p.stockFloor2) || 0))) {
      add('PRODUCT_STOCK_NE_SUM_VARIANTS', { id, code, name: p.name, stock: p.stock, sumVariants: sumV, f1: p.stockFloor1, sumF1, f2: p.stockFloor2, sumF2 });
    }
    if (p.parentSetProductId && !prodById.has(String(p.parentSetProductId))) {
      add('PRODUCT_PARENT_SET_MISSING', { id, code, name: p.name, parentSetProductId: p.parentSetProductId });
    }
  }

  for (const [code, list] of prodByCode) if (list.length > 1) add('PRODUCT_CODE_DUPLICATE', { code, ids: list.map((p) => String(p._id)) });
  for (const [vc, owners] of variantCodeOwners) {
    if (owners.length > 1 && vc && !prodByCode.has(vc)) add('VARIANT_CODE_DUPLICATE', { variantCode: vc, owners });
    const clash = prodByCode.get(vc);
    if (clash && clash.some((p) => !owners.includes(String(p._id)))) {
      add('VARIANT_CODE_CLASH_PRODUCT_CODE', { variantCode: vc, owners, clashWith: clash.map((p) => String(p._id)) });
    }
  }

  // ========== 2. LINE ITEMS ==========
  function checkLine(collection: string, docCode: string, it: any) {
    if (it?.legacyCode !== undefined || it?.legacyVariantCode !== undefined) {
      add('LINE_HAS_LEGACY_FIELD', { collection, doc: docCode, productCode: it.productCode, legacyCode: it.legacyCode, legacyVariantCode: it.legacyVariantCode });
    }
    const p = prodById.get(String(it?.productId || ''));
    if (!p) {
      if (it?.productId) add('LINE_ORPHAN_PRODUCT', { collection, doc: docCode, productId: it.productId, productCode: it.productCode });
      return;
    }
    if (it.productCode !== p.code) {
      add('LINE_CODE_OUTDATED', { collection, doc: docCode, productId: it.productId, storedCode: it.productCode, currentCode: p.code });
    }
  }

  for (const o of orders as any[]) for (const it of o.items || []) checkLine('orders', o.orderCode, it);
  for (const r of returns as any[]) {
    for (const it of r.returnItems || []) checkLine('returnexchanges.returnItems', r.code, it);
    for (const it of r.exchangeItems || []) checkLine('returnexchanges.exchangeItems', r.code, it);
  }
  for (const m of movements as any[]) checkLine('stockmovements', `${m.referenceCode}#${m.type}`, m);
  for (const rc of receipts as any[]) {
    for (const it of rc.items || []) {
      checkLine('importreceipts', rc.code, it);
      const p = prodById.get(String(it?.productId || ''));
      if (p) {
        const key = buildVariantKey(it.color, it.size);
        const v = (p.variants || []).find((x: any) => x.variantKey === key);
        if (v && ((it.variantCode || '') !== v.variantCode || (it.barcode || '') !== v.variantCode)) {
          add('RECEIPT_VARIANT_BARCODE_MISMATCH', { doc: rc.code, productCode: p.code, variantCode: it.variantCode, barcode: it.barcode, expected: v.variantCode });
        }
      }
    }
  }
  for (const pr of promotions as any[]) {
    for (const it of pr.conditionProducts || []) checkLine('promotions.conditionProducts', pr.code, it);
    for (const it of pr.giftItems || []) checkLine('promotions.giftItems', pr.code, it);
  }
  for (const sh of handovers as any[]) {
    for (const d of sh.discrepancies || []) {
      if (d.legacyCode !== undefined) add('LINE_HAS_LEGACY_FIELD', { collection: 'shifthandovers', doc: sh.date, legacyCode: d.legacyCode });
      if (isLegacyProductCode(d.productCode)) add('HANDOVER_CODE_STILL_LEGACY', { doc: sh.date, productCode: d.productCode });
    }
  }

  const summary: Record<string, number> = {};
  for (const i of issues) summary[i.type] = (summary[i.type] || 0) + 1;
  const counts = {
    categories: categories.length,
    products: products.length,
    orders: orders.length,
    returnexchanges: returns.length,
    stockmovements: movements.length,
    importreceipts: receipts.length,
    promotions: promotions.length,
    shifthandovers: handovers.length,
  };
  console.log('DB:', uri.replace(/\/\/([^:@/]+):([^@/]+)@/, '//$1:***@'));
  console.log('Counts:', counts);
  if (issues.length === 0) {
    console.log('✔ Không phát hiện sai lệch mã nào — 100% đồng bộ chuẩn v5.0, không còn mã cũ.');
  } else {
    console.table(Object.entries(summary).sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count })));
  }
  if (out) fs.writeFileSync(out, JSON.stringify({ counts, summary, issues }, null, 2));
  await client.close();
  if (strict && issues.length > 0) {
    const blocking = issues.filter((i) => i.type !== 'LINE_ORPHAN_PRODUCT');
    if (blocking.length > 0) process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
