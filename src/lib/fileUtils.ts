import type { SubmissionAttachment } from './types.ts';

export const ACCEPTED_UPLOAD_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

export const MAX_ATTACHMENTS = 6;
export const MAX_PDF_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMAGE_SOURCE_BYTES = 10 * 1024 * 1024; // 10 MB before compression

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

function compressImage(file: File, maxDimension = 1400, quality = 0.8): Promise<{ dataUrl: string; byteSize: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak dapat diproses.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Gagal memproses kanvas gambar.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Part = dataUrl.split(',')[1] || '';
        const byteSize = Math.ceil((base64Part.length * 3) / 4);
        resolve({ dataUrl, byteSize });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function prepareAttachment(file: File): Promise<SubmissionAttachment> {
  if (!ACCEPTED_UPLOAD_MIMES.includes(file.type)) {
    throw new Error(
      `Format file "${file.name}" tidak didukung. Gunakan JPG, PNG, WebP, atau PDF.`,
    );
  }

  if (file.type === 'application/pdf') {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(`Ukuran PDF "${file.name}" melebihi batas maksimal 2 MB.`);
    }
    const dataUrl = await readAsDataUrl(file);
    return {
      fileName: file.name,
      mimeType: 'application/pdf',
      fileSize: file.size,
      dataBase64: dataUrl,
      caption: '',
    };
  }

  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    throw new Error(`Ukuran gambar "${file.name}" terlalu besar (maksimal 10 MB).`);
  }

  const { dataUrl, byteSize } = await compressImage(file);
  const safeName = file.name.replace(/\.[^/.]+$/, '') + '.jpg';
  return {
    fileName: safeName,
    mimeType: 'image/jpeg',
    fileSize: byteSize,
    dataBase64: dataUrl,
    caption: '',
  };
}
