import {
  ArrowLeft,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Images,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TokenProvider } from '../services/drive';
import type { AlbumItem, PhotoItem } from '../types/album';
import { formatThaiDateTime } from '../utils/format';
import { Photo } from './Photo';

interface AlbumViewProps {
  album: AlbumItem;
  parentFolderName?: string | null;
  subfolders: AlbumItem[];
  photos: PhotoItem[];
  isLoading: boolean;
  isBusy: boolean;
  getValidToken: TokenProvider;
  loadPhotoBlobUrl?: (
    photo: PhotoItem,
    preferFullResolution: boolean,
    signal?: AbortSignal
  ) => Promise<string>;
  onBack: () => void;
  onOpenSubfolder: (subfolder: AlbumItem) => void;
  onCreateSubfolder: () => void;
  onOpenPhoto: (photo: PhotoItem) => void;
  onRequestDeletePhoto: (photo: PhotoItem) => void;
  onRequestRenameAlbum: (album: AlbumItem) => void;
  onRequestDeleteAlbum: (album: AlbumItem) => void;
  onAddPhotosToAlbum: () => void;
  onTokenExpired?: () => void;
}

export function AlbumView({
  album,
  parentFolderName = null,
  subfolders,
  photos,
  isLoading,
  isBusy,
  getValidToken,
  loadPhotoBlobUrl,
  onBack,
  onOpenSubfolder,
  onCreateSubfolder,
  onOpenPhoto,
  onRequestDeletePhoto,
  onRequestRenameAlbum,
  onRequestDeleteAlbum,
  onAddPhotosToAlbum,
  onTokenExpired,
}: AlbumViewProps) {
  const backLabel = parentFolderName
    ? `กลับไปที่ ${parentFolderName}`
    : 'กลับหน้าโฟลเดอร์ทั้งหมด';

  return (
    <section aria-labelledby="album-heading" className="space-y-6">
      {/* ส่วนหัวของหน้าอัลบั้ม */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={onBack}
            className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{backLabel}</span>
          </button>

          <h1
            id="album-heading"
            className="mt-3 font-display break-words text-xl font-bold tracking-tight text-slate-900 sm:text-2xl"
          >
            {album.name}
          </h1>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
            <span>ผู้อัปโหลด: {album.uploaderName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {formatThaiDateTime(album.createdTime)}
            </span>
            {subfolders.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {subfolders.length} โฟลเดอร์ย่อย
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{photos.length} รูปภาพ</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto">
          <button
            type="button"
            disabled={isBusy}
            onClick={onAddPhotosToAlbum}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            เพิ่มภาพเข้าโฟลเดอร์นี้
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onCreateSubfolder}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#1E40AF]/40 hover:bg-blue-50/50 hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            สร้างโฟลเดอร์ย่อย
          </button>

          {album.isOwner && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRequestRenameAlbum(album)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 sm:text-sm"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                แก้ไขชื่อ
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRequestDeleteAlbum(album)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-600 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 sm:text-sm"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                ลบโฟลเดอร์นี้
              </button>
            </>
          )}
        </div>
      </div>

      {/* กรณีโหลดข้อมูลในโฟลเดอร์ */}
      {isLoading && photos.length === 0 && subfolders.length === 0 ? (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
          aria-label="กำลังโหลดเนื้อหาในโฟลเดอร์"
        >
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="animate-pulse overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <div className="aspect-4/3 w-full bg-slate-100" />
              <div className="space-y-1.5 p-3">
                <div className="h-3.5 w-3/4 rounded bg-slate-100" />
                <div className="h-3 w-1/2 rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : subfolders.length === 0 && photos.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
            <Images className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
            โฟลเดอร์นี้ยังว่างอยู่
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600">
            ยังไม่มีรูปภาพหรือโฟลเดอร์ย่อยภายในโฟลเดอร์นี้ คุณสามารถเพิ่มรูปภาพหรือสร้างโฟลเดอร์ย่อยเพื่อจัดหมวดหมู่ได้ทันที
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={onAddPhotosToAlbum}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              เพิ่มภาพเข้าโฟลเดอร์นี้
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onCreateSubfolder}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              สร้างโฟลเดอร์ย่อย
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* รายการโฟลเดอร์ย่อย */}
          {subfolders.length > 0 && (
            <div>
              <h2 className="mb-3 text-xs font-semibold text-slate-500">
                โฟลเดอร์ย่อย ({subfolders.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {subfolders.map((subfolder) => (
                  <div
                    key={subfolder.id}
                    className="group flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-[#1E40AF]/40 hover:bg-blue-50/30"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onOpenSubfolder(subfolder)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF] transition-colors group-hover:bg-[#1E40AF] group-hover:text-white">
                        <FolderOpen className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900 transition-colors group-hover:text-[#1E40AF]">
                          {subfolder.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
                          {subfolder.uploaderName} ·{' '}
                          {formatThaiDateTime(subfolder.createdTime)}
                        </p>
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {subfolder.isOwner && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onRequestRenameAlbum(subfolder)}
                            aria-label={`แก้ไขชื่อโฟลเดอร์ ${subfolder.name}`}
                            title="แก้ไขชื่อโฟลเดอร์"
                            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onRequestDeleteAlbum(subfolder)}
                            aria-label={`ย้ายโฟลเดอร์ ${subfolder.name} ไปถังขยะ`}
                            title="ย้ายโฟลเดอร์ไปถังขยะ"
                            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-40"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onOpenSubfolder(subfolder)}
                        aria-label={`เปิดโฟลเดอร์ ${subfolder.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-40"
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* รายการรูปภาพ */}
          {photos.length > 0 ? (
            <div>
              {subfolders.length > 0 && (
                <h2 className="mb-3 text-xs font-semibold text-slate-500">
                  รูปภาพ ({photos.length})
                </h2>
              )}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
                {photos.map((photo) => (
                  <Photo
                    key={photo.id}
                    photo={photo}
                    getValidToken={getValidToken}
                    loadPhotoBlobUrl={loadPhotoBlobUrl}
                    isBusy={isBusy}
                    onOpen={onOpenPhoto}
                    onRequestDelete={onRequestDeletePhoto}
                    onTokenExpired={onTokenExpired}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white/70 px-5 py-8 text-center text-sm text-slate-500">
              ยังไม่มีรูปภาพในระดับนี้ สามารถเปิดโฟลเดอร์ย่อยด้านบน หรือกดปุ่ม{' '}
              <button
                type="button"
                disabled={isBusy}
                onClick={onAddPhotosToAlbum}
                className="font-semibold text-[#1E40AF] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF]"
              >
                เพิ่มภาพเข้าโฟลเดอร์นี้
              </button>{' '}
              ได้ทันที
            </div>
          )}
        </>
      )}
    </section>
  );
}
