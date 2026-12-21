import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Images,
  LayoutGrid,
  Loader2,
  Pencil,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  fetchAlbumCoverBlobUrl,
  type TokenProvider,
} from '../services/drive';
import type {
  AlbumItem,
  DeepSearchResults,
  PhotoItem,
  SearchResultFolder,
  SearchResultPhoto,
} from '../types/album';
import { isTokenExpiredError } from '../utils/authError';
import { formatThaiDateTime } from '../utils/format';
import { Photo } from './Photo';

interface AlbumListProps {
  albums: AlbumItem[];
  isLoading: boolean;
  isBusy: boolean;
  getValidToken: TokenProvider;
  loadAlbumCoverBlobUrl?: (
    albumId: string,
    signal?: AbortSignal
  ) => Promise<string | null>;
  loadPhotoBlobUrl?: (
    photo: PhotoItem,
    preferFullResolution: boolean,
    signal?: AbortSignal
  ) => Promise<string>;
  onDeepSearch?: (
    query: string,
    signal?: AbortSignal
  ) => Promise<DeepSearchResults>;
  onSelectFolderPath?: (path: AlbumItem[]) => void;
  onOpenSearchedPhoto?: (
    photo: SearchResultPhoto,
    allMatchedPhotos: SearchResultPhoto[]
  ) => void;
  onRequestDeletePhoto?: (photo: SearchResultPhoto) => void;
  ownerFilter?: 'all' | 'mine';
  onOwnerFilterChange?: (filter: 'all' | 'mine') => void;
  onSelectAlbum: (album: AlbumItem) => void;
  onRequestRenameAlbum: (album: AlbumItem) => void;
  onRequestDeleteAlbum: (album: AlbumItem) => void;
  onOpenUpload: () => void;
  onTokenExpired?: () => void;
}

interface AlbumItemRenderProps {
  album: AlbumItem;
  pathLabel?: string;
  folderPath?: AlbumItem[];
  isBusy: boolean;
  getValidToken: TokenProvider;
  loadAlbumCoverBlobUrl?: (
    albumId: string,
    signal?: AbortSignal
  ) => Promise<string | null>;
  onSelectAlbum: (album: AlbumItem) => void;
  onSelectFolderPath?: (path: AlbumItem[]) => void;
  onRequestRenameAlbum: (album: AlbumItem) => void;
  onRequestDeleteAlbum: (album: AlbumItem) => void;
  onTokenExpired?: () => void;
}

