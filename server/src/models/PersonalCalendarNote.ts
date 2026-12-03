import mongoose, { Schema, Document } from 'mongoose';

export interface IPersonalCalendarNote extends Document {
  staffId: mongoose.Types.ObjectId;
  date: string; // YYYY-MM-DD
  note: string;
  createdAt: Date;
  updatedAt: Date;
}

const PersonalCalendarNoteSchema = new Schema<IPersonalCalendarNote>(
  {
    staffId: { type: Schema.Types.ObjectId, ref: 'Staff', required: true, index: true },
    date: { type: String, required: true },
    note: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

PersonalCalendarNoteSchema.index({ staffId: 1, date: 1 }, { unique: true });

export const PersonalCalendarNoteModel = mongoose.model<IPersonalCalendarNote>(
  'PersonalCalendarNote',
  PersonalCalendarNoteSchema
);
