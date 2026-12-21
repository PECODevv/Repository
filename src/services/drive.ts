import type {
  AlbumItem,
  DeepSearchResults,
  DriveUserMeta,
  PhotoItem,
  SearchResultFolder,
  SearchResultPhoto,
} from '../types/album';
import { TokenExpiredError } from '../utils/authError';

export type TokenProvider = () => Promise<string>;

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
// แบ่งส่งทีละ 8 MB (8,388,608 ไบต์ ซึ่งหารด้วย 256 KiB ลงตัวตามข้อกำหนด Google Drive)
const RESUMABLE_CHUNK_SIZE = 8 * 1024 * 1024;
const MAX_CHUNK_RETRIES = 3;

interface RawDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime?: string;
  thumbnailLink?: string;
  owners?: DriveUserMeta[];
  lastModifyingUser?: DriveUserMeta;
}

function resolveUploader(file: RawDriveFile): { name: string; email: string } {
  const owner = file.owners?.[0];
  const modifier = file.lastModifyingUser;
  const email = owner?.emailAddress || modifier?.emailAddress || '';
  const name =
    owner?.displayName ||
    modifier?.displayName ||
    email ||
    'ไม่ระบุผู้อัปโหลด';
  return { name, email };
}

function resolveIsOwner(file: RawDriveFile, currentUserEmail: string): boolean {
  const normalized = currentUserEmail.trim().toLowerCase();
  if (file.owners && file.owners.length > 0) {
    return file.owners.some(
      (owner) =>
        Boolean(owner.me) ||
        (owner.emailAddress?.trim().toLowerCase() ?? '') === normalized
    );
  }
  // ใน Shared Drive ไฟล์อาจไม่มี owners แต่จะระบุตัวตนผู้สร้าง/แก้ไขใน lastModifyingUser
  if (file.lastModifyingUser) {
    return (
      Boolean(file.lastModifyingUser.me) ||
      (file.lastModifyingUser.emailAddress?.trim().toLowerCase() ?? '') ===
        normalized
    );
  }
  return false;
}

async function throwDriveError(
  response: Response,
  contextLabel: string
): Promise<never> {
  if (response.status === 401) {
    throw new TokenExpiredError(
      `ไม่สามารถ${contextLabel}ได้ เนื่องจากสิทธิ์การเชื่อมต่อ Google Drive หมดอายุ กรุณากดปุ่ม "ต่ออายุสิทธิ์ Google Drive" ด้านบน`
    );
  }

  let apiMessage = '';
  try {
    const json = (await response.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    };
    apiMessage = json.error?.message || '';
  } catch {
    // ตอบกลับไม่ใช่ JSON
  }

  if (response.status === 403) {
    throw new Error(
      `ไม่มีสิทธิ์${contextLabel} (${apiMessage || 'Forbidden'}) กรุณาตรวจสอบว่าบัญชีของคุณมีสิทธิ์เข้าถึงและแก้ไขโฟลเดอร์ Google Drive นี้`
    );
  }
  if (response.status === 404) {
    throw new Error(
      `ไม่พบโฟลเดอร์หรือไฟล์ที่ต้องการขณะ${contextLabel} กรุณาตรวจสอบการตั้งค่าโฟลเดอร์กลาง หรือตรวจสอบว่าไฟล์ยังไม่ถูกลบ`
    );
  }
  if (response.status === 429) {
    throw new Error(
      `มีการเรียกใช้งาน Google Drive ถี่เกินกำหนดขณะ${contextLabel} กรุณารอสักครู่แล้วลองใหม่อีกครั้ง`
    );
  }
  throw new Error(
    `ไม่สามารถ${contextLabel}ได้ (รหัส ${response.status}${apiMessage ? `: ${apiMessage}` : ''}) กรุณาลองใหม่อีกครั้ง`
  );
}

