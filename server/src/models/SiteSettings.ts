import mongoose, { Schema, Document } from 'mongoose';

export interface IShopAddress {
  name: string;
  address: string;
  phone?: string;
  mapUrl?: string;
}

export interface ISiteSettings extends Document {
  key: string;
  shopName: string;
  slogan: string;
  logoUrl: string;
  faviconUrl: string;
  hotline: string;
  email: string;
  openingHours: string;
  announcementBar: {
    enabled: boolean;
    text: string;
    linkUrl?: string;
  };
  copyrightText: string;
  addresses: IShopAddress[];
  socials: {
    facebook?: string;
    zalo?: string;
    tiktok?: string;
    youtube?: string;
    instagram?: string;
  };
  policies: {
    aboutHtml?: string;
    warrantyPolicyHtml?: string;
    returnPolicyHtml?: string;
    shippingPolicyHtml?: string;
    privacyPolicyHtml?: string;
  };
  seo: {
    defaultTitle?: string;
    defaultDescription?: string;
    defaultOgImage?: string;
  };
  updatedBy?: string;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ShopAddressSchema = new Schema<IShopAddress>(
  {
    name: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    phone: { type: String, default: '', trim: true },
    mapUrl: { type: String, default: '', trim: true },
  },
  { _id: false }
);

const SiteSettingsSchema = new Schema<ISiteSettings>(
  {
    key: { type: String, required: true, unique: true, default: 'DEFAULT' },
    shopName: { type: String, default: '11 Sport', trim: true },
    slogan: { type: String, default: '', trim: true },
    logoUrl: { type: String, default: '', trim: true },
    faviconUrl: { type: String, default: '', trim: true },
    hotline: { type: String, default: '076.576.3456', trim: true },
    email: { type: String, default: '', trim: true },
    openingHours: { type: String, default: '08:00 - 21:30', trim: true },
    announcementBar: {
      enabled: { type: Boolean, default: false },
      text: { type: String, default: '', trim: true },
      linkUrl: { type: String, default: '', trim: true },
    },
    copyrightText: { type: String, default: '', trim: true },
    addresses: {
      type: [ShopAddressSchema],
      default: [
        {
          name: 'Showroom 11 Sport',
          address: '24 Tố Hữu, P. Hòa Cường, TP. Đà Nẵng',
          phone: '076.576.3456',
          mapUrl: '',
        },
      ],
    },
    socials: {
      facebook: { type: String, default: '' },
      zalo: { type: String, default: '' },
      tiktok: { type: String, default: '' },
      youtube: { type: String, default: '' },
      instagram: { type: String, default: '' },
    },
    policies: {
      aboutHtml: { type: String, default: '' },
      warrantyPolicyHtml: { type: String, default: '' },
      returnPolicyHtml: { type: String, default: '' },
      shippingPolicyHtml: { type: String, default: '' },
      privacyPolicyHtml: { type: String, default: '' },
    },
    seo: {
      defaultTitle: { type: String, default: '11 Sport - Cửa hàng dụng cụ & thời trang thể thao' },
      defaultDescription: { type: String, default: '' },
      defaultOgImage: { type: String, default: '' },
    },
    updatedBy: { type: String, default: '' },
    updatedByName: { type: String, default: '' },
  },
  { timestamps: true }
);

export const SiteSettingsModel = mongoose.model<ISiteSettings>('SiteSettings', SiteSettingsSchema);
