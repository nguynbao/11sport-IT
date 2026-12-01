# Đặc tả yêu cầu: Hệ thống API Website Shop & Kho Online (`11 Sport`)

> **Phiên bản**: v1.0  
> **Nhánh triển khai**: `feature/implement-shop-api`  
> **Phạm vi giai đoạn hiện tại**: Tập trung hoàn toàn vào **Backend API (`server/`)** và **Hợp đồng API (`docs/`)** cho Trang Shop (Guest) và CMS Quản trị Website. Giao diện FE (`shop/`, `cms/`) sẽ làm ở giai đoạn tiếp theo.

---

## 1. Bối cảnh & Mục tiêu kinh doanh
- Hệ thống 11 Sport hiện có `server/` (REST API), `web/` (ứng dụng POS & Kho nội bộ cho nhân viên) và `cms/` (ứng dụng quản trị nội bộ).
- Cần mở rộng Backend API để phục vụ **Website bán hàng công khai (Shop)** ở chế độ **Guest** (khách xem hàng, xem chi tiết, chia sẻ, đọc tin tức, xem banner/sale, gửi liên hệ, thêm vào giỏ hàng kiểm tra tồn kho/giá) và **phần Quản trị Website trên CMS**.
- Mục tiêu cốt lõi:
  1. **Tách biệt hoàn toàn tồn kho Online với tồn kho bán quầy (POS)** bằng cách tạo **Kho thứ 3 độc lập (`ONLINE`)** để tránh bán trùng / âm kho giữa khách tại quầy và khách online.
  2. **Không trùng lặp danh mục sản phẩm**: dùng chung 1 bảng `Product` gốc (Mã SP chuẩn hoá, Category, Brand, Giá vốn, Giá niêm yết, Biến thể Màu/Size), chỉ tách **lớp hiển thị Website (`ShopProductListing`)** để không làm nặng payload POS.
  3. **Tối ưu vận hành CMS**: phân quyền rõ ràng cho `CEO | ADMIN | MARKETING` quản lý Kho Online, nội dung sản phẩm Web, Banner, Sale, Tin tức, Liên hệ và Thông tin chung Website (`SiteSettings`); ảnh lưu qua **Cloudinary**.

---

## 2. Phạm vi

### Trong phạm vi (In-scope)
- Mở rộng mô hình 2 kho (`FLOOR_1`, `FLOOR_2`) thành **3 kho độc lập (`FLOOR_1`, `FLOOR_2`, `ONLINE`)** trên `Product`, `IProductVariant`, `StockMovement`, phiếu chuyển kho, điều chỉnh kho và nhập kho.
- Các đầu API công khai (`/api/v1/shop/...`) ở chế độ **Guest**:
  - Trang chủ tổng hợp (`GET /shop/home`)
  - Danh mục sản phẩm & Thương hiệu (`GET /shop/categories`, `GET /shop/brands`)
  - Danh sách & Chi tiết sản phẩm (`GET /shop/products`, `GET /shop/products/:slugOrId`), lọc/sắp xếp/tìm kiếm/phân trang
  - Chia sẻ sản phẩm & tin tức (`POST /shop/products/:idOrSlug/share`, `POST /shop/news/:idOrSlug/share`, kèm OpenGraph metadata)
  - Giỏ hàng (**Cart**): Kiểm tra tồn Kho Online, tính giá hiệu lực (sale/biến thể), áp dụng khuyến mãi Web (`POST /shop/cart/preview` + lưu/đồng bộ giỏ Guest theo `sessionId` qua `GET/PUT/DELETE /shop/cart/:sessionId`)
  - Chương trình Sale / Khuyến mãi Web (`GET /shop/sales`)
  - Banner quảng cáo (`GET /shop/banners`)
  - Danh mục & Tin tức / Bài viết (`GET /shop/news-categories`, `GET /shop/news`, `GET /shop/news/:slugOrId`)
  - Thông tin Website (`GET /shop/settings`)
  - Gửi Liên hệ / Tư vấn (`POST /shop/contacts`)
- Các đầu API quản trị CMS (`/api/v1/cms/shop/...`) cho `CEO | ADMIN | MARKETING`:
  - Tạo chữ ký upload ảnh an toàn lên **Cloudinary** (`POST /cms/shop/media/signature`)
  - Quản lý Kho Online & nội dung hiển thị Web cho từng sản phẩm (`GET/PUT /cms/shop/products...`, `PATCH .../publish`)
  - CRUD Banner (kèm sắp xếp `reorder`), CRUD Danh mục Tin tức & Bài viết, CRUD/cập nhật trạng thái Liên hệ khách hàng, Cấu hình Thông tin Website (`SiteSettings`).
  - Mở rộng `Promotion` hỗ trợ kênh áp dụng (`channels: ['POS', 'WEB']`) và cho phép `MARKETING` quản lý khuyến mãi Web.

