import mongoose, { Schema, Document } from 'mongoose';

export type ConsignmentStatus =
  | 'PENDING'
  | 'ON_SALE'
  | 'RESERVED'
  | 'SOLD'
  | 'PAID_OUT'
  | 'RETURNED';

export interface IConsignmentHistory {
  from: string;
  to: string;
  at: Date;
  by: string;
  byName: string;
  note: string;
}

export interface IConsignmentRacket extends Document {
  code: string;
  name: string;
  brand: string;
  price: number;
  ownerName: string;
  ownerPhone: string;
  status: ConsignmentStatus;
  reservedFor?: { name: string; phone: string; deposit: number } | null;
  soldAt?: Date | null;
  paidOutAt?: Date | null;
  note: string;
  history: IConsignmentHistory[];
  createdBy: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const HistorySchema = new Schema<IConsignmentHistory>(
  {
    from: { type: String, default: '' },
    to: { type: String, required: true },
    at: { type: Date, default: Date.now },
    by: { type: String, default: '' },
    byName: { type: String, default: '' },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const ConsignmentRacketSchema = new Schema<IConsignmentRacket>(
  {
    code: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    brand: { type: String, required: true, trim: true },
    price: { type: Number, required: true },
    ownerName: { type: String, required: true, trim: true },
    ownerPhone: { type: String, required: true, trim: true, index: true },
    status: {
      type: String,
      enum: ['PENDING', 'ON_SALE', 'RESERVED', 'SOLD', 'PAID_OUT', 'RETURNED'],
      default: 'PENDING',
      index: true,
    },
    reservedFor: {
      type: new Schema({ name: String, phone: String, deposit: { type: Number, default: 0 } }, { _id: false }),
      default: null,
    },
    soldAt: { type: Date, default: null },
    paidOutAt: { type: Date, default: null },
    note: { type: String, default: '' },
    history: { type: [HistorySchema], default: [] },
    createdBy: { type: String, default: '' },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

export const ConsignmentRacketModel = mongoose.model<IConsignmentRacket>(
  'ConsignmentRacket',
  ConsignmentRacketSchema
);
