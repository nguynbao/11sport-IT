import { handle } from '../shared/http';
import {
  clearShopCartSession,
  createShopContact,
  getShopBanners,
  getShopBrands,
  getShopCartSession,
  getShopCategories,
  getShopHome,
  getShopNewsDetail,
  getShopProductDetail,
  getShopSales,
  getShopSettings,
  listShopNews,
  listShopNewsCategories,
  listShopProducts,
  previewShopCart,
  saveShopCartSession,
  shareShopNews,
  shareShopProduct,
} from '../services/shop';

export const getShopHomeHandler = handle(() => getShopHome());
export const getShopSettingsHandler = handle(() => getShopSettings());
export const getShopCategoriesHandler = handle(() => getShopCategories());
export const getShopBrandsHandler = handle((req) => getShopBrands(req.query));
export const getShopProductsHandler = handle((req) => listShopProducts(req.query));
export const getShopProductDetailHandler = handle((req) =>
  getShopProductDetail(req.params.slugOrId, req.query)
);
export const postShopProductShareHandler = handle((req) =>
  shareShopProduct(req.params.idOrSlug, req.body)
);
export const postShopCartPreviewHandler = handle((req) => previewShopCart(req.body));
export const getShopCartSessionHandler = handle((req) => getShopCartSession(req.params.sessionId));
export const putShopCartSessionHandler = handle((req) =>
  saveShopCartSession(req.params.sessionId, req.body)
);
export const deleteShopCartSessionHandler = handle((req) =>
  clearShopCartSession(req.params.sessionId)
);
export const getShopBannersHandler = handle((req) => getShopBanners(req.query));
export const getShopSalesHandler = handle((req) => getShopSales(req.query));
export const getShopNewsCategoriesHandler = handle(() => listShopNewsCategories());
export const getShopNewsHandler = handle((req) => listShopNews(req.query));
export const getShopNewsDetailHandler = handle((req) =>
  getShopNewsDetail(req.params.slugOrId, req.query)
);
export const postShopNewsShareHandler = handle((req) =>
  shareShopNews(req.params.idOrSlug, req.body)
);
export const postShopContactHandler = handle((req) => createShopContact(req.body));
