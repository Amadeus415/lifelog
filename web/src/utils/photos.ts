const onPhone = /iPhone|iPad|Android/.test(navigator.userAgent);

/** Left out on phones: an iPhone hands over a JPEG when HEIC isn't listed. */
export const ACCEPTED_PHOTOS = `image/jpeg,image/png,image/webp,image/avif,image/gif,image/tiff${onPhone ? '' : ',.heic,.heif'}`;

const MAX_BYTES = 25 * 1024 * 1024; // The server's limit per photo.

type Report = (message: string, options: { tone: 'error' }) => void;

/** Some browsers don't recognise HEIC and give it no type. */
export const isPhoto = (file: File) => file.type.startsWith('image/') || /\.hei[cf]$/i.test(file.name);

/** Drops files the server would refuse, saying why. */
export function usablePhotos(files: File[], report: Report): File[] {
  return files.filter((file) => {
    if (!isPhoto(file)) {
      report(`${file.name} isn’t a photo.`, { tone: 'error' });
      return false;
    }
    if (file.size > MAX_BYTES) {
      report(`${file.name} is over 25 MB.`, { tone: 'error' });
      return false;
    }
    return true;
  });
}
