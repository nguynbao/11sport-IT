// Cập nhật tồn kho theo file Excel kiểm kê (kế hoạch đã sinh sẵn trong scripts/data).
// Dùng:  node scripts/apply-excel-stock.mjs --uri "<MONGODB_URI>" --db <tên db>          (dry-run, KHÔNG ghi)
//        node scripts/apply-excel-stock.mjs --uri "<MONGODB_URI>" --db <tên db> --apply  (ghi thật)
// Mỗi thay đổi ghi 1 StockMovement loại ADJUSTMENT (mã KK-EXCEL-20261203) để cân Sổ kho.
import { MongoClient, ObjectId } from 'mongodb';
import fs from 'fs';
const arg = (k) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : undefined; };
const apply = process.argv.includes('--apply');
const uri = arg('--uri'), dbName = arg('--db');
if (!uri || !dbName) { console.error('Thiếu --uri hoặc --db'); process.exit(1); }
const plan = JSON.parse(fs.readFileSync(new URL('./data/stock-plan-20261203.json', import.meta.url)));
const REF = 'KK-EXCEL-20261203';
const FL = { f1: 'FLOOR_1', f2: 'FLOOR_2' };
const c = await MongoClient.connect(uri); const db = c.db(dbName);
const P = db.collection('products'), M = db.collection('stockmovements');
let n = 0, drift = 0;
for (const it of plan) {
  const p = await P.findOne({ _id: new ObjectId(it.pid) }) ?? await P.findOne({ _id: it.pid });
  if (!p) { console.log('!! không thấy', it.code); continue; }
  const hasV = it.vcode && Array.isArray(p.variants);
  const norm = (x) => String(x ?? '').trim().toLowerCase();
  let vi = hasV ? p.variants.findIndex(v => v.variantCode === it.vcode) : -1;
  if (hasV && vi < 0) { // mã con có thể đã đổi (recode) -> khớp theo mã cũ, rồi theo Màu + Size
    vi = p.variants.findIndex(v => v.legacyVariantCode === it.vcode || (v.legacyVariantCodes || []).includes(it.vcode));
    if (vi < 0) {
      const m = p.variants.map((v, i) => [v, i]).filter(([v]) => norm(v.color) === norm(it.color) && norm(v.size) === norm(it.size));
      if (m.length === 1) vi = m[0][1];
    }
    if (vi >= 0) console.log(`   (khớp theo màu/size, mã con hiện tại: ${p.variants[vi].variantCode})`);
  }
  if (hasV && vi < 0) { console.log('!! không thấy biến thể', it.vcode); continue; }
  const cur = hasV ? p.variants[vi] : p;
  const next = { f1: cur.stockFloor1 ?? 0, f2: cur.stockFloor2 ?? 0 };
  const cb = { ...next };
  for (const [k, v] of Object.entries(it.set)) next[k] = v;
  if (cb.f1 !== it.before.f1 || cb.f2 !== it.before.f2) { drift++; console.log(`~~ lệch so với backup: ${it.name} ${it.color} ${it.size} hiện ${cb.f1}/${cb.f2}, backup ${it.before.f1}/${it.before.f2}`); }
  console.log(`${apply ? 'SET' : 'DRY'} ${it.name} ${it.color} ${it.size}: T1 ${cb.f1}->${next.f1} | T2 ${cb.f2}->${next.f2}`);
  if (!apply) continue;
  const $set = {};
  const pre = hasV ? `variants.${vi}.` : '';
  $set[pre + 'stockFloor1'] = next.f1; $set[pre + 'stockFloor2'] = next.f2; $set[pre + 'stock'] = next.f1 + next.f2;
  if (hasV) {
    const vs = p.variants.map((v, i) => i === vi ? { f1: next.f1, f2: next.f2 } : { f1: v.stockFloor1 ?? 0, f2: v.stockFloor2 ?? 0 });
    $set.stockFloor1 = vs.reduce((s, v) => s + v.f1, 0); $set.stockFloor2 = vs.reduce((s, v) => s + v.f2, 0);
    $set.stock = $set.stockFloor1 + $set.stockFloor2;
  }
  await P.updateOne({ _id: p._id }, { $set });
  for (const k of ['f1', 'f2']) {
    const d = next[k] - cb[k]; if (!d) continue;
    await M.insertOne({ type: 'ADJUSTMENT', productId: String(p._id), productCode: p.code, productName: p.name, color: it.color || '', size: it.size || '',
      categoryId: p.categoryId || '', unit: p.unit || 'Cái', quantityChange: d, balanceBefore: cb[k], balanceAfter: next[k], warehouseLocation: FL[k],
      fromWarehouse: '', toWarehouse: '', referenceType: 'ADJUSTMENT', referenceId: '', referenceCode: REF, performedBy: 'SYSTEM', performedByName: 'Kiểm kê Excel 03/12/2026',
      performedByRole: '', note: 'Điều chỉnh tồn theo file Excel kiểm kê thực tế', createdAt: new Date(), updatedAt: new Date() });
  }
  n++;
}
console.log(`\n${apply ? 'Đã cập nhật' : 'Sẽ cập nhật'} ${apply ? n : plan.length} dòng; lệch backup: ${drift}`);
await c.close();
