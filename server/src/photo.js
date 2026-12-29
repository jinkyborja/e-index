import { MAX_PHOTO_BYTES, PHOTO_SIZE_MESSAGE, PHOTO_TYPES, PHOTO_TYPE_MESSAGE } from '../../shared/profile-photo.js';
import { HttpError } from './errors.js';

function detectType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6))) return 'image/gif';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// Checks the actual file contents, not only the type the browser claims.
export function assertProfilePhoto(photo) {
  if (photo === '') return;
  const comma = photo.indexOf(',');
  const type = /^data:([a-z/]+);base64$/.exec(photo.slice(0, Math.max(comma, 0)))?.[1];
  const encoded = photo.slice(comma + 1);
  if (!PHOTO_TYPES.includes(type) || encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new HttpError(400, 'INVALID_PHOTO', PHOTO_TYPE_MESSAGE);
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > MAX_PHOTO_BYTES) throw new HttpError(400, 'PHOTO_TOO_LARGE', PHOTO_SIZE_MESSAGE);
  if (detectType(bytes) !== type) throw new HttpError(400, 'INVALID_PHOTO', PHOTO_TYPE_MESSAGE);
}
