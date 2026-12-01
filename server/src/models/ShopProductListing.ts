import mongoose, { Schema, Document } from 'mongoose';

export interface IShopGalleryImage {
  url: string;
  alt?: string;
  color?: string;
  sortOrder?: number;
}

export interface IShopProductSpec {
  label: string;
  value: string;
}

export interface IVariantShopConfig {
  variantKey: string;
  variantCode?: string;
  salePrice?: number;
  imageUrl?: string;
}

export interface IShopProductListing extends Document {
  productId: string;
  isPublished: boolean;
  slug: string;
  thumbnail: string;
  galleryImages: IShopGalleryImage[];
  videoUrl: string;
  badgeText: string;
  warrantyInfo: string;
  shortDescription: string;
  descriptionHtml: string;
  specs: IShopProductSpec[];
  salePrice: number;
  saleStartAt?: Date | null;
  saleEndAt?: Date | null;
  variantShopConfigs: IVariantShopConfig[];
  isFeatured: boolean;
  isBestSeller: boolean;
  isNewArrival: boolean;
  sortOrder: number;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  viewCount: number;
  shareCount: number;
  updatedBy?: string;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ShopGalleryImageSchema = new Schema<IShopGalleryImage>(
  {
    url: { type: String, required: true, trim: true },
    alt: { type: String, default: '', trim: true },
    color: { type: String, default: '', trim: true },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const ShopProductSpecSchema = new Schema<IShopProductSpec>(
  {
    label: { type: String, required: true, trim: true },
    value: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const VariantShopConfigSchema = new Schema<IVariantShopConfig>(
  {
    variantKey: { type: String, required: true, trim: true },
    variantCode: { type: String, default: '', trim: true, uppercase: true },
    salePrice: { type: Number, min: 0 },
    imageUrl: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const ShopProductListingSchema = new Schema<IShopProductListing>(
  {
    productId: { type: String, required: true, unique: true, index: true },
    isPublished: { type: Boolean, default: false, index: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    thumbnail: { type: String, default: '', trim: true },
    galleryImages: { type: [ShopGalleryImageSchema], default: [] },
    videoUrl: { type: String, default: '', trim: true },
    badgeText: { type: String, default: '', trim: true },
    warrantyInfo: { type: String, default: '', trim: true },
    shortDescription: { type: String, default: '', trim: true },
    descriptionHtml: { type: String, default: '' },
    specs: { type: [ShopProductSpecSchema], default: [] },
    salePrice: { type: Number, default: 0, min: 0 },
    saleStartAt: { type: Date, default: null },
    saleEndAt: { type: Date, default: null },
    variantShopConfigs: { type: [VariantShopConfigSchema], default: [] },
    isFeatured: { type: Boolean, default: false, index: true },
    isBestSeller: { type: Boolean, default: false },
    isNewArrival: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
    tags: { type: [String], default: [] },
    seoTitle: { type: String, default: '', trim: true },
    seoDescription: { type: String, default: '', trim: true },
    seoKeywords: { type: String, default: '', trim: true },
    viewCount: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
    updatedBy: { type: String, default: '' },
    updatedByName: { type: String, default: '' },
  },
  { timestamps: true }
);

export const ShopProductListingModel = mongoose.model<IShopProductListing>(
  'ShopProductListing',
  ShopProductListingSchema
);
