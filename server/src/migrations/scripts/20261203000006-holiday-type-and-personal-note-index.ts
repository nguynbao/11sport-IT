import type { Migration } from '../types';

const NAME = '20261203000006-holiday-type-and-personal-note-index';

/**
 * 1. Ngày lễ lưu trước khi có phân loại thiếu trường `type`. Bổ sung `type` từ `isOfficialDayOff`
 *    (false => EVENT, còn lại => OFFICIAL) để dữ liệu cũ khớp mô hình OFFICIAL | EVENT | REMINDER.
 *    Chỉ chạm document THIẾU `type` (bỏ qua marker ẩn `__DELETED__`), đánh dấu __migratedBy để hoàn tác.
 * 2. Tạo index unique { staffId, date } cho collection ghi chú cá nhân (collection Mongoose `personalcalendarnotes`).
 *    Chỉ TẠO index, không xóa dữ liệu / index nào.
 */
const migration: Migration = {
  description: 'Bổ sung `type` cho ngày lễ cũ và tạo index ghi chú cá nhân trên Lịch công',

  async up({ db, log, write }) {
    const holidays = db.collection('holidays');
    const filter = { type: { $exists: false }, name: { $ne: '__DELETED__' } };
    const total = await holidays.countDocuments(filter);
    const events = await holidays.countDocuments({ ...filter, isOfficialDayOff: false });
    log(`Ngày lễ thiếu type: ${total} (EVENT: ${events}, OFFICIAL: ${total - events})`);

    const marker = { [`__migratedBy.${NAME}`]: true };
    await write(`set type=EVENT cho ${events} ngày lễ không nghỉ chính thức`, () =>
      holidays.updateMany({ ...filter, isOfficialDayOff: false }, { $set: { type: 'EVENT', ...marker } })
    );
    await write(`set type=OFFICIAL cho ${total - events} ngày lễ còn lại`, () =>
      holidays.updateMany(filter, { $set: { type: 'OFFICIAL', ...marker } })
    );

    try {
      await write('createIndex personalcalendarnotes {staffId:1,date:1} UNIQUE', () =>
        db
          .collection('personalcalendarnotes')
          .createIndex({ staffId: 1, date: 1 }, { unique: true, name: 'staffId_1_date_1' })
      );
    } catch (e: any) {
      // 85/86: index đã tồn tại (vd Mongoose autoIndex đã tạo trước) — bỏ qua
      log(`⚠ Bỏ qua index personalcalendarnotes: ${e?.codeName || ''} ${e?.message || e}`);
    }
  },

  async down({ db, write }) {
    const marker = `__migratedBy.${NAME}`;
    await write('unset type của ngày lễ đã được migration này bổ sung', () =>
      db
        .collection('holidays')
        .updateMany({ [marker]: true }, { $unset: { type: '', [marker]: '' } })
    );
    // Không xóa index khi hoàn tác (an toàn).
  },
};

export default migration;
