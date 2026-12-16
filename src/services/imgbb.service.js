import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

/**
 * Uploads a base64 image payload to ImgBB using the server-side API key.
 */
export async function uploadImageToImgbb(imageBase64, name = 'caresync-upload') {
  if (!env.imgbbApiKey) {
    throw new AppError(
      'ImgBB upload is not configured on the server (missing IMGBB_API_KEY). You may paste a direct image URL instead.',
      503
    );
  }

  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new AppError('Image data is required for upload', 400);
  }

  const cleanedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleanedBase64) {
    throw new AppError('Invalid base64 image payload', 400);
  }

  const formBody = new URLSearchParams();
  formBody.append('image', cleanedBase64);
  formBody.append('name', name);

  const response = await fetch(
    `https://api.imgbb.com/1/upload?key=${encodeURIComponent(env.imgbbApiKey)}`,
    {
      method: 'POST',
      body: formBody,
    }
  );

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || !payload?.data?.url) {
    const errorMsg = payload?.error?.message || 'ImgBB image upload failed';
    throw new AppError(errorMsg, 502);
  }

  return {
    url: payload.data.display_url || payload.data.url,
    deleteUrl: payload.data.delete_url || '',
  };
}