### Ngoài phạm vi (Out-of-scope giai đoạn này)
- API Checkout / Tạo đơn hàng Online chính thức / Thanh toán cổng VNPay, MoMo (sẽ làm demo ở FE trước, chưa cần viết API checkout).
- Đăng ký / Đăng nhập tài khoản Khách hàng (Customer Auth).
- Xây dựng giao diện FE (`shop/` hoặc màn hình mới trên `cms/`).

---

## 3. Tác nhân (Actors)
- **Khách vãng lai (Guest)**: Xem trang chủ, danh mục, sản phẩm, chi tiết, tin tức, sale, banner, thông tin shop; chia sẻ link; gửi form liên hệ; thao tác giỏ hàng (Cart).
- **Nhân viên Quản trị (`CEO`, `ADMIN`) & Marketing (`MARKETING`)**: Quản trị nội dung Website, bật/tắt hiển thị sản phẩm, thiết lập giá sale Web, quản lý banner, tin tức, liên hệ, thông tin shop.
- **Quản lý Kho / Kế toán (`CEO`, `ADMIN`, `ACCOUNTANT`)**: Điều chuyển hàng giữa `FLOOR_1 ↔ FLOOR_2 ↔ ONLINE`, nhập hàng vào kho `ONLINE`, điều chỉnh tồn kho.
- **Nhân viên quầy (`SALES`)**: Tiếp tục bán tại `FLOOR_1` như cũ; không thấy giá gốc và không thao tác trên Kho Online.

---

## 4. Quy tắc nghiệp vụ (Business Rules)

- **BR-01 (3 Kho độc lập)**: Mỗi sản phẩm và từng biến thể có 3 số tồn riêng: `stockFloor1`, `stockFloor2`, `stockOnline`. Tổng tồn `stock = stockFloor1 + stockFloor2 + stockOnline`. Bán hàng tại quầy (`POS`) vẫn **chỉ** trừ `stockFloor1`.
- **BR-02 (Chuyển kho 3 chiều)**: `POST /api/v1/inventory/transfers` cho phép chuyển giữa bất kỳ 2 kho khác nhau trong tập `{ FLOOR_1, FLOOR_2, ONLINE }`, kiểm tra đủ tồn tại kho nguồn theo đúng biến thể, tạo mã phiếu `PXK-xxxx` và ghi `StockMovement` đầy đủ.
- **BR-03 (Tách lớp hiển thị Website)**: Một sản phẩm chỉ xuất hiện trên Public Shop API khi `Product.status === 'ACTIVE'` **VÀ** `ShopProductListing.isPublished === true`. Không tự động đăng lên Web chỉ vì có tồn kho; ngược lại vẫn có thể cấu hình trước nội dung Web khi `stockOnline === 0` (trạng thái "Hết hàng" hoặc ẩn tùy bộ lọc `inStock=true`).
- **BR-04 (Bảo mật dữ liệu Public)**: Mọi endpoint `/api/v1/shop/...` **tuyệt đối không** trả `costPrice` (cả gốc lẫn biến thể), `stockFloor1`, `stockFloor2`, thông tin nhân sự nội bộ, hay dữ liệu đơn hàng POS. Chỉ trả `stockOnline` và `inStock` (`stockOnline > 0`).
- **BR-05 (Giá bán trên Shop)**: Giá hiệu lực của sản phẩm/biến thể trên Web ưu tiên:
  1. Nếu biến thể có `variantShopConfigs[].salePrice > 0` và nhỏ hơn giá bán biến thể → dùng giá sale biến thể;
  2. Nếu sản phẩm có `ShopProductListing.salePrice > 0` và nhỏ hơn `sellingPrice` → dùng `salePrice`;
  3. Ngược lại dùng `effectiveSellingPrice` (giá bán biến thể nếu > 0, hoặc `Product.sellingPrice`).
- **BR-06 (Giỏ hàng Guest & Kiểm tra tồn Online)**: Khi tính/lưu Cart (`POST /shop/cart/preview` hoặc `PUT /shop/cart/:sessionId`), server đối chiếu trực tiếp `stockOnline` của đúng biến thể (hoặc sản phẩm không có biến thể). Nếu `quantity > stockOnline`, vẫn trả về cấu trúc Cart kèm cờ `exceedsStock: true` và `availableStock: stockOnline` để FE hiển thị cảnh báo chính xác (và không trừ kho vì chưa có Checkout API).
- **BR-07 (Cloudinary Signature)**: Server dùng `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` từ biến môi trường để ký SHA-1 (`timestamp`, `folder`, `signature`) cho CMS upload trực tiếp lên Cloudinary; `API_SECRET` không bao giờ rời khỏi server.
- **BR-08 (Phân quyền CMS Shop)**: Mọi endpoint `/api/v1/cms/shop/...` bắt buộc có JWT hợp lệ thuộc nhóm role `CEO | ADMIN | MARKETING` (`403 FORBIDDEN` với các role khác). Riêng điều chuyển kho `ONLINE` tuân theo quyền quản lý kho hiện hành (`CEO | ADMIN | ACCOUNTANT`).

