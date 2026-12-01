import { handle } from '../shared/http';
import {
  createCloudinaryUploadSignature,
  createCmsBanner,
  createCmsNews,
  createCmsNewsCategory,
  deleteCmsBanner,
  deleteCmsContact,
  deleteCmsNews,
  deleteCmsNewsCategory,
  getCmsNewsById,
  getCmsShopProduct,
  getCmsSiteSettings,
  listCmsBanners,
  listCmsContacts,
  listCmsNews,
  listCmsNewsCategories,
  listCmsShopProducts,
  reorderCmsBanners,
  togglePublishCmsShopProduct,
  updateCmsBanner,
  updateCmsContact,
  updateCmsNews,
  updateCmsNewsCategory,
  updateCmsSiteSettings,
  upsertCmsShopProduct,
} from '../services/shop';

export const postCmsShopMediaSignatureHandler = handle((req, ctx) =>
  createCloudinaryUploadSignature(ctx, req.body)
);

export const getCmsShopProductsHandler = handle((req, ctx) =>
  listCmsShopProducts(ctx, req.query)
);
export const getCmsShopProductHandler = handle((req, ctx) =>
  getCmsShopProduct(ctx, req.params.productId)
);
export const putCmsShopProductHandler = handle((req, ctx) =>
  upsertCmsShopProduct(ctx, req.params.productId, req.body)
);
export const patchCmsShopProductPublishHandler = handle((req, ctx) =>
  togglePublishCmsShopProduct(ctx, req.params.productId, req.body)
);

export const getCmsBannersHandler = handle((req, ctx) => listCmsBanners(ctx, req.query));
export const postCmsBannerHandler = handle((req, ctx) => createCmsBanner(ctx, req.body));
export const patchCmsBannerHandler = handle((req, ctx) =>
  updateCmsBanner(ctx, req.params.id, req.body)
);
export const patchCmsBannersReorderHandler = handle((req, ctx) =>
  reorderCmsBanners(ctx, req.body)
);
export const deleteCmsBannerHandler = handle((req, ctx) => deleteCmsBanner(ctx, req.params.id));

export const getCmsNewsCategoriesHandler = handle((_req, ctx) => listCmsNewsCategories(ctx));
export const postCmsNewsCategoryHandler = handle((req, ctx) =>
  createCmsNewsCategory(ctx, req.body)
);
export const patchCmsNewsCategoryHandler = handle((req, ctx) =>
  updateCmsNewsCategory(ctx, req.params.id, req.body)
);
export const deleteCmsNewsCategoryHandler = handle((req, ctx) =>
  deleteCmsNewsCategory(ctx, req.params.id)
);

export const getCmsNewsHandler = handle((req, ctx) => listCmsNews(ctx, req.query));
export const getCmsNewsByIdHandler = handle((req, ctx) => getCmsNewsById(ctx, req.params.id));
export const postCmsNewsHandler = handle((req, ctx) => createCmsNews(ctx, req.body));
export const patchCmsNewsHandler = handle((req, ctx) => updateCmsNews(ctx, req.params.id, req.body));
export const deleteCmsNewsHandler = handle((req, ctx) => deleteCmsNews(ctx, req.params.id));

export const getCmsContactsHandler = handle((req, ctx) => listCmsContacts(ctx, req.query));
export const patchCmsContactHandler = handle((req, ctx) =>
  updateCmsContact(ctx, req.params.id, req.body)
);
export const deleteCmsContactHandler = handle((req, ctx) => deleteCmsContact(ctx, req.params.id));

export const getCmsSiteSettingsHandler = handle((_req, ctx) => getCmsSiteSettings(ctx));
export const putCmsSiteSettingsHandler = handle((req, ctx) =>
  updateCmsSiteSettings(ctx, req.body)
);
