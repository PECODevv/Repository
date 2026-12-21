import { useEffect, useRef, useState } from 'react';
import { ImageOff, Trash2 } from 'lucide-react';
import { fetchPhotoBlobUrl, type TokenProvider } from '../services/drive';
import type { PhotoItem } from '../types/album';
import { isTokenExpiredError } from '../utils/authError';
import { formatFileSize } from '../utils/format';

interface PhotoProps {
  photo: PhotoItem;
  getValidToken: TokenProvider;
  loadPhotoBlobUrl?: (
    photo: PhotoItem,
    preferFullResolution: boolean,
    signal?: AbortSignal
  ) => Promise<string>;
  isBusy: boolean;
  onOpen: (photo: PhotoItem) => void;
  onRequestDelete: (photo: PhotoItem) => void;
  onTokenExpired?: () => void;
}

export function Photo({
  photo,
  getValidToken,
  loadPhotoBlobUrl,
  isBusy,
  onOpen,
  onRequestDelete,
  onTokenExpired,
}: PhotoProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // ใช้ IntersectionObserver เพื่อโหลดภาพย่อเฉพาะเมื่อรูปเข้าใกล้หน้าจอ
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldLoad(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [photo.id]);

  // ดึงภาพส่วนตัวผ่าน Authorization: Bearer แล้วสร้าง Blob URL พร้อมคืนหน่วยความจำเมื่อเลิกใช้
  useEffect(() => {
    if (!shouldLoad) return;

    const abortController = new AbortController();
    let createdObjectUrl: string | null = null;

    setIsLoading(true);
    setLoadError(null);

    const loaderPromise = loadPhotoBlobUrl
      ? loadPhotoBlobUrl(photo, false, abortController.signal)
      : fetchPhotoBlobUrl(getValidToken, photo, false, abortController.signal);

    loaderPromise
      .then((objectUrl) => {
        if (abortController.signal.aborted) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        createdObjectUrl = objectUrl;
        setBlobUrl(objectUrl);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (isTokenExpiredError(err)) {
          onTokenExpired?.();
        }
        setLoadError(
          err instanceof Error
            ? err.message
            : 'ไม่สามารถโหลดภาพย่อได้ กรุณาลองรีเฟรชหน้าเว็บ'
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
  }, [shouldLoad, photo, getValidToken, loadPhotoBlobUrl, onTokenExpired]);

  return (
    <figure
      ref={containerRef}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300"
    >
      <button
        type="button"
        disabled={isBusy}
        onClick={() => onOpen(photo)}
        aria-label={`เปิดดูภาพเต็มจอ ${photo.name}`}
        className="relative aspect-4/3 w-full overflow-hidden border-b border-slate-100 bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed"
      >
        {blobUrl ? (
          <img
            src={blobUrl}
            alt={photo.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : loadError ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-center text-slate-500">
            <ImageOff className="h-6 w-6" aria-hidden="true" />
            <span className="text-xs leading-snug">โหลดภาพย่อไม่สำเร็จ</span>
          </div>
        ) : (
          <div
            className={`flex h-full w-full items-center justify-center bg-slate-50 text-xs text-slate-400 ${
              isLoading ? 'animate-pulse' : ''
            }`}
          >
            {isLoading ? 'กำลังโหลดภาพ...' : 'เตรียมโหลดภาพ'}
          </div>
        )}
      </button>

      <figcaption className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-xs font-semibold text-slate-900"
            title={photo.name}
          >
            {photo.name}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-500">
            <span className="truncate">{photo.uploaderName}</span>
            {photo.size && (
              <>
                <span aria-hidden="true">·</span>
                <span className="shrink-0 tabular-nums">
                  {formatFileSize(photo.size)}
                </span>
              </>
            )}
          </p>
        </div>

        {photo.isOwner && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRequestDelete(photo)}
            aria-label={`ย้ายรูปภาพ ${photo.name} ไปถังขยะ`}
            title="ย้ายรูปไปถังขยะ"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </figcaption>
    </figure>
  );
}
