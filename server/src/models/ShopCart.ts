import mongoose, { Schema, Document } from 'mongoose';

export interface IShopCartItem {
  productId: string;
  variantKey?: string;
  variantCode?: string;
  color?: string;
  size?: string;
  quantity: number;
}

export interface IShopCart extends Document {
  sessionId: string;
  items: IShopCartItem[];
  promotionCode?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ShopCartItemSchema = new Schema<IShopCartItem>(
  {
    productId: { type: String, required: true, trim: true },
    variantKey: { type: String, default: '', trim: true },
    variantCode: { type: String, default: '', trim: true, uppercase: true },
    color: { type: String, default: '', trim: true },
    size: { type: String, default: '', trim: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const ShopCartSchema = new Schema<IShopCart>(
  {
    sessionId: { type: String, required: true, unique: true, trim: true, index: true },
    items: { type: [ShopCartItemSchema], default: [] },
    promotionCode: { type: String, default: '', trim: true, uppercase: true },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true }
);

export const ShopCartModel = mongoose.model<IShopCart>('ShopCart', ShopCartSchema);
