import crypto from 'crypto';
import { env } from '../../config/env';
import { ApiError } from '../../shared/errors';
import { ServiceContext } from '../../shared/http';
import { ok, ServiceResult } from '../../shared/result';
import { assertShopManagerRole } from './shop.rules';

const ALLOWED_CLOUDINARY_FOLDERS = new Set([
  '11sport/products',
  '11sport/banners',
  '11sport/news',
  '11sport/brand',
  '11sport/general',
]);

export function createCloudinaryUploadSignature(
  ctx: ServiceContext,
  body: any
): ServiceResult {
  assertShopManagerRole(ctx.user?.role, ctx.isFallbackUser);

  const cloudName = env.cloudinaryCloudName;
  const apiKey = env.cloudinaryApiKey;
  const apiSecret = env.cloudinaryApiSecret;

  if (!cloudName || !apiKey || !apiSecret) {
    throw new ApiError(
      503,
      'CLOUDINARY_NOT_CONFIGURED',
      'Hệ thống chưa cấu hình Cloudinary (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET)'
    );
  }

  const rawFolder = String(body?.folder || '11sport/products').trim();
  const folder = ALLOWED_CLOUDINARY_FOLDERS.has(rawFolder) ? rawFolder : '11sport/general';
  const publicId = body?.publicId
    ? String(body.publicId)
        .trim()
        .replace(/[^a-zA-Z0-9/_-]/g, '')
    : '';
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign: Record<string, string | number> = {
    folder,
    timestamp,
  };
  if (publicId) {
    paramsToSign.public_id = publicId;
  }

  const signBase = Object.keys(paramsToSign)
    .sort()
    .map((k) => `${k}=${paramsToSign[k]}`)
    .join('&');

  const signature = crypto
    .createHash('sha1')
    .update(`${signBase}${apiSecret}`)
    .digest('hex');

  return ok(
    {
      cloudName,
      apiKey,
      timestamp,
      folder,
      ...(publicId ? { publicId } : {}),
      signature,
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
    },
    {}
  );
}
