import { Router } from 'express';
import {
  deleteShopCartSessionHandler,
  getShopBannersHandler,
  getShopBrandsHandler,
  getShopCartSessionHandler,
  getShopCategoriesHandler,
  getShopHomeHandler,
  getShopNewsCategoriesHandler,
  getShopNewsDetailHandler,
  getShopNewsHandler,
  getShopProductDetailHandler,
  getShopProductsHandler,
  getShopSalesHandler,
  getShopSettingsHandler,
  postShopCartPreviewHandler,
  postShopContactHandler,
  postShopNewsShareHandler,
  postShopProductShareHandler,
  putShopCartSessionHandler,
} from '../controllers/shopPublic.controller';

export const shopPublicRouter = Router();

shopPublicRouter.get('/shop/home', getShopHomeHandler);
shopPublicRouter.get('/shop/settings', getShopSettingsHandler);
shopPublicRouter.get('/shop/categories', getShopCategoriesHandler);
shopPublicRouter.get('/shop/brands', getShopBrandsHandler);
shopPublicRouter.get('/shop/products', getShopProductsHandler);
shopPublicRouter.get('/shop/products/:slugOrId', getShopProductDetailHandler);
shopPublicRouter.post('/shop/products/:idOrSlug/share', postShopProductShareHandler);
shopPublicRouter.post('/shop/cart/preview', postShopCartPreviewHandler);
shopPublicRouter.get('/shop/cart/:sessionId', getShopCartSessionHandler);
shopPublicRouter.put('/shop/cart/:sessionId', putShopCartSessionHandler);
shopPublicRouter.delete('/shop/cart/:sessionId', deleteShopCartSessionHandler);
shopPublicRouter.get('/shop/banners', getShopBannersHandler);
shopPublicRouter.get('/shop/sales', getShopSalesHandler);
shopPublicRouter.get('/shop/news-categories', getShopNewsCategoriesHandler);
shopPublicRouter.get('/shop/news', getShopNewsHandler);
shopPublicRouter.get('/shop/news/:slugOrId', getShopNewsDetailHandler);
shopPublicRouter.post('/shop/news/:idOrSlug/share', postShopNewsShareHandler);
shopPublicRouter.post('/shop/contacts', postShopContactHandler);
