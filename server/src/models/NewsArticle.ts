import mongoose, { Schema, Document } from 'mongoose';

export type NewsArticleStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface INewsArticle extends Document {
  title: string;
  slug: string;
  categoryId: string;
  thumbnail?: string;
  summary?: string;
  contentHtml: string;
  tags: string[];
  isFeatured: boolean;
  status: NewsArticleStatus;
  publishedAt?: Date | null;
  authorId?: string;
  authorName?: string;
  seoTitle?: string;
  seoDescription?: string;
  viewCount: number;
  shareCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const NewsArticleSchema = new Schema<INewsArticle>(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    categoryId: { type: String, required: true, index: true },
    thumbnail: { type: String, default: '', trim: true },
    summary: { type: String, default: '', trim: true },
    contentHtml: { type: String, required: true },
    tags: { type: [String], default: [] },
    isFeatured: { type: Boolean, default: false, index: true },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
      default: 'DRAFT',
      index: true,
    },
    publishedAt: { type: Date, default: null, index: true },
    authorId: { type: String, default: '' },
    authorName: { type: String, default: '' },
    seoTitle: { type: String, default: '', trim: true },
    seoDescription: { type: String, default: '', trim: true },
    viewCount: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

NewsArticleSchema.index({ status: 1, publishedAt: -1 });

export const NewsArticleModel = mongoose.model<INewsArticle>('NewsArticle', NewsArticleSchema);
