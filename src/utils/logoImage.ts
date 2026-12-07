export const SUPPORTED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const MAX_RAW_LOGO_FILE_BYTES = 20 * 1024 * 1024; // 20 MB upper guard
export const TARGET_LOGO_MAX_BYTES = 220 * 1024; // ~220 KB compressed target
export const MAX_LOGO_DATA_URL_LENGTH = 1_500_000; // ~1.1 MB decoded safety cap
const MAX_LOGO_DIMENSION = 420;
const SKIP_REENCODE_MAX_BYTES = 110 * 1024;

const VALID_LOGO_DATA_URL_REGEX =
  /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

export function isValidLogoDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return false;
  return VALID_LOGO_DATA_URL_REGEX.test(trimmed);
}

export function isSupportedLogoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/webp'
  ) {
    return true;
  }
  const name = (file.name || '').toLowerCase();
  return (
    name.endsWith('.png') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.webp')
  );
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('READ_FAILED'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('READ_FAILED'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
    img.src = src;
  });
}

function canvasHasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 252) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export interface OptimizedLogoResult {
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
  wasCompressed: boolean;
}

export async function compressAndOptimizeLogo(file: File): Promise<OptimizedLogoResult> {
  if (!isSupportedLogoFile(file)) {
    throw new Error('UNSUPPORTED_LOGO_FORMAT');
  }
  if (file.size <= 0 || file.size > MAX_RAW_LOGO_FILE_BYTES) {
    throw new Error('INVALID_LOGO_SIZE');
  }

  let objectUrl: string | null = null;
  let img: HTMLImageElement;

  try {
    objectUrl = URL.createObjectURL(file);
    img = await loadImageElement(objectUrl);
  } catch {
    const fallbackDataUrl = await readFileAsDataUrl(file);
    img = await loadImageElement(fallbackDataUrl);
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    throw new Error('INVALID_IMAGE_DIMENSIONS');
  }

  // If the uploaded file is already compact and well-sized, preserve it verbatim
  if (
    file.size <= SKIP_REENCODE_MAX_BYTES &&
    naturalWidth <= MAX_LOGO_DIMENSION &&
    naturalHeight <= MAX_LOGO_DIMENSION
  ) {
    const originalDataUrl = await readFileAsDataUrl(file);
    const normalized = originalDataUrl.replace(/^data:image\/jpg;/i, 'data:image/jpeg;');
    if (isValidLogoDataUrl(normalized)) {
      return {
        dataUrl: normalized,
        width: naturalWidth,
        height: naturalHeight,
        byteSize: estimateDataUrlBytes(normalized),
        wasCompressed: false,
      };
    }
  }

  const renderAtDimension = (maxDim: number): {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    width: number;
    height: number;
  } => {
    const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('CANVAS_UNAVAILABLE');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return { canvas, ctx, width, height };
  };

  const dimensionSteps = [MAX_LOGO_DIMENSION, 320, 240];
  let bestCandidate: OptimizedLogoResult | null = null;

  for (const maxDim of dimensionSteps) {
    const { canvas, ctx, width, height } = renderAtDimension(maxDim);
    const hasAlpha = canvasHasTransparency(ctx, width, height);

    const candidates: string[] = [];
    if (hasAlpha) {
      const webpHigh = canvas.toDataURL('image/webp', 0.88);
      if (webpHigh.startsWith('data:image/webp')) candidates.push(webpHigh);
      const webpMed = canvas.toDataURL('image/webp', 0.78);
      if (webpMed.startsWith('data:image/webp')) candidates.push(webpMed);
      const png = canvas.toDataURL('image/png');
      candidates.push(png);
    } else {
      const jpegHigh = canvas.toDataURL('image/jpeg', 0.86);
      candidates.push(jpegHigh);
      const webpHigh = canvas.toDataURL('image/webp', 0.86);
      if (webpHigh.startsWith('data:image/webp')) candidates.push(webpHigh);
      const jpegMed = canvas.toDataURL('image/jpeg', 0.74);
      candidates.push(jpegMed);
    }

    // Pick the smallest valid candidate that meets quality & budget
    for (const url of candidates) {
      if (!isValidLogoDataUrl(url)) continue;
      const byteSize = estimateDataUrlBytes(url);
      if (!bestCandidate || byteSize < bestCandidate.byteSize) {
        bestCandidate = {
          dataUrl: url,
          width,
          height,
          byteSize,
          wasCompressed: true,
        };
      }
      if (byteSize <= TARGET_LOGO_MAX_BYTES) {
        return {
          dataUrl: url,
          width,
          height,
          byteSize,
          wasCompressed: true,
        };
      }
    }
  }

  if (bestCandidate && isValidLogoDataUrl(bestCandidate.dataUrl)) {
    return bestCandidate;
  }

  throw new Error('LOGO_COMPRESSION_FAILED');
}