---

## 5. Tiêu chí nghiệm thu (Acceptance Criteria)

- **AC-01 (Kho Online độc lập)**:
  - *Given* sản phẩm có `stockFloor1 = 5`, `stockFloor2 = 10`, `stockOnline = 0`.
  - *When* quản lý tạo phiếu chuyển kho `fromWarehouse: "FLOOR_2"`, `toWarehouse: "ONLINE"`, `quantity: 4`.
  - *Then* `stockFloor2` còn `6`, `stockOnline` thành `4`, `stock` tổng vẫn là `15`, ghi nhận `StockMovement` loại `TRANSFER`, và POS bán quầy vẫn chỉ thấy `stockFloor1 = 5`.
- **AC-02 (Quản trị hiển thị & thông tin Web trên CMS)**:
  - *Given* đăng nhập role `MARKETING` (hoặc `ADMIN`/`CEO`).
  - *When* cập nhật `ShopProductListing` (`isPublished: true`, ảnh Cloudinary, `salePrice`, `slug`, `specs`) qua `PUT /api/v1/cms/shop/products/:productId`.
  - *Then* `GET /api/v1/shop/products` và `GET /api/v1/shop/products/:slug` trả về sản phẩm với giá sale đúng và **không chứa** `costPrice`, `stockFloor1`, `stockFloor2`.
- **AC-03 (Chặn lộ dữ liệu & phân quyền)**:
  - *Given* user có role `SALES` hoặc Guest chưa đăng nhập.
  - *When* gọi bất kỳ endpoint `/api/v1/cms/shop/...`.
  - *Then* server trả `401` (nếu chưa đăng nhập) hoặc `403` (nếu `SALES`/`HR`).
- **AC-04 (Cart Validate)**:
  - *Given* sản phẩm đang `isPublished = true` và `stockOnline = 2`.
  - *When* Guest gọi `POST /api/v1/shop/cart/preview` với `quantity = 5` (hoặc lưu vào `PUT /api/v1/shop/cart/:sessionId`).
  - *Then* server trả về item với `availableStock: 2`, `exceedsStock: true`, `isValid: false` (nhưng vẫn tính được `subtotal` để FE hiển thị cảnh báo điều chỉnh số lượng).
- **AC-05 (Banner, Sale, Tin tức, Chia sẻ, Liên hệ, SiteSettings)**:
  - *Given* CMS tạo Banner đang trong khung giờ, Tin tức trạng thái `PUBLISHED`, Khuyến mãi kênh `WEB`, SiteSettings.
  - *When* Guest gọi `GET /shop/home`, `GET /shop/banners`, `GET /shop/sales`, `GET /shop/news`, `POST /shop/products/:id/share`, `POST /shop/contacts`, `GET /shop/settings`.
  - *Then* tất cả endpoint trả đúng schema, đếm tăng `shareCount`, lưu `ContactRequest` trạng thái `NEW`, và CMS xem/cập nhật được liên hệ đó.
- **AC-06 (Cloudinary Signature)**:
  - *Given* cấu hình `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
  - *When* `MARKETING`/`ADMIN` gọi `POST /api/v1/cms/shop/media/signature`.
  - *Then* trả về `{ signature, timestamp, apiKey, cloudName, folder }` đúng chuẩn SHA-1 Cloudinary, không lộ `apiSecret`.

---

## 6. Thực thể dữ liệu mới & mở rộng
- **Mở rộng**: `Product` (+`stockOnline`, `variants[].stockOnline`), `Category` (+`imageUrl`, `sortOrder`), `Brand` (+`logoUrl`), `ImportReceipt` (`targetWarehouse`: `'FLOOR_1' | 'FLOOR_2' | 'ONLINE'`), `StockMovement` (`warehouseLocation`, `fromWarehouse`, `toWarehouse` hỗ trợ `'ONLINE'`), `Promotion` (+`channels`, `requireCode`, `bannerImage`).
- **Tạo mới**:
  - `ShopProductListing` (thông tin Web cho `Product`)
  - `ShopCart` (giỏ hàng Guest theo `sessionId` với TTL)
  - `Banner` (banner trang chủ / chuyên mục / popup)
  - `NewsCategory` & `NewsArticle` (tin tức / blog)
  - `ContactRequest` (liên hệ từ khách)
  - `SiteSettings` (cấu hình thông tin website tập trung, singleton)
