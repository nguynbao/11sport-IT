import mongoose, { Schema, Document } from 'mongoose';

export type NewsCategoryStatus = 'ACTIVE' | 'INACTIVE';

export interface INewsCategory extends Document {
  name: string;
  slug: string;
  description?: string;
  sortOrder: number;
  status: NewsCategoryStatus;
  createdAt: Date;
  updatedAt: Date;
}

const NewsCategorySchema = new Schema<INewsCategory>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    description: { type: String, default: '', trim: true },
    sortOrder: { type: Number, default: 0 },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE', index: true },
  },
  { timestamps: true }
);

export const NewsCategoryModel = mongoose.model<INewsCategory>('NewsCategory', NewsCategorySchema);
