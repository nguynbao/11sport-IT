import { StaffModel, IStaff } from '../models/Staff';
import { CategoryModel, ICategory } from '../models/Category';
import { BrandModel, IBrand } from '../models/Brand';
import { ProductModel, IProduct } from '../models/Product';
import { StockMovementModel, IStockMovement } from '../models/StockMovement';
import { ImportReceiptModel, IImportReceipt } from '../models/ImportReceipt';
import { CustomerModel, ICustomer } from '../models/Customer';
import { OrderModel, IOrder } from '../models/Order';
import { ReturnExchangeModel, IReturnExchange } from '../models/ReturnExchange';
import { PromotionModel, IPromotion } from '../models/Promotion';
import { AttendanceModel, IAttendance } from '../models/Attendance';
import { LeaveRequestModel, ILeaveRequest } from '../models/LeaveRequest';
import { ShiftAssignmentModel, IShiftAssignment } from '../models/ShiftAssignment';
import { ShiftHandoverModel, IShiftHandover } from '../models/ShiftHandover';
import { HolidayModel, IHoliday } from '../models/Holiday';
import { AttendanceConfigModel, IAttendanceConfig } from '../models/AttendanceConfig';
import { ServiceTypeModel, IServiceType } from '../models/ServiceType';
import { ServiceOrderModel, IServiceOrder } from '../models/ServiceOrder';
import { ShopProductListingModel, IShopProductListing } from '../models/ShopProductListing';
import { BannerModel, IBanner } from '../models/Banner';
import { NewsCategoryModel, INewsCategory } from '../models/NewsCategory';
import { NewsArticleModel, INewsArticle } from '../models/NewsArticle';
import { ContactRequestModel, IContactRequest } from '../models/ContactRequest';
import { SiteSettingsModel, ISiteSettings } from '../models/SiteSettings';
import { ShopCartModel, IShopCart } from '../models/ShopCart';
import { Repository } from './base.repository';

export { Repository, memoryStore } from './base.repository';

export const staffRepo = new Repository<IStaff>(StaffModel, 'staffs');
export const categoryRepo = new Repository<ICategory>(CategoryModel, 'categories');
export const brandRepo = new Repository<IBrand>(BrandModel, 'brands');
export const productRepo = new Repository<IProduct>(ProductModel, 'products');
export const stockMovementRepo = new Repository<IStockMovement>(StockMovementModel, 'stock_movements');
export const importReceiptRepo = new Repository<IImportReceipt>(ImportReceiptModel, 'import_receipts');
export const customerRepo = new Repository<ICustomer>(CustomerModel, 'customers');
export const orderRepo = new Repository<IOrder>(OrderModel, 'orders');
export const returnExchangeRepo = new Repository<IReturnExchange>(ReturnExchangeModel, 'return_exchanges');
export const promotionRepo = new Repository<IPromotion>(PromotionModel, 'promotions');
export const attendanceRepo = new Repository<IAttendance>(AttendanceModel, 'attendances');
export const leaveRequestRepo = new Repository<ILeaveRequest>(LeaveRequestModel, 'leave_requests');
export const shiftAssignmentRepo = new Repository<IShiftAssignment>(ShiftAssignmentModel, 'shift_assignments');
export const shiftHandoverRepo = new Repository<IShiftHandover>(ShiftHandoverModel, 'shift_handovers');
export const holidayRepo = new Repository<IHoliday>(HolidayModel, 'holidays');
export const attendanceConfigRepo = new Repository<IAttendanceConfig>(AttendanceConfigModel, 'attendance_configs');
export const serviceTypeRepo = new Repository<IServiceType>(ServiceTypeModel, 'service_types');
export const serviceOrderRepo = new Repository<IServiceOrder>(ServiceOrderModel, 'service_orders');
export const shopProductListingRepo = new Repository<IShopProductListing>(
  ShopProductListingModel,
  'shop_product_listings'
);
export const bannerRepo = new Repository<IBanner>(BannerModel, 'banners');
export const newsCategoryRepo = new Repository<INewsCategory>(NewsCategoryModel, 'news_categories');
export const newsArticleRepo = new Repository<INewsArticle>(NewsArticleModel, 'news_articles');
export const contactRequestRepo = new Repository<IContactRequest>(
  ContactRequestModel,
  'contact_requests'
);
export const siteSettingsRepo = new Repository<ISiteSettings>(SiteSettingsModel, 'site_settings');
export const shopCartRepo = new Repository<IShopCart>(ShopCartModel, 'shop_carts');
