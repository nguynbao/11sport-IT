import mongoose, { Schema, Document } from 'mongoose';

export type StockMovementType =
  | 'IMPORT'
  | 'SALE'
  | 'RETURN'
  | 'EXCHANGE_IN'
  | 'EXCHANGE_OUT'
  | 'ADJUSTMENT'
  | 'TRANSFER';

export interface IStockMovement extends Document {
  type: StockMovementType;
  productId: string;
  productCode: string;
  /** v5.0: mã cũ trước chuẩn hoá */
  legacyCode?: string;
  productName: string;
  color?: string;
  size?: string;
  categoryId: string;
  unit: string;
  quantityChange: number;
  balanceBefore: number;
  balanceAfter: number;
  /** Kho liên quan (FLOOR_1 | FLOOR_2 | ONLINE) */
  warehouseLocation?: 'FLOOR_1' | 'FLOOR_2' | 'ONLINE';
  /** Kho nguồn khi xuất chuyển kho (TRANSFER) */
  fromWarehouse?: 'FLOOR_1' | 'FLOOR_2' | 'ONLINE';
  /** Kho đích khi xuất chuyển kho (TRANSFER) */
  toWarehouse?: 'FLOOR_1' | 'FLOOR_2' | 'ONLINE';
  referenceType: 'IMPORT_RECEIPT' | 'ORDER' | 'RETURN_EXCHANGE' | 'ADJUSTMENT' | 'TRANSFER';
  referenceId: string;
  referenceCode: string;
  performedBy: string;
  performedByName: string;
  performedByRole?: string;
  note: string;
  createdAt: Date;
  updatedAt: Date;
}

const StockMovementSchema = new Schema<IStockMovement>(
  {
    type: {
      type: String,
      enum: ['IMPORT', 'SALE', 'RETURN', 'EXCHANGE_IN', 'EXCHANGE_OUT', 'ADJUSTMENT', 'TRANSFER'],
      required: true,
      index: true,
    },
    productId: { type: String, required: true, index: true },
    productCode: { type: String, required: true },
    legacyCode: { type: String },
    productName: { type: String, required: true },
    color: { type: String, default: '' },
    size: { type: String, default: '' },
    categoryId: { type: String, default: '' },
    unit: { type: String, default: 'Cái' },
    quantityChange: { type: Number, required: true },
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    warehouseLocation: { type: String, default: 'FLOOR_1' },
    fromWarehouse: { type: String, default: '' },
    toWarehouse: { type: String, default: '' },
    referenceType: {
      type: String,
      enum: ['IMPORT_RECEIPT', 'ORDER', 'RETURN_EXCHANGE', 'ADJUSTMENT', 'TRANSFER'],
      required: true,
    },
    referenceId: { type: String, default: '' },
    referenceCode: { type: String, required: true },
    performedBy: { type: String, default: 'SYSTEM' },
    performedByName: { type: String, default: 'Hệ thống' },
    performedByRole: { type: String, default: '' },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

StockMovementSchema.index({ type: 1, createdAt: -1 });
StockMovementSchema.index({ referenceId: 1 });
StockMovementSchema.index({ productId: 1, createdAt: -1 });

export const StockMovementModel = mongoose.model<IStockMovement>('StockMovement', StockMovementSchema);