function useLazyAlbumCover<T extends HTMLElement>(
  albumId: string,
  getValidToken: TokenProvider,
  loadAlbumCoverBlobUrl?: (
    albumId: string,
    signal?: AbortSignal
  ) => Promise<string | null>,
  onTokenExpired?: () => void
) {
  const containerRef = useRef<T | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [isLoadingCover, setIsLoadingCover] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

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
      { rootMargin: '250px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [albumId]);

  useEffect(() => {
    if (!shouldLoad) return;

    const controller = new AbortController();
    let createdUrl: string | null = null;

    setIsLoadingCover(true);
    const coverPromise = loadAlbumCoverBlobUrl
      ? loadAlbumCoverBlobUrl(albumId, controller.signal)
      : fetchAlbumCoverBlobUrl(getValidToken, albumId, controller.signal);

    coverPromise
      .then((url) => {
        if (controller.signal.aborted) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setCoverUrl(url);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (isTokenExpiredError(err)) {
          onTokenExpired?.();
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingCover(false);
        }
      });

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [shouldLoad, albumId, getValidToken, loadAlbumCoverBlobUrl, onTokenExpired]);

  return { containerRef, coverUrl, isLoadingCover };
}

function AlbumTableRow({
  album,
  pathLabel,
  folderPath,
  isBusy,
  getValidToken,
  loadAlbumCoverBlobUrl,
  onSelectAlbum,
  onSelectFolderPath,
  onRequestRenameAlbum,
  onRequestDeleteAlbum,
  onTokenExpired,
}: AlbumItemRenderProps) {
  const { containerRef, coverUrl, isLoadingCover } =
    useLazyAlbumCover<HTMLTableRowElement>(
      album.id,
      getValidToken,
      loadAlbumCoverBlobUrl,
      onTokenExpired
    );
  const handleOpen = () => {
    if (folderPath && folderPath.length > 0 && onSelectFolderPath) {
      onSelectFolderPath(folderPath);
    } else {
      onSelectAlbum(album);
    }
  };
  const isSubfolder = Boolean(folderPath && folderPath.length > 1);

  return (
    <tr
      ref={containerRef}
      className="group transition-colors hover:bg-slate-50/90"
    >
      <td className="py-3 pr-3 pl-4">
        <button
          type="button"
          disabled={isBusy}
          onClick={handleOpen}
          className="flex w-full min-w-0 items-center gap-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <div className="relative aspect-4/3 w-12 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={album.name}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div
                className={`flex h-full w-full items-center justify-center text-slate-400 ${
                  isLoadingCover ? 'animate-pulse' : ''
                }`}
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <span className="block truncate font-medium text-slate-900 transition-colors group-hover:text-[#1E40AF]">
              {album.name}
            </span>
            {isSubfolder && pathLabel && (
              <span className="block truncate text-[11px] text-slate-500">
                ใน: {pathLabel}
              </span>
            )}
          </div>
        </button>
      </td>

      <td className="hidden px-3 py-3 sm:table-cell">
        <p className="truncate text-sm text-slate-700 max-w-48">
          {album.uploaderName}
        </p>
        {album.uploaderEmail && (
          <p className="truncate text-xs text-slate-500 max-w-48">
            {album.uploaderEmail}
          </p>
        )}
      </td>

      <td className="hidden px-3 py-3 text-xs tabular-nums text-slate-600 md:table-cell whitespace-nowrap">
        {formatThaiDateTime(album.createdTime)}
      </td>

      <td className="py-3 pr-4 pl-3 text-right">
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleOpen}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
          >
            เปิดดู
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          </button>

          {album.isOwner && (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRequestRenameAlbum(album)}
                aria-label={`แก้ไขชื่อโฟลเดอร์ ${album.name}`}
                title="แก้ไขชื่อโฟลเดอร์"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRequestDeleteAlbum(album)}
                aria-label={`ย้ายโฟลเดอร์ ${album.name} ไปถังขยะ`}
                title="ย้ายโฟลเดอร์ไปถังขยะ"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

function AlbumGridCard({
  album,
  pathLabel,
  folderPath,
  isBusy,
  getValidToken,
  loadAlbumCoverBlobUrl,
  onSelectAlbum,
  onSelectFolderPath,
  onRequestRenameAlbum,
  onRequestDeleteAlbum,
  onTokenExpired,
}: AlbumItemRenderProps) {
  const { containerRef, coverUrl, isLoadingCover } =
    useLazyAlbumCover<HTMLElement>(
      album.id,
      getValidToken,
      loadAlbumCoverBlobUrl,
      onTokenExpired
    );
  const handleOpen = () => {
    if (folderPath && folderPath.length > 0 && onSelectFolderPath) {
      onSelectFolderPath(folderPath);
    } else {
      onSelectAlbum(album);
    }
  };
  const isSubfolder = Boolean(folderPath && folderPath.length > 1);

  return (
    <article
      ref={containerRef}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300"
    >
      <button
        type="button"
        disabled={isBusy}
        onClick={handleOpen}
        className="flex w-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <div className="relative aspect-4/3 w-full overflow-hidden border-b border-slate-100 bg-slate-100">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={album.name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div
              className={`flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-50 text-slate-400 ${
                isLoadingCover ? 'animate-pulse' : ''
              }`}
            >
              <Images className="h-7 w-7 stroke-[1.5]" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-500">
                {isLoadingCover ? 'กำลังโหลดภาพปก...' : 'ยังไม่มีภาพในโฟลเดอร์'}
              </span>
            </div>
          )}
        </div>

        <div className={album.isOwner ? 'px-4 py-3.5 pr-20' : 'px-4 py-3.5'}>
          <h2 className="font-display truncate text-sm font-semibold text-slate-900 transition-colors group-hover:text-[#1E40AF] sm:text-base">
            {album.name}
          </h2>
          {isSubfolder && pathLabel && (
            <p className="mt-0.5 truncate text-[11px] text-[#1E40AF]">
              ใน: {pathLabel}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="truncate max-w-40">{album.uploaderName}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {formatThaiDateTime(album.createdTime)}
            </span>
          </div>
        </div>
      </button>

      {album.isOwner && (
        <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRequestRenameAlbum(album)}
            aria-label={`แก้ไขชื่อโฟลเดอร์ ${album.name}`}
            title="แก้ไขชื่อโฟลเดอร์"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRequestDeleteAlbum(album)}
            aria-label={`ย้ายโฟลเดอร์ ${album.name} ไปถังขยะ`}
            title="ย้ายโฟลเดอร์ไปถังขยะ"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </article>
  );
}

export function AlbumList({
  albums,
  isLoading,
  isBusy,
  getValidToken,
  loadAlbumCoverBlobUrl,
  loadPhotoBlobUrl,
  onDeepSearch,
  onSelectFolderPath,
  onOpenSearchedPhoto,
  onRequestDeletePhoto,
  ownerFilter: controlledOwnerFilter,
  onOwnerFilterChange,
  onSelectAlbum,
  onRequestRenameAlbum,
  onRequestDeleteAlbum,
  onOpenUpload,
  onTokenExpired,
}: AlbumListProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [internalOwnerFilter, setInternalOwnerFilter] = useState<'all' | 'mine'>(
    'all'
  );
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [deepResults, setDeepResults] = useState<DeepSearchResults | null>(null);
  const [isSearchingDeep, setIsSearchingDeep] = useState(false);
  const [deepSearchError, setDeepSearchError] = useState<string | null>(null);

  const ownerFilter = controlledOwnerFilter ?? internalOwnerFilter;
  const setOwnerFilter = (next: 'all' | 'mine') => {
    setInternalOwnerFilter(next);
    onOwnerFilterChange?.(next);
  };

  const trimmedQuery = searchQuery.trim();
  const isDeepSearchActive = Boolean(trimmedQuery && onDeepSearch);

  useEffect(() => {
    if (!trimmedQuery || !onDeepSearch) {
      setDeepResults(null);
      setIsSearchingDeep(false);
      setDeepSearchError(null);
      return;
    }

    const controller = new AbortController();
    setIsSearchingDeep(true);
    setDeepSearchError(null);

    const timer = window.setTimeout(() => {
      onDeepSearch(trimmedQuery, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setDeepResults(res);
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (isTokenExpiredError(err)) {
            onTokenExpired?.();
          }
          if (!controller.signal.aborted) {
            setDeepSearchError(
              err instanceof Error
                ? err.message
                : 'ไม่สามารถค้นหาในโฟลเดอร์ย่อยได้'
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearchingDeep(false);
          }
        });
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, onDeepSearch, onTokenExpired]);

  const myAlbumsCount = useMemo(
    () => albums.filter((album) => album.isOwner).length,
    [albums]
  );

  const displayedFolders = useMemo<
    Array<AlbumItem & { folderPath?: AlbumItem[]; pathLabel?: string }>
  >(() => {
    const q = trimmedQuery.toLowerCase();
    const topMatches: Array<
      AlbumItem & { folderPath?: AlbumItem[]; pathLabel?: string }
    > = albums
      .filter((album) => {
        if (ownerFilter === 'mine' && !album.isOwner) return false;
        if (!q) return true;
        return (
          album.name.toLowerCase().includes(q) ||
          album.uploaderName.toLowerCase().includes(q) ||
          album.uploaderEmail.toLowerCase().includes(q)
        );
      })
      .map((album) => ({ ...album, folderPath: [album], pathLabel: album.name }));

    if (!isDeepSearchActive || !deepResults?.folders.length) {
      return topMatches;
    }

    const seenIds = new Set(topMatches.map((a) => a.id));
    const merged = [...topMatches];
    for (const folder of deepResults.folders as SearchResultFolder[]) {
      if (seenIds.has(folder.id)) continue;
      if (ownerFilter === 'mine' && !folder.isOwner) continue;
      seenIds.add(folder.id);
      merged.push(folder);
    }
    return merged;
  }, [albums, ownerFilter, trimmedQuery, isDeepSearchActive, deepResults]);

  const displayedPhotos = useMemo<SearchResultPhoto[]>(() => {
    if (!isDeepSearchActive || !deepResults?.photos.length) return [];
    if (ownerFilter === 'mine') {
      return deepResults.photos.filter((photo) => photo.isOwner);
    }
    return deepResults.photos;
  }, [isDeepSearchActive, deepResults, ownerFilter]);

  const totalDisplayedCount = displayedFolders.length + displayedPhotos.length;

  if (isLoading && albums.length === 0) {
    return (
      <div
        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
        aria-label="กำลังโหลดรายการโฟลเดอร์"
      >
        <div className="divide-y divide-slate-200">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="flex animate-pulse items-center justify-between gap-4 px-4 py-3.5"
            >
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-12 rounded-md bg-slate-100" />
                <div className="space-y-1.5">
                  <div className="h-4 w-44 rounded bg-slate-100" />
                  <div className="h-3 w-28 rounded bg-slate-100 sm:hidden" />
                </div>
              </div>
              <div className="hidden h-4 w-32 rounded bg-slate-100 sm:block" />
              <div className="hidden h-4 w-28 rounded bg-slate-100 md:block" />
              <div className="h-8 w-16 rounded-md bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (albums.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
          <FolderOpen className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
          ยังไม่มีโฟลเดอร์บันทึกภาพในคลังกลาง
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-600">
          โฟลเดอร์หลักของบริษัทยังว่างอยู่ คุณสามารถเริ่มต้นสร้างโฟลเดอร์แรกและบันทึกภาพกิจกรรมได้ทันที
        </p>
        <div className="mt-6">
          <button
            type="button"
            disabled={isBusy}
            onClick={onOpenUpload}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            สร้างโฟลเดอร์และบันทึกภาพ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* แถบสรุปข้อมูลแบบองค์กร */}
      <dl className="grid grid-cols-1 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3.5">
          <dt className="text-xs font-medium text-slate-500">โฟลเดอร์ทั้งหมด</dt>
          <dd className="mt-1 font-display text-xl font-bold tabular-nums text-slate-900">
            {albums.length}{' '}
            <span className="text-xs font-normal text-slate-500">โฟลเดอร์</span>
          </dd>
        </div>
        <div className="px-5 py-3.5">
          <dt className="text-xs font-medium text-slate-500">
            โฟลเดอร์ที่คุณสร้าง
          </dt>
          <dd className="mt-1 font-display text-xl font-bold tabular-nums text-slate-900">
            {myAlbumsCount}{' '}
            <span className="text-xs font-normal text-slate-500">โฟลเดอร์</span>
          </dd>
        </div>
        <div className="px-5 py-3.5">
          <dt className="text-xs font-medium text-slate-500">กำลังแสดงผล</dt>
          <dd className="mt-1 font-display text-xl font-bold tabular-nums text-[#1E40AF]">
            {totalDisplayedCount}{' '}
            <span className="text-xs font-normal text-slate-500">รายการ</span>
          </dd>
        </div>
      </dl>

      {/* แถบค้นหา ตัวกรอง และตัวสลับตาราง/การ์ด */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-md">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหาชื่อโฟลเดอร์ ชื่อรูปภาพ (รวมโฟลเดอร์ย่อย) หรือผู้อัปโหลด..."
            aria-label="ค้นหาโฟลเดอร์และรูปภาพ"
            className="min-h-10 w-full rounded-lg border border-slate-200 bg-white py-2 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1E40AF]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="ล้างคำค้นหา"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
          <div
            role="group"
            aria-label="กรองรายการโฟลเดอร์"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              onClick={() => setOwnerFilter('all')}
              className={`min-h-8 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                ownerFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทั้งหมด ({albums.length})
            </button>
            <button
              type="button"
              onClick={() => setOwnerFilter('mine')}
              className={`min-h-8 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                ownerFilter === 'mine'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              โฟลเดอร์ของฉัน ({myAlbumsCount})
            </button>
          </div>

          <div
            role="group"
            aria-label="สลับมุมมองโฟลเดอร์"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="มุมมองตาราง"
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-white text-[#1E40AF] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              ตาราง
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="มุมมองการ์ด"
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'grid'
                  ? 'bg-white text-[#1E40AF] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              การ์ด
            </button>
          </div>
        </div>
      </div>

      {isDeepSearchActive && (isSearchingDeep || deepSearchError || deepResults?.truncated) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {isSearchingDeep && (
            <span className="inline-flex items-center gap-1.5 text-[#1E40AF]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              กำลังค้นหาในโฟลเดอร์ย่อยและรูปภาพ...
            </span>
          )}
          {deepSearchError && (
            <span className="text-red-600">{deepSearchError}</span>
          )}
          {!isSearchingDeep && deepResults?.truncated && (
            <span className="text-amber-700">
              แสดงผลลัพธ์สูงสุดตามขอบเขตการค้นหา ลองพิมพ์คำที่เจาะจงขึ้น
            </span>
          )}
        </div>
      )}

      {!isSearchingDeep && displayedFolders.length === 0 && displayedPhotos.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">
            ไม่พบโฟลเดอร์หรือรูปภาพที่ตรงกับเงื่อนไข
          </p>
          <p className="mt-1 text-xs text-slate-500">
            ลองเปลี่ยนคำค้นหาหรือสลับกลับมาแสดงรายการทั้งหมด
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setOwnerFilter('all');
            }}
            className="mt-4 inline-flex min-h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            แสดงโฟลเดอร์ทั้งหมด
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {displayedFolders.length > 0 && (
            viewMode === 'table' ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                      <th scope="col" className="py-3 pr-3 pl-4">
                        ชื่อโฟลเดอร์
                      </th>
                      <th scope="col" className="hidden px-3 py-3 sm:table-cell">
                        ผู้อัปโหลด
                      </th>
                      <th scope="col" className="hidden px-3 py-3 md:table-cell">
                        วันที่สร้าง
                      </th>
                      <th scope="col" className="py-3 pr-4 pl-3 text-right">
                        จัดการ
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {displayedFolders.map((album) => (
                      <AlbumTableRow
                        key={album.id}
                        album={album}
                        pathLabel={album.pathLabel}
                        folderPath={album.folderPath}
                        isBusy={isBusy}
                        getValidToken={getValidToken}
                        loadAlbumCoverBlobUrl={loadAlbumCoverBlobUrl}
                        onSelectAlbum={onSelectAlbum}
                        onSelectFolderPath={onSelectFolderPath}
                        onRequestRenameAlbum={onRequestRenameAlbum}
                        onRequestDeleteAlbum={onRequestDeleteAlbum}
                        onTokenExpired={onTokenExpired}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {displayedFolders.map((album) => (
                  <AlbumGridCard
                    key={album.id}
                    album={album}
                    pathLabel={album.pathLabel}
                    folderPath={album.folderPath}
                    isBusy={isBusy}
                    getValidToken={getValidToken}
                    loadAlbumCoverBlobUrl={loadAlbumCoverBlobUrl}
                    onSelectAlbum={onSelectAlbum}
                    onSelectFolderPath={onSelectFolderPath}
                    onRequestRenameAlbum={onRequestRenameAlbum}
                    onRequestDeleteAlbum={onRequestDeleteAlbum}
                    onTokenExpired={onTokenExpired}
                  />
                ))}
              </div>
            )
          )}

          {displayedPhotos.length > 0 && (
            <section aria-labelledby="deep-search-photos-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="deep-search-photos-heading"
                  className="font-display text-sm font-semibold text-slate-900"
                >
                  รูปภาพที่พบในโฟลเดอร์และโฟลเดอร์ย่อย ({displayedPhotos.length} รูป)
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {displayedPhotos.map((photo) => (
                  <div key={photo.id} className="space-y-1.5">
                    <Photo
                      photo={photo}
                      getValidToken={getValidToken}
                      loadPhotoBlobUrl={loadPhotoBlobUrl}
                      isBusy={isBusy}
                      onOpen={() => onOpenSearchedPhoto?.(photo, displayedPhotos)}
                      onRequestDelete={() => onRequestDeletePhoto?.(photo)}
                      onTokenExpired={onTokenExpired}
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        photo.folderPath.length > 0 &&
                        onSelectFolderPath?.(photo.folderPath)
                      }
                      className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] font-medium text-[#1E40AF] hover:bg-blue-50 disabled:opacity-50"
                      title={`เปิดโฟลเดอร์ ${photo.pathLabel}`}
                    >
                      <FolderOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{photo.pathLabel}</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
