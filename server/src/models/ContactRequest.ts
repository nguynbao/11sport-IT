import mongoose, { Schema, Document } from 'mongoose';

export type ContactStatus = 'NEW' | 'PROCESSING' | 'DONE' | 'SPAM';

export interface IContactRequest extends Document {
  code: string;
  fullName: string;
  phone: string;
  email?: string;
  subject?: string;
  message: string;
  productId?: string;
  productCode?: string;
  productName?: string;
  sourceUrl?: string;
  status: ContactStatus;
  staffNote?: string;
  handledBy?: string;
  handledByName?: string;
  handledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ContactRequestSchema = new Schema<IContactRequest>(
  {
    code: { type: String, required: true, unique: true, trim: true, uppercase: true },
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true },
    subject: { type: String, default: '', trim: true },
    message: { type: String, required: true, trim: true },
    productId: { type: String, default: '', trim: true },
    productCode: { type: String, default: '', trim: true },
    productName: { type: String, default: '', trim: true },
    sourceUrl: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['NEW', 'PROCESSING', 'DONE', 'SPAM'],
      default: 'NEW',
      index: true,
    },
    staffNote: { type: String, default: '', trim: true },
    handledBy: { type: String, default: '' },
    handledByName: { type: String, default: '' },
    handledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

ContactRequestSchema.index({ status: 1, createdAt: -1 });

export const ContactRequestModel = mongoose.model<IContactRequest>(
  'ContactRequest',
  ContactRequestSchema
);
