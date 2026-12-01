import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { ApiError } from '../shared/errors';
import {
  deleteCmsBannerHandler,
  deleteCmsContactHandler,
  deleteCmsNewsCategoryHandler,
  deleteCmsNewsHandler,
  getCmsBannersHandler,
  getCmsContactsHandler,
  getCmsNewsByIdHandler,
  getCmsNewsCategoriesHandler,
  getCmsNewsHandler,
  getCmsShopProductHandler,
  getCmsShopProductsHandler,
  getCmsSiteSettingsHandler,
  patchCmsBannerHandler,
  patchCmsBannersReorderHandler,
  patchCmsContactHandler,
  patchCmsNewsCategoryHandler,
  patchCmsNewsHandler,
  patchCmsShopProductPublishHandler,
  postCmsBannerHandler,
  postCmsNewsCategoryHandler,
  postCmsNewsHandler,
  postCmsShopMediaSignatureHandler,
  putCmsShopProductHandler,
  putCmsSiteSettingsHandler,
} from '../controllers/shopCms.controller';

export const shopCmsRouter = Router();

shopCmsRouter.use('/cms/shop', requireAuth, (req, _res, next) => {
  if (req.isFallbackUser) {
    next(new ApiError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để sử dụng chức năng này'));
    return;
  }
  next();
});

shopCmsRouter.post('/cms/shop/media/signature', postCmsShopMediaSignatureHandler);

shopCmsRouter.get('/cms/shop/products', getCmsShopProductsHandler);
shopCmsRouter.get('/cms/shop/products/:productId', getCmsShopProductHandler);
shopCmsRouter.put('/cms/shop/products/:productId', putCmsShopProductHandler);
shopCmsRouter.patch('/cms/shop/products/:productId/publish', patchCmsShopProductPublishHandler);

shopCmsRouter.get('/cms/shop/banners', getCmsBannersHandler);
shopCmsRouter.post('/cms/shop/banners', postCmsBannerHandler);
shopCmsRouter.patch('/cms/shop/banners/reorder', patchCmsBannersReorderHandler);
shopCmsRouter.patch('/cms/shop/banners/:id', patchCmsBannerHandler);
shopCmsRouter.delete('/cms/shop/banners/:id', deleteCmsBannerHandler);

shopCmsRouter.get('/cms/shop/news-categories', getCmsNewsCategoriesHandler);
shopCmsRouter.post('/cms/shop/news-categories', postCmsNewsCategoryHandler);
shopCmsRouter.patch('/cms/shop/news-categories/:id', patchCmsNewsCategoryHandler);
shopCmsRouter.delete('/cms/shop/news-categories/:id', deleteCmsNewsCategoryHandler);

shopCmsRouter.get('/cms/shop/news', getCmsNewsHandler);
shopCmsRouter.get('/cms/shop/news/:id', getCmsNewsByIdHandler);
shopCmsRouter.post('/cms/shop/news', postCmsNewsHandler);
shopCmsRouter.patch('/cms/shop/news/:id', patchCmsNewsHandler);
shopCmsRouter.delete('/cms/shop/news/:id', deleteCmsNewsHandler);

shopCmsRouter.get('/cms/shop/contacts', getCmsContactsHandler);
shopCmsRouter.patch('/cms/shop/contacts/:id', patchCmsContactHandler);
shopCmsRouter.delete('/cms/shop/contacts/:id', deleteCmsContactHandler);

shopCmsRouter.get('/cms/shop/settings', getCmsSiteSettingsHandler);
shopCmsRouter.put('/cms/shop/settings', putCmsSiteSettingsHandler);
