/**
 * Helpers for badge images stored in R2. The API accepts PNG, JPEG, and
 * WebP images up to 2 MB and detects the type from the file signature.
 */

export const BADGE_IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";
export const MAX_BADGE_IMAGE_BYTES = 2 * 1024 * 1024;

export type BadgeImageType = {
  ext: "png" | "jpg" | "webp";
  contentType: string;
};

export class BadgeImageError extends Error {}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.length < signature.length) {
    return false;
  }
  return signature.every((byte, index) => bytes[index] === byte);
}

// Detect the image type from the magic bytes, not from the file header.
export function detectBadgeImageType(bytes: Uint8Array): BadgeImageType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { ext: "png", contentType: "image/png" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  const riff = startsWith(bytes, [0x52, 0x49, 0x46, 0x46]);
  const webp =
    bytes.length >= 12 &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP";
  if (riff && webp) {
    return { ext: "webp", contentType: "image/webp" };
  }
  return null;
}

export async function validateBadgeImage(file: File): Promise<{
  bytes: Uint8Array;
  type: BadgeImageType;
}> {
  if (file.size > MAX_BADGE_IMAGE_BYTES) {
    throw new BadgeImageError("The image must be 2 MB or smaller.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectBadgeImageType(bytes);
  if (!type) {
    throw new BadgeImageError("The image must be a PNG, JPEG, or WebP file.");
  }
  return { bytes, type };
}

// Key for a new badge image. The version makes the key unique on replace.
export function badgeImageKey(
  id: string,
  ext: string,
  version?: string,
): string {
  return version
    ? `badge/${id}-${version}.${ext}`
    : `badge/${id}.${ext}`;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

export function publicBadgeImageUrl(baseUrl: string, key: string): string {
  return `${trimTrailingSlash(baseUrl)}/${key}`;
}

// Return the R2 key of a public badge URL only when the key belongs
// to the given badge. External URLs and other objects return undefined.
export function badgeImageKeyFromUrl(
  baseUrl: string,
  url: string,
  badgeId: string,
): string | undefined {
  const urlPrefix = `${trimTrailingSlash(baseUrl)}/badge/`;
  if (!url.startsWith(urlPrefix)) {
    return undefined;
  }
  const key = `badge/${url.slice(urlPrefix.length)}`;
  const keyPrefix = `badge/${badgeId}`;
  if (!key.startsWith(keyPrefix)) {
    return undefined;
  }
  const suffix = key.slice(keyPrefix.length);
  const ext = "\\.(?:png|jpg|webp)$";
  const unversioned = new RegExp(`^${ext}`);
  const versioned = new RegExp(
    "^-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" +
      ext,
    "i",
  );
  if (!unversioned.test(suffix) && !versioned.test(suffix)) {
    return undefined;
  }
  return key;
}

export async function putBadgeImage(
  bucket: R2Bucket,
  key: string,
  bytes: Uint8Array,
  type: BadgeImageType,
): Promise<void> {
  await bucket.put(key, bytes, {
    httpMetadata: {
      contentType: type.contentType,
      cacheControl: BADGE_IMAGE_CACHE_CONTROL,
    },
  });
}

export async function deleteBadgeImage(
  bucket: R2Bucket,
  key: string,
): Promise<void> {
  await bucket.delete(key);
}
