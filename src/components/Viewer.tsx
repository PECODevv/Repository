import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Trash2, X } from 'lucide-react';
import { fetchPhotoBlobUrl, type TokenProvider } from '../services/drive';
import type { PhotoItem } from '../types/album';
import { isTokenExpiredError } from '../utils/authError';
import { formatFileSize, formatThaiDateTime } from '../utils/format';

interface ViewerProps {
  photos: PhotoItem[];
  activePhoto: PhotoItem | null;
  getValidToken: TokenProvider;
  loadPhotoBlobUrl?: (
    photo: PhotoItem,
    preferFullResolution: boolean,
    signal?: AbortSignal
  ) => Promise<string>;
  isBusy: boolean;
  onClose: () => void;
  onChangePhoto: (photo: PhotoItem) => void;
  onRequestDelete: (photo: PhotoItem) => void;
  onTokenExpired?: () => void;
}

export function Viewer({
  photos,
  activePhoto,
  getValidToken,
  loadPhotoBlobUrl,
  isBusy,
  onClose,
  onChangePhoto,
  onRequestDelete,
  onTokenExpired,
}: ViewerProps) {
  const [fullBlobUrl, setFullBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const currentIndex = activePhoto
    ? photos.findIndex((p) => p.id === activePhoto.id)
    : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < photos.length - 1;

  // ปิดด้วยปุ่ม Esc และเลื่อนดูรูปก่อนหน้า/ถัดไปด้วยปุ่มลูกศร
  useEffect(() => {
    if (!activePhoto) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowLeft' && hasPrev && !isBusy) {
        onChangePhoto(photos[currentIndex - 1]);
      } else if (event.key === 'ArrowRight' && hasNext && !isBusy) {
        onChangePhoto(photos[currentIndex + 1]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePhoto,
    currentIndex,
    hasNext,
    hasPrev,
    isBusy,
    onChangePhoto,
    onClose,
    photos,
  ]);

  // โหลดไฟล์ภาพขนาดเต็ม (alt=media) เฉพาะตอนเปิดดูเต็มจอเท่านั้น
  useEffect(() => {
    if (!activePhoto) {
      setFullBlobUrl(null);
      return;
    }

    const abortController = new AbortController();
    let createdObjectUrl: string | null = null;

    setIsLoading(true);
    setErrorMessage(null);
    setFullBlobUrl(null);

    const loaderPromise = loadPhotoBlobUrl
      ? loadPhotoBlobUrl(activePhoto, true, abortController.signal)
      : fetchPhotoBlobUrl(
          getValidToken,
          activePhoto,
          true,
          abortController.signal
        );

    loaderPromise
      .then((objectUrl) => {
        if (abortController.signal.aborted) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        createdObjectUrl = objectUrl;
        setFullBlobUrl(objectUrl);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (isTokenExpiredError(err)) {
          onTokenExpired?.();
        }
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'ไม่สามารถโหลดภาพขนาดเต็มได้ กรุณาลองใหม่อีกครั้ง'
        );
      })
      .finally(() => {
        if (!abortController.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      abortController.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [activePhoto, getValidToken, loadPhotoBlobUrl, onTokenExpired]);

  if (!activePhoto) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-[#050505]/95 text-zinc-100"
      role="dialog"
      aria-modal="true"
      aria-label={`ดูภาพขนาดเต็ม ${activePhoto.name}`}
      onClick={onClose}
    >
      {/* แถบด้านบน */}
      <div
        className="flex items-center justify-between gap-4 border-b border-zinc-800 px-4 py-3 sm:px-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-zinc-100">
            {activePhoto.name}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-400">
            <span>{activePhoto.uploaderName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {formatThaiDateTime(activePhoto.createdTime)}
            </span>
            {activePhoto.size && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {formatFileSize(activePhoto.size)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {fullBlobUrl && (
            <a
              href={fullBlobUrl}
              download={activePhoto.name}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              บันทึกภาพ
            </a>
          )}
          {activePhoto.isOwner && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRequestDelete(activePhoto)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-red-400 transition-colors hover:bg-red-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              ลบรูปนี้
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างดูภาพ"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            ปิด (Esc)
          </button>
        </div>
      </div>

      {/* พื้นที่แสดงภาพขนาดเต็ม */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-8">
        {hasPrev && (
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onChangePhoto(photos[currentIndex - 1]);
            }}
            aria-label="รูปก่อนหน้า"
            className="absolute left-3 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900/90 text-zinc-100 transition-colors hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:opacity-40 sm:left-5"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        <div
          className="flex max-h-full max-w-full items-center justify-center"
          onClick={onClose}
        >
          {isLoading ? (
            <div
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-6 py-4 text-sm text-zinc-200"
              onClick={(e) => e.stopPropagation()}
            >
              กำลังดาวน์โหลดภาพความละเอียดเต็ม...
            </div>
          ) : errorMessage ? (
            <div
              className="max-w-md rounded-xl border border-red-800/60 bg-red-950/80 px-5 py-4 text-center text-sm text-red-100"
              onClick={(e) => e.stopPropagation()}
            >
              {errorMessage}
            </div>
          ) : fullBlobUrl ? (
            <img
              src={fullBlobUrl}
              alt={activePhoto.name}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82vh] max-w-full rounded-lg object-contain shadow-2xl"
            />
          ) : null}
        </div>

        {hasNext && (
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onChangePhoto(photos[currentIndex + 1]);
            }}
            aria-label="รูปถัดไป"
            className="absolute right-3 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900/90 text-zinc-100 transition-colors hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 disabled:opacity-40 sm:right-5"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* ตัวนับลำดับภาพ */}
      {photos.length > 1 && currentIndex >= 0 && (
        <div
          className="pb-4 text-center text-xs tabular-nums text-zinc-400"
          onClick={(e) => e.stopPropagation()}
        >
          ภาพที่ {currentIndex + 1} จาก {photos.length} (คลิกที่พื้นหลังหรือกด Esc เพื่อปิด)
        </div>
      )}
    </div>
  );
}
