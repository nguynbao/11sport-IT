import type { Migration } from '../types';

const NAME = '20261203000002-split-collided-transfer-codes';
const BATCH_GAP_MS = 5 * 60 * 1000; // các dòng cùng người + cùng chiều chuyển trong vòng 5 phút coi là cùng 1 phiếu

/**
 * Tách các bút toán TRANSFER bị gán trùng mã phiếu (VD: PXK-0021 chứa 83 dòng từ 13/11 đến 02/12
 * do lỗi sinh mã count + 1 trước đây) thành các mã PXK-xxxx riêng biệt theo đúng từng đợt chuyển thực tế.
 */
const migration: Migration = {
  description: 'Tách các bút toán chuyển kho bị dùng trùng mã PXK thành từng phiếu riêng theo đợt chuyển',

  async up({ db, log, write }) {
    const movCol = db.collection('stockmovements');
    const transfers = await movCol
      .find({ type: 'TRANSFER' })
      .sort({ createdAt: 1, _id: 1 })
      .toArray();

    let maxNum = 0;
    const byCode = new Map<string, any[]>();
    for (const m of transfers) {
      const code = String(m.referenceCode || '').trim();
      const match = /^PXK-(\d+)$/i.exec(code);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
      if (!code) continue;
      if (!byCode.has(code)) byCode.set(code, []);
      byCode.get(code)!.push(m);
    }

    let splitGroups = 0;
    let updatedMovements = 0;

    for (const [code, list] of byCode.entries()) {
      if (list.length <= 1) continue;

      // Gom thành các đợt chuyển thực tế: cùng người + cùng kho nguồn/đích + cách nhau <= 5 phút
      const batches: any[][] = [];
      for (const m of list) {
        const prevBatch = batches[batches.length - 1];
        if (!prevBatch) {
          batches.push([m]);
          continue;
        }
        const last = prevBatch[prevBatch.length - 1];
        const sameActor = String(last.performedBy || '') === String(m.performedBy || '');
        const sameDirection =
          String(last.fromWarehouse || '') === String(m.fromWarehouse || '') &&
          String(last.toWarehouse || '') === String(m.toWarehouse || '');
        const gapMs =
          new Date(m.createdAt).getTime() - new Date(last.createdAt).getTime();

        if (sameActor && sameDirection && gapMs <= BATCH_GAP_MS) {
          prevBatch.push(m);
        } else {
          batches.push([m]);
        }
      }

      if (batches.length <= 1) continue;

      // Đợt đầu tiên giữ nguyên mã gốc; các đợt tiếp theo cấp mã mới tăng dần từ maxNum + 1
      for (let i = 1; i < batches.length; i++) {
        const batch = batches[i];
        if (batch.every((m) => m.__migratedBy?.[NAME])) continue;

        maxNum += 1;
        const newCode = `PXK-${String(maxNum).padStart(4, '0')}`;
        splitGroups += 1;

        for (const m of batch) {
          if (m.__migratedBy?.[NAME]) continue;
          updatedMovements += 1;
          await write(`${code} -> ${newCode} (${m.productCode} x${m.quantityChange})`, () =>
            movCol.updateOne(
              { _id: m._id },
              {
                $set: {
                  referenceCode: newCode,
                  [`__migratedBy.${NAME}`]: { oldReferenceCode: code },
                },
              }
            )
          );
        }
      }
    }

    log(`Đã tách ${splitGroups} đợt chuyển kho mới (${updatedMovements} bút toán được cấp lại mã PXK)`);
  },

  async down({ db, write }) {
    const movCol = db.collection('stockmovements');
    const cursor = movCol.find({ [`__migratedBy.${NAME}`]: { $exists: true } });
    for await (const m of cursor) {
      const oldCode = m.__migratedBy?.[NAME]?.oldReferenceCode;
      if (!oldCode) continue;
      await write(`${m.referenceCode} -> ${oldCode}`, () =>
        movCol.updateOne(
          { _id: m._id },
          {
            $set: { referenceCode: oldCode },
            $unset: { [`__migratedBy.${NAME}`]: '' },
          }
        )
      );
    }
  },
};

export default migration;
