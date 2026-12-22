const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB (สำหรับโหมด Google Drive โดยตรง)

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
const HEIC_EXTENSIONS = /\.(heic|heif)$/i;
const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

const BANGKOK_TIMEZONE = 'Asia/Bangkok';

export function formatThaiDateTime(isoString?: string): string {
  if (!isoString) return 'ไม่ระบุวันที่';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return 'ไม่ระบุวันที่';
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: BANGKOK_TIMEZONE,
  }).format(date);
}

export function formatBangkokLogTimestamp(isoString?: string): string {
  const date = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(date.getTime())) return isoString ?? '';

  const parts = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
    timeZone: BANGKOK_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const day = getPart('day');
  const month = getPart('month');
  const year = getPart('year');
  const rawHour = getPart('hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = getPart('minute');
  const second = getPart('second');

  return `${day}/${month}/${year} ${hour}:${minute}:${second}`;
}

export function formatDefaultAlbumName(userName: string): string {
  const now = new Date();
  const thaiStamp = new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: BANGKOK_TIMEZONE,
  }).format(now);
  return `${userName} ${thaiStamp}`;
}

export function formatFileSize(bytesInput?: number | string): string {
  const bytes =
    typeof bytesInput === 'string' ? Number(bytesInput) : bytesInput ?? 0;
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isHeicFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  return HEIC_MIME_TYPES.has(mime) || HEIC_EXTENSIONS.test(file.name);
}

export function resolveImageMimeType(file: File): string {
  if (file.type && ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return file.type.toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : file.type.toLowerCase();
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return 'application/octet-stream';
}

export interface ValidatedFilesResult {
  validFiles: File[];
  skippedCount: number;
  skippedReasons: string[];
}

export function validateSelectedFiles(
  files: FileList | File[],
  maxFileBytes = MAX_FILE_BYTES
): ValidatedFilesResult {
  const validFiles: File[] = [];
  const skippedReasons: string[] = [];
  let skippedCount = 0;

  for (const file of Array.from(files)) {
    const mime = file.type.toLowerCase();
    const isAllowedType =
      ALLOWED_MIME_TYPES.has(mime) || ALLOWED_EXTENSIONS.test(file.name);

    if (!isAllowedType) {
      skippedCount += 1;
      skippedReasons.push(`${file.name} (ไม่รองรับชนิดไฟล์นี้)`);
      continue;
    }

    if (file.size === 0) {
      skippedCount += 1;
      skippedReasons.push(`${file.name} (ไฟล์ว่างขนาด 0 ไบต์)`);
      continue;
    }

    if (file.size > maxFileBytes) {
      skippedCount += 1;
      skippedReasons.push(
        `${file.name} (ขนาด ${formatFileSize(file.size)} เกิน ${Math.round(
          maxFileBytes / (1024 * 1024)
        )} MB)`
      );
      continue;
    }

    validFiles.push(file);
  }

  return { validFiles, skippedCount, skippedReasons };
}
