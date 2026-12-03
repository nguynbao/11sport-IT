import mongoose, { Schema, Document } from 'mongoose';

export type HolidayType = 'OFFICIAL' | 'EVENT' | 'REMINDER';

export interface IHoliday extends Document {
  date: string; // YYYY-MM-DD
  name: string;
  note?: string;
  type?: HolidayType;
  /** Nhắc nhở CON gắn vào ngày lễ / sự kiện (chỉ dùng khi type = OFFICIAL | EVENT) */
  reminderTitle?: string;
  reminderNote?: string;
  isOfficialDayOff?: boolean;
  lunarDate?: string;
  createdAt: Date;
  updatedAt: Date;
}

const HolidaySchema = new Schema<IHoliday>(
  {
    date: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    note: { type: String, default: '', trim: true },
    type: { type: String, enum: ['OFFICIAL', 'EVENT', 'REMINDER'], default: 'OFFICIAL' },
    reminderTitle: { type: String, default: '', trim: true },
    reminderNote: { type: String, default: '', trim: true },
    isOfficialDayOff: { type: Boolean, default: true },
    lunarDate: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

export const HolidayModel = mongoose.model<IHoliday>('Holiday', HolidaySchema);
