import mongoose, { Schema, Document } from 'mongoose';

export type BannerPosition = 'HOME_HERO' | 'HOME_SUB' | 'CATEGORY_TOP' | 'POPUP' | 'NEWS_BANNER';
export type BannerStatus = 'ACTIVE' | 'INACTIVE';

export interface IBanner extends Document {
  title: string;
  subtitle?: string;
  position: BannerPosition;
  targetCategoryId?: string;
  imageUrl: string;
  mobileImageUrl?: string;
  linkUrl?: string;
  linkText?: string;
  openInNewTab?: boolean;
  sortOrder: number;
  status: BannerStatus;
  startAt?: Date | null;
  endAt?: Date | null;
  createdBy?: string;
  createdByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const BannerSchema = new Schema<IBanner>(
  {
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, default: '', trim: true },
    position: {
      type: String,
      enum: ['HOME_HERO', 'HOME_SUB', 'CATEGORY_TOP', 'POPUP', 'NEWS_BANNER'],
      required: true,
      default: 'HOME_HERO',
      index: true,
    },
    targetCategoryId: { type: String, default: '', trim: true, index: true },
    imageUrl: { type: String, required: true, trim: true },
    mobileImageUrl: { type: String, default: '', trim: true },
    linkUrl: { type: String, default: '', trim: true },
    linkText: { type: String, default: '', trim: true },
    openInNewTab: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE', index: true },
    startAt: { type: Date, default: null },
    endAt: { type: Date, default: null },
    createdBy: { type: String, default: '' },
    createdByName: { type: String, default: '' },
  },
  { timestamps: true }
);

BannerSchema.index({ position: 1, status: 1, sortOrder: 1 });

export const BannerModel = mongoose.model<IBanner>('Banner', BannerSchema);