export async function listAlbums(
  getToken: TokenProvider,
  rootFolderId: string,
  currentUserEmail: string,
  signal?: AbortSignal
): Promise<AlbumItem[]> {
  const albums: AlbumItem[] = [];
  let pageToken: string | undefined;

  do {
    const token = await getToken();
    const escapedRoot = rootFolderId.replace(/'/g, "\\'");
    const q = `'${escapedRoot}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const params = new URLSearchParams({
      q,
      orderBy: 'createdTime desc',
      pageSize: '100',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      fields:
        'nextPageToken,files(id,name,mimeType,createdTime,owners(displayName,emailAddress,me),lastModifyingUser(displayName,emailAddress,me))',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    let response: Response;
    try {
      response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new Error(
        'ไม่สามารถเชื่อมต่อ Google Drive เพื่อดึงรายการอัลบั้มได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
      );
    }

    if (!response.ok) {
      await throwDriveError(response, 'ดึงรายการอัลบั้ม');
    }

    const data = (await response.json()) as {
      nextPageToken?: string;
      files?: RawDriveFile[];
    };

    for (const file of data.files ?? []) {
      const uploader = resolveUploader(file);
      albums.push({
        id: file.id,
        name: file.name,
        createdTime: file.createdTime ?? '',
        uploaderName: uploader.name,
        uploaderEmail: uploader.email,
        isOwner: resolveIsOwner(file, currentUserEmail),
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  return albums;
}

export async function listPhotos(
  getToken: TokenProvider,
  albumId: string,
  currentUserEmail: string,
  signal?: AbortSignal
): Promise<PhotoItem[]> {
  const photos: PhotoItem[] = [];
  let pageToken: string | undefined;

  do {
    const token = await getToken();
    const escapedAlbum = albumId.replace(/'/g, "\\'");
    const q = `'${escapedAlbum}' in parents and mimeType contains 'image/' and trashed = false`;
    const params = new URLSearchParams({
      q,
      orderBy: 'createdTime desc',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      fields:
        'nextPageToken,files(id,name,mimeType,size,createdTime,thumbnailLink,owners(displayName,emailAddress,me),lastModifyingUser(displayName,emailAddress,me))',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    let response: Response;
    try {
      response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new Error(
        'ไม่สามารถเชื่อมต่อ Google Drive เพื่อดึงรูปภาพในอัลบั้มได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
      );
    }

    if (!response.ok) {
      await throwDriveError(response, 'ดึงรูปภาพในอัลบั้ม');
    }

    const data = (await response.json()) as {
      nextPageToken?: string;
      files?: RawDriveFile[];
    };

    for (const file of data.files ?? []) {
      const uploader = resolveUploader(file);
      photos.push({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
        createdTime: file.createdTime ?? '',
        thumbnailLink: file.thumbnailLink,
        uploaderName: uploader.name,
        uploaderEmail: uploader.email,
        isOwner: resolveIsOwner(file, currentUserEmail),
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  return photos;
}

export async function searchDeepDrive(
  getToken: TokenProvider,
  rootFolderId: string,
  currentUserEmail: string,
  rawQuery: string,
  signal?: AbortSignal
): Promise<DeepSearchResults> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { folders: [], photos: [], truncated: false };
  }

  const MAX_FOLDERS = 120;
  const MAX_PHOTOS = 100;
  const BATCH_SIZE = 12;
  const qLower = trimmed.toLowerCase();
  const escapedQuery = trimmed.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const folderMetaById = new Map<string, AlbumItem>();
  const pathById = new Map<string, AlbumItem[]>();
  const visited = new Set<string>([rootFolderId]);
  pathById.set(rootFolderId, []);

  let frontier: string[] = [rootFolderId];
  const allFolderIds: string[] = [rootFolderId];
  let truncated = false;

  while (frontier.length > 0 && allFolderIds.length < MAX_FOLDERS) {
    const nextFrontier: string[] = [];
    for (let b = 0; b < frontier.length; b += BATCH_SIZE) {
      if (allFolderIds.length >= MAX_FOLDERS) {
        truncated = true;
        break;
      }
      const batch = frontier.slice(b, b + BATCH_SIZE);
      const parentClause = batch
        .map((id) => `'${id.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents`)
        .join(' or ');
      const q = `(${parentClause}) and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

      let pageToken: string | undefined;
      do {
        const token = await getToken();
        const params = new URLSearchParams({
          q,
          orderBy: 'createdTime desc',
          pageSize: '100',
          supportsAllDrives: 'true',
          includeItemsFromAllDrives: 'true',
          fields:
            'nextPageToken,files(id,name,parents,createdTime,owners(displayName,emailAddress,me),lastModifyingUser(displayName,emailAddress,me))',
        });
        if (pageToken) params.set('pageToken', pageToken);

        const response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        });
        if (!response.ok) {
          await throwDriveError(response, 'ค้นหาโฟลเดอร์ย่อย');
        }
        const data = (await response.json()) as {
          nextPageToken?: string;
          files?: Array<RawDriveFile & { parents?: string[] }>;
        };

        for (const file of data.files ?? []) {
          if (visited.has(file.id)) continue;
          if (allFolderIds.length >= MAX_FOLDERS) {
            truncated = true;
            break;
          }
          visited.add(file.id);

          const parentId =
            file.parents?.find((pid) => pathById.has(pid)) ??
            (batch.length === 1 ? batch[0] : rootFolderId);
          const uploader = resolveUploader(file);
          const albumItem: AlbumItem = {
            id: file.id,
            name: file.name,
            createdTime: file.createdTime ?? '',
            uploaderName: uploader.name,
            uploaderEmail: uploader.email,
            isOwner: resolveIsOwner(file, currentUserEmail),
          };
          const fullPath = [...(pathById.get(parentId) ?? []), albumItem];
          pathById.set(file.id, fullPath);
          folderMetaById.set(file.id, albumItem);
          allFolderIds.push(file.id);
          nextFrontier.push(file.id);
        }

        pageToken = data.nextPageToken;
      } while (pageToken && allFolderIds.length < MAX_FOLDERS);
    }
    frontier = nextFrontier;
  }

  const folders: SearchResultFolder[] = [];
  for (let i = 1; i < allFolderIds.length; i++) {
    const fid = allFolderIds[i];
    const item = folderMetaById.get(fid);
    if (!item) continue;
    const folderPath = pathById.get(fid) ?? [item];
    const pathLabel = folderPath.map((p) => p.name).join(' / ');
    if (
      item.name.toLowerCase().includes(qLower) ||
      pathLabel.toLowerCase().includes(qLower) ||
      item.uploaderName.toLowerCase().includes(qLower) ||
      item.uploaderEmail.toLowerCase().includes(qLower)
    ) {
      folders.push({ ...item, folderPath, pathLabel });
    }
  }

  const photos: SearchResultPhoto[] = [];
  const seenPhotoIds = new Set<string>();
  for (let b = 0; b < allFolderIds.length && photos.length < MAX_PHOTOS; b += BATCH_SIZE) {
    const batch = allFolderIds.slice(b, b + BATCH_SIZE);
    const parentClause = batch
      .map((id) => `'${id.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents`)
      .join(' or ');
    const q = `(${parentClause}) and mimeType contains 'image/' and name contains '${escapedQuery}' and trashed = false`;

    let pageToken: string | undefined;
    do {
      const token = await getToken();
      const params = new URLSearchParams({
        q,
        orderBy: 'createdTime desc',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
        fields:
          'nextPageToken,files(id,name,parents,mimeType,size,createdTime,thumbnailLink,owners(displayName,emailAddress,me),lastModifyingUser(displayName,emailAddress,me))',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (!response.ok) {
        await throwDriveError(response, 'ค้นหารูปภาพในโฟลเดอร์ย่อย');
      }
      const data = (await response.json()) as {
        nextPageToken?: string;
        files?: Array<RawDriveFile & { parents?: string[] }>;
      };

      for (const file of data.files ?? []) {
        if (seenPhotoIds.has(file.id)) continue;
        if (photos.length >= MAX_PHOTOS) {
          truncated = true;
          break;
        }
        seenPhotoIds.add(file.id);

        const parentId =
          file.parents?.find((pid) => pathById.has(pid)) ?? rootFolderId;
        const folderPath = pathById.get(parentId) ?? [];
        const pathLabel =
          folderPath.length > 0
            ? folderPath.map((p) => p.name).join(' / ')
            : 'คลังบันทึกภาพ';
        const folderName =
          folderPath.length > 0
            ? folderPath[folderPath.length - 1].name
            : 'คลังบันทึกภาพ';
        const uploader = resolveUploader(file);

        photos.push({
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          size: file.size,
          createdTime: file.createdTime ?? '',
          thumbnailLink: file.thumbnailLink,
          uploaderName: uploader.name,
          uploaderEmail: uploader.email,
          isOwner: resolveIsOwner(file, currentUserEmail),
          folderId: parentId,
          folderName,
          folderPath,
          pathLabel,
        });
      }

      pageToken = data.nextPageToken;
    } while (pageToken && photos.length < MAX_PHOTOS);
  }

  return { folders, photos, truncated };
}

function buildSizedThumbnailUrl(thumbnailLink: string, size = 400): string {
  if (/=s\d+$/.test(thumbnailLink)) {
    return thumbnailLink.replace(/=s\d+$/, `=s${size}`);
  }
  if (/=[^/]+$/.test(thumbnailLink)) {
    return thumbnailLink.replace(/=[^/]+$/, `=s${size}`);
  }
  return `${thumbnailLink}=s${size}`;
}

export async function fetchPhotoBlobUrl(
  getToken: TokenProvider,
  photo: Pick<PhotoItem, 'id' | 'name' | 'thumbnailLink'>,
  preferFullResolution: boolean,
  signal?: AbortSignal,
  thumbSize = 400
): Promise<string> {
  const token = await getToken();

  if (!preferFullResolution && photo.thumbnailLink) {
    const thumbUrl = buildSizedThumbnailUrl(photo.thumbnailLink, thumbSize);
    try {
      const thumbRes = await fetch(thumbUrl, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (thumbRes.ok) {
        const blob = await thumbRes.blob();
        if (blob.size > 0) {
          return URL.createObjectURL(blob);
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      // หากโหลด thumbnail ไม่สำเร็จ ให้ตกกลับไปโหลดไฟล์เต็ม (alt=media) ด้านล่าง
    }
  }

  const mediaUrl = `${DRIVE_FILES_URL}/${encodeURIComponent(
    photo.id
  )}?alt=media&supportsAllDrives=true`;
  let mediaRes: Response;
  try {
    mediaRes = await fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(
      `ไม่สามารถดาวน์โหลดรูป "${photo.name}" ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต`
    );
  }

  if (!mediaRes.ok) {
    await throwDriveError(mediaRes, `โหลดรูปภาพ "${photo.name}"`);
  }

  const blob = await mediaRes.blob();
  return URL.createObjectURL(blob);
}

export async function fetchAlbumCoverBlobUrl(
  getToken: TokenProvider,
  albumId: string,
  signal?: AbortSignal
): Promise<string | null> {
  const token = await getToken();
  const escapedAlbum = albumId.replace(/'/g, "\\'");
  const q = `'${escapedAlbum}' in parents and mimeType contains 'image/' and trashed = false`;
  const params = new URLSearchParams({
    q,
    orderBy: 'createdTime desc',
    pageSize: '1',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    fields: 'files(id,name,thumbnailLink)',
  });

  const response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });

  if (!response.ok) {
    if (response.status === 401) {
      throw new TokenExpiredError();
    }
    return null;
  }

  const data = (await response.json()) as {
    files?: Array<{ id: string; name: string; thumbnailLink?: string }>;
  };
  const firstPhoto = data.files?.[0];
  if (!firstPhoto) {
    return null;
  }

  return fetchPhotoBlobUrl(getToken, firstPhoto, false, signal, 600);
}

export async function createAlbumFolder(
  getToken: TokenProvider,
  rootFolderId: string,
  albumName: string
): Promise<AlbumItem> {
  const token = await getToken();
  const params = new URLSearchParams({
    supportsAllDrives: 'true',
    fields:
      'id,name,createdTime,owners(displayName,emailAddress,me),lastModifyingUser(displayName,emailAddress,me)',
  });

  let response: Response;
  try {
    response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        name: albumName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [rootFolderId],
      }),
    });
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Drive เพื่อสร้างโฟลเดอร์อัลบั้มใหม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
    );
  }

  if (!response.ok) {
    await throwDriveError(response, 'สร้างโฟลเดอร์อัลบั้มใหม่');
  }

  const file = (await response.json()) as RawDriveFile;
  const uploader = resolveUploader(file);
  return {
    id: file.id,
    name: file.name,
    createdTime: file.createdTime ?? new Date().toISOString(),
    uploaderName: uploader.name,
    uploaderEmail: uploader.email,
    isOwner: true,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function resumableUploadFile(
  getToken: TokenProvider,
  albumId: string,
  blob: Blob,
  fileName: string,
  mimeType: string,
  onProgress: (percent: number) => void
): Promise<{ id: string; name: string }> {
  const token = await getToken();
  const initParams = new URLSearchParams({
    uploadType: 'resumable',
    supportsAllDrives: 'true',
    fields: 'id,name',
  });

  let initResponse: Response;
  try {
    initResponse = await fetch(`${DRIVE_UPLOAD_URL}?${initParams.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(blob.size),
      },
      body: JSON.stringify({
        name: fileName,
        parents: [albumId],
      }),
    });
  } catch {
    throw new Error(
      `ไม่สามารถเริ่มอัปโหลดไฟล์ "${fileName}" ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต`
    );
  }

  if (!initResponse.ok) {
    await throwDriveError(initResponse, `เริ่มอัปโหลดไฟล์ "${fileName}"`);
  }

  const sessionUri = initResponse.headers.get('Location');
  if (!sessionUri) {
    throw new Error(
      `Google Drive ไม่ได้ส่งลิงก์สำหรับอัปโหลดไฟล์ "${fileName}" กลับมา กรุณาลองอัปโหลดใหม่อีกครั้ง`
    );
  }

  const totalSize = blob.size;
  let start = 0;

  while (start < totalSize) {
    // ตรวจสอบโทเค็นก่อนส่งแต่ละช่วงเพื่อป้องกันเซสชันหมดอายุระหว่างอัปโหลดไฟล์ใหญ่
    await getToken();

    const end = Math.min(start + RESUMABLE_CHUNK_SIZE, totalSize);
    const chunk = blob.slice(start, end);
    const contentRange = `bytes ${start}-${end - 1}/${totalSize}`;

    let chunkResponse: Response | null = null;
    let lastErrorMessage = '';

    for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt++) {
      try {
        const res = await fetch(sessionUri, {
          method: 'PUT',
          headers: {
            'Content-Type': mimeType,
            'Content-Range': contentRange,
          },
          body: chunk,
        });

        // สถานะ 308 หมายถึง Drive ได้รับช่วงนี้เรียบร้อยและรอรับช่วงถัดไป
        if (res.status === 308 || res.status === 200 || res.status === 201) {
          chunkResponse = res;
          break;
        }

        if (res.status >= 500 && res.status < 600) {
          lastErrorMessage = `เซิร์ฟเวอร์ Google Drive ขัดข้องชั่วคราว (รหัส ${res.status})`;
          if (attempt < MAX_CHUNK_RETRIES) {
            await sleep(attempt * 900);
            continue;
          }
        }

        await throwDriveError(res, `อัปโหลดไฟล์ "${fileName}"`);
      } catch (err) {
        if (err instanceof TypeError) {
          // TypeError จาก fetch มักเกิดจากเครือข่ายหลุด
          lastErrorMessage = 'การเชื่อมต่อเครือข่ายหลุดระหว่างส่งข้อมูล';
          if (attempt < MAX_CHUNK_RETRIES) {
            await sleep(attempt * 900);
            continue;
          }
        } else {
          throw err;
        }
      }
    }

    if (!chunkResponse) {
      throw new Error(
        `อัปโหลดไฟล์ "${fileName}" ไม่สำเร็จหลังจากลองใหม่ ${MAX_CHUNK_RETRIES} ครั้ง (${lastErrorMessage}) กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอัปโหลดใหม่`
      );
    }

    const percent = Math.round((end / totalSize) * 100);
    onProgress(percent);

    if (chunkResponse.status === 200 || chunkResponse.status === 201) {
      const uploaded = (await chunkResponse.json()) as {
        id: string;
        name: string;
      };
      return uploaded;
    }

    start = end;
  }

  throw new Error(
    `การอัปโหลดไฟล์ "${fileName}" สิ้นสุดโดยไม่ได้รับการยืนยันจาก Google Drive กรุณาตรวจสอบในอัลบั้มอีกครั้ง`
  );
}

export async function trashDriveItem(
  getToken: TokenProvider,
  fileId: string,
  itemLabel: string
): Promise<void> {
  const token = await getToken();
  const params = new URLSearchParams({
    supportsAllDrives: 'true',
  });

  let response: Response;
  try {
    response = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({ trashed: true }),
      }
    );
  } catch {
    throw new Error(
      `ไม่สามารถเชื่อมต่อ Google Drive เพื่อย้าย${itemLabel}ไปถังขยะได้ กรุณาตรวจสอบอินเทอร์เน็ต`
    );
  }

  if (!response.ok) {
    await throwDriveError(response, `ลบ${itemLabel}`);
  }
}

export async function renameDriveFolder(
  getToken: TokenProvider,
  folderId: string,
  newName: string
): Promise<string> {
  const trimmedName = newName.trim();
  if (!trimmedName) {
    throw new Error('กรุณาระบุชื่อโฟลเดอร์ใหม่');
  }

  const token = await getToken();
  const params = new URLSearchParams({
    supportsAllDrives: 'true',
    fields: 'id,name',
  });

  let response: Response;
  try {
    response = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(folderId)}?${params.toString()}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({ name: trimmedName }),
      }
    );
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Drive เพื่อแก้ไขชื่อโฟลเดอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ต'
    );
  }

  if (!response.ok) {
    await throwDriveError(response, 'แก้ไขชื่อโฟลเดอร์');
  }

  const updated = (await response.json()) as { id: string; name?: string };
  return updated.name?.trim() || trimmedName;
}

export async function verifyDriveFolder(
  getToken: TokenProvider,
  folderId: string
): Promise<{ id: string; name: string }> {
  const token = await getToken();
  const params = new URLSearchParams({
    supportsAllDrives: 'true',
    fields: 'id,name,mimeType,trashed,capabilities(canAddChildren)',
  });

  let response: Response;
  try {
    response = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(folderId)}?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Drive เพื่อตรวจสอบโฟลเดอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ต'
    );
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(
        'ไม่พบโฟลเดอร์ Google Drive รหัสนี้ กรุณาตรวจสอบลิงก์หรือขอสิทธิ์เข้าถึงโฟลเดอร์ก่อนบันทึก'
      );
    }
    await throwDriveError(response, 'ตรวจสอบโฟลเดอร์ Google Drive');
  }

  const file = (await response.json()) as {
    id: string;
    name: string;
    mimeType: string;
    trashed?: boolean;
    capabilities?: { canAddChildren?: boolean };
  };

  if (file.trashed) {
    throw new Error(
      `โฟลเดอร์ "${file.name}" อยู่ในถังขยะของ Google Drive กรุณากู้คืนหรือเลือกโฟลเดอร์อื่น`
    );
  }
  if (file.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error(
      'ลิงก์หรือรหัสที่ระบุไม่ใช่โฟลเดอร์ของ Google Drive (อาจเป็นไฟล์รูปหรือเอกสาร) กรุณาใช้ลิงก์ของโฟลเดอร์เท่านั้น'
    );
  }
  if (file.capabilities?.canAddChildren === false) {
    throw new Error(
      `บัญชีของคุณมีสิทธิ์แค่อ่านในโฟลเดอร์ "${file.name}" ไม่สามารถสร้างอัลบั้มหรืออัปโหลดภาพได้ กรุณาขอสิทธิ์ระดับ Editor (แก้ไข)`
    );
  }

  return { id: file.id, name: file.name };
}

export async function createRootWorkspaceFolder(
  getToken: TokenProvider,
  folderName = 'คลังเก็บไฟล์ภาพและอัลบั้ม (บริษัท)'
): Promise<{ id: string; name: string }> {
  const token = await getToken();
  const params = new URLSearchParams({
    supportsAllDrives: 'true',
    fields: 'id,name',
  });

  let response: Response;
  try {
    response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
  } catch {
    throw new Error(
      'ไม่สามารถเชื่อมต่อ Google Drive เพื่อสร้างโฟลเดอร์กลางได้ กรุณาตรวจสอบอินเทอร์เน็ต'
    );
  }

  if (!response.ok) {
    await throwDriveError(response, 'สร้างโฟลเดอร์กลาง');
  }

  return (await response.json()) as { id: string; name: string };
}
