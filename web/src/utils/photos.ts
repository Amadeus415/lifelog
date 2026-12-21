/** Listing exact types, without HEIC, makes iPhones hand over JPEGs. */
export const ACCEPTED_PHOTOS = 'image/jpeg,image/png,image/webp,image/avif,image/gif,image/tiff';

const MAX_BYTES = 25 * 1024 * 1024; // The server's limit per photo.

type Report = (message: string, options: { tone: 'error' }) => void;

/** Drops files the server would refuse, saying why. */
export function usablePhotos(files: File[], report: Report): File[] {
  return files.filter((file) => {
    if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
      report(`${file.name} is HEIC, which Lifelog can’t read. Export it as JPEG first.`, { tone: 'error' });
      return false;
    }
    if (!file.type.startsWith('image/')) {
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
