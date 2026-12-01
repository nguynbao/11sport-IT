import mongoose, { Schema, Document } from 'mongoose';

export type ImportReceiptStatus = 'DRAFT' | 'CHECKING' | 'COMPLETED';
export type WarehouseFloor = 'FLOOR_1' | 'FLOOR_2' | 'ONLINE';

export interface IScanCount {
  userId: string;
  name: string;
  role?: string;
  quantity: number;
}

export interface IImportReceiptItem {
  stt: number;
  productId?: string;
  productCode: string;
  /** v5.0: mã cũ trước chuẩn hoá */
  legacyCode?: string;
  legacyVariantCode?: string;
  /** Mã con riêng theo thuộc tính (Màu, Size): [Mã gốc][MÀU][SIZE] (VD: GASIA221401DO38) */
  variantCode?: string;
  productName: string;
  brand?: string;
  /** v5.0: thông tin quy chuẩn mã mới trên dòng nhập kho */
  brandId?: string;
  versionName?: string;
  versionCode?: string;
  color?: string;
  /** Danh sách 1 hoặc nhiều mã màu Hex hiển thị trực quan & làm viền box (VD: ["#FFFFFF", "#18181B"]) */
  colorHexes?: string[];
  /** v5.0: ColorCode trong mã con (sản phẩm mã mới) */
  colorCode?: string;
  size?: string;
  categoryId: string;
  unit: string;
  expectedQuantity: number;
  actualQuantity: number;
  /** Giá gốc (đơn giá nhập, VND) do thủ kho nhập */
  costPrice: number;
  /** Giá bán niêm yết (VND) do thủ kho / quản lý nhập */
  sellingPrice?: number;
  /** Số chiếc đã quét tag ở bước kiểm thực tế */
  scannedQuantity: number;
  /** Người quét kiểm gần nhất (do server ghi, không nhận từ client) */
  checkedBy?: string;
  checkedByName?: string;
  checkedByRole?: string;
  checkedAt?: Date;
  /** Số chiếc từng nhân viên đã quét kiểm */
  scanCounts?: IScanCount[];
  /** Mã vạch EAN/Code128 trên tem của dòng hàng (= variantCode nếu có thuộc tính, ngược lại = productCode) */
  barcode?: string;
  note: string;
  isChecked: boolean;
  isConfirmed: boolean;
  discrepancyNote: string;
}

export interface IImportReceipt extends Document {
  code: string;
  status: ImportReceiptStatus;
  /** Kho đích nhận hàng: Kho Tầng 1 (FLOOR_1), Kho Tầng 2 (FLOOR_2) hoặc Kho Online (ONLINE) */
  targetWarehouse?: WarehouseFloor;
  defaultCategoryId: string;
  note: string;
  items: IImportReceiptItem[];
  createdBy: string;
  createdByName: string;
  createdByRole?: string;
  completedBy?: string;
  completedByName?: string;
  completedByRole?: string;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ImportReceiptItemSchema = new Schema<IImportReceiptItem>(
  {
    stt: { type: Number, required: true },
    productId: { type: String, default: '' },
    productCode: { type: String, required: true },
    legacyCode: { type: String },
    legacyVariantCode: { type: String },
    variantCode: { type: String, default: '' },
    productName: { type: String, required: true },
    brand: { type: String, default: '' },
    brandId: { type: String, default: '' },
    versionName: { type: String, default: '' },
    versionCode: { type: String, default: '' },
    color: { type: String, default: '' },
    colorHexes: { type: [String], default: [] },
    colorCode: { type: String, default: '' },
    size: { type: String, default: '' },
    categoryId: { type: String, default: '' },
    unit: { type: String, default: 'Cái' },
    expectedQuantity: { type: Number, required: true, default: 0 },
    actualQuantity: { type: Number, required: true, default: 0 },
    costPrice: { type: Number, default: 0, min: 0 },
    sellingPrice: { type: Number, default: 0, min: 0 },
    scannedQuantity: { type: Number, default: 0, min: 0 },
    checkedBy: { type: String, default: '' },
    checkedByName: { type: String, default: '' },
    checkedByRole: { type: String, default: '' },
    checkedAt: { type: Date },
    scanCounts: {
      type: [
        {
          userId: { type: String, default: '' },
          name: { type: String, default: '' },
          role: { type: String, default: '' },
          quantity: { type: Number, default: 0 },
          _id: false,
        },
      ],
      default: [],
    },
    barcode: { type: String, default: '' },
    note: { type: String, default: '' },
    isChecked: { type: Boolean, default: false },
    isConfirmed: { type: Boolean, default: false },
    discrepancyNote: { type: String, default: '' },
  },
  { _id: false }
);

const ImportReceiptSchema = new Schema<IImportReceipt>(
  {
    code: { type: String, required: true, unique: true },
    status: { type: String, enum: ['DRAFT', 'CHECKING', 'COMPLETED'], default: 'DRAFT' },
    targetWarehouse: { type: String, enum: ['FLOOR_1', 'FLOOR_2', 'ONLINE'], default: 'FLOOR_1' },
    defaultCategoryId: { type: String, default: '' },
    note: { type: String, default: '' },
    items: { type: [ImportReceiptItemSchema], default: [] },
    createdBy: { type: String, default: '' },
    createdByName: { type: String, default: '' },
    createdByRole: { type: String, default: '' },
    completedBy: { type: String, default: '' },
    completedByName: { type: String, default: '' },
    completedByRole: { type: String, default: '' },
    completedAt: { type: Date },
  },
  { timestamps: true }
);

ImportReceiptSchema.index({ createdAt: -1 });
ImportReceiptSchema.index({ status: 1, createdAt: -1 });

export const ImportReceiptModel = mongoose.model<IImportReceipt>('ImportReceipt', ImportReceiptSchema);
