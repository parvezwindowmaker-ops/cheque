export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The size to store a picture at: unchanged if small, otherwise scaled so its long edge equals `max`. */
export function scaledSize(w: number, h: number, max: number): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= max) return { w, h };
  const k = max / long;
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/** Cuts `rect` (in the picture's own pixels) out of the picture and returns it as a file. */
export function cropToBlob(image: CanvasImageSource, rect: CropRect, mime: 'image/jpeg' | 'image/png'): Promise<Blob> {
  const size = scaledSize(Math.round(rect.w), Math.round(rect.h), 2000);
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('This browser cannot edit pictures.'));
  ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, size.w, size.h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be prepared.'))), mime, 0.92);
  });
}
