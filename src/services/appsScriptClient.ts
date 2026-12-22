import type {
  AlbumItem,
  DeepSearchResults,
  PhotoItem,
  SearchResultFolder,
  SearchResultPhoto,
} from '../types/album';
import { TokenExpiredError } from '../utils/authError';

export interface AppsScriptUser {
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  createdAt?: string;
}

export interface AppsScriptWorkspaceTarget {
  driveFolderId: string;
  logSheetId: string;
}

export interface AppsScriptStatusResponse {
  needsSetup: boolean;
  hasWorkspaceTarget: boolean;
}

export interface AppsScriptAuthResponse {
  token: string;
  user: AppsScriptUser;
  workspace: AppsScriptWorkspaceTarget;
}

interface RawBase64Image {
  mimeType: string;
  base64Data: string;
}

interface BridgeBaseResponse {
  ok: boolean;
  error?: string;
  code?: string;
}

export const MAX_APPS_SCRIPT_UPLOAD_BYTES = 25 * 1024 * 1024;

// เก็บ Session Token ไว้เฉพาะในหน่วยความจำ (RAM) เท่านั้น ไม่บันทึกลง localStorage / sessionStorage
let memorySessionToken: string | null = null;
let memoryScriptUrl: string | null = null;

export function setAppsScriptSession(url: string, token: string): void {
  memoryScriptUrl = validateAppsScriptUrl(url);
  memorySessionToken = token.trim();
}

export function clearAppsScriptSession(): void {
  memorySessionToken = null;
  memoryScriptUrl = null;
}

export function validateAppsScriptUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('กรุณาระบุลิงก์ Google Apps Script Web App URL');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('รูปแบบลิงก์ Apps Script URL ไม่ถูกต้อง');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('ลิงก์ Apps Script URL ต้องขึ้นต้นด้วย https:// เท่านั้น');
  }
  const host = parsed.hostname.toLowerCase();
  const isGoogleScriptHost =
    host === 'script.google.com' || host.endsWith('.googleusercontent.com');
  if (!isGoogleScriptHost) {
    throw new Error(
      'กรุณาใช้ Web App URL ที่ได้จาก Google Apps Script (script.google.com) เท่านั้น'
    );
  }
  return parsed.toString();
}

export function isValidAppsScriptUrlQuiet(rawUrl: string): boolean {
  try {
    validateAppsScriptUrl(rawUrl);
    return true;
  } catch {
    return false;
  }
}

async function callBridge<T extends BridgeBaseResponse>(
  urlOverride: string | null,
  action: string,
  payload: Record<string, unknown> = {},
  options?: { requireAuth?: boolean; signal?: AbortSignal }
): Promise<T> {
  const targetUrl = urlOverride
    ? validateAppsScriptUrl(urlOverride)
    : memoryScriptUrl;

  if (!targetUrl) {
    throw new Error('ยังไม่ได้ตั้งค่าลิงก์ Google Apps Script Web App URL');
  }

  const requireAuth = options?.requireAuth !== false;
  const bodyObj: Record<string, unknown> = { action, ...payload };
  if (requireAuth) {
    if (!memorySessionToken) {
      throw new TokenExpiredError(
        'เซสชันหมดอายุหรือยังไม่ได้เข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่อีกครั้ง'
      );
    }
    bodyObj.token = memorySessionToken;
  }

  let response: Response;
  try {
    // ใช้ text/plain เพื่อหลีกเลี่ยง CORS preflight กับ Google Apps Script Web App
    response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(bodyObj),
      redirect: 'follow',
      signal: options?.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new Error(
      'ไม่สามารถเชื่อมต่อระบบหลังบ้าน (Apps Script) ได้ กรุณาตรวจสอบอินเทอร์เน็ตและตรวจสอบว่าตั้งค่า Web App เป็น "Anyone (ทุกคน)" แล้ว'
    );
  }

  if (!response.ok) {
    throw new Error(
      `ระบบหลังบ้านตอบกลับผิดพลาด (รหัส ${response.status}) กรุณาตรวจสอบลิงก์และการ Deploy ของ Apps Script`
    );
  }

  let data: T;
  try {
    data = (await response.json()) as T;
  } catch {
    throw new Error(
      'ระบบหลังบ้านไม่ได้ส่งข้อมูลในรูปแบบ JSON กรุณาตรวจสอบว่าDeploy สคริปต์เป็น Web App และตั้งค่า "Who has access: Anyone"'
    );
  }

  if (!data.ok) {
    if (data.code === 'UNAUTHORIZED') {
      throw new TokenExpiredError(
        data.error ||
          'เซสชันหมดอายุหรือยังไม่ได้เข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่อีกครั้ง'
      );
    }
    throw new Error(data.error || 'เกิดข้อผิดพลาดในการดำเนินการกับระบบหลังบ้าน');
  }

  return data;
}

function base64ToObjectUrl(image: RawBase64Image): string {
  const cleanBase64 = image.base64Data.replace(/\s+/g, '');
  const binaryStr = atob(cleanBase64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: image.mimeType || 'image/jpeg' });
  return URL.createObjectURL(blob);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (blob.size > MAX_APPS_SCRIPT_UPLOAD_BYTES) {
    throw new Error(
      'ไฟล์ภาพมีขนาดเกิน 25 MB สำหรับการอัปโหลดผ่านโหมด User / Pass กรุณาย่อขนาดภาพก่อนอัปโหลด'
    );
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('ไม่สามารถอ่านข้อมูลไฟล์ภาพได้'));
        return;
      }
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านข้อมูลไฟล์ภาพได้'));
    reader.readAsDataURL(blob);
  });
}

/* =========================
 * Public Auth & Setup
 * ========================= */

export async function fetchAppsScriptStatus(
  scriptUrl: string
): Promise<AppsScriptStatusResponse> {
  const data = await callBridge<BridgeBaseResponse & AppsScriptStatusResponse>(
    scriptUrl,
    'status',
    {},
    { requireAuth: false }
  );
  return {
    needsSetup: Boolean(data.needsSetup),
    hasWorkspaceTarget: Boolean(data.hasWorkspaceTarget),
  };
}

export async function setupAppsScriptAdmin(
  scriptUrl: string,
  params: {
    username: string;
    displayName: string;
    password: string;
    driveFolderId: string;
    logSheetId: string;
  }
): Promise<AppsScriptAuthResponse> {
  const data = await callBridge<BridgeBaseResponse & AppsScriptAuthResponse>(
    scriptUrl,
    'setupAdmin',
    params,
    { requireAuth: false }
  );
  setAppsScriptSession(scriptUrl, data.token);
  return {
    token: data.token,
    user: data.user,
    workspace: data.workspace,
  };
}

export async function loginWithAppsScript(
  scriptUrl: string,
  username: string,
  password: string
): Promise<AppsScriptAuthResponse> {
  const data = await callBridge<BridgeBaseResponse & AppsScriptAuthResponse>(
    scriptUrl,
    'login',
    { username, password },
    { requireAuth: false }
  );
  setAppsScriptSession(scriptUrl, data.token);
  return {
    token: data.token,
    user: data.user,
    workspace: data.workspace,
  };
}

export async function logoutAppsScript(): Promise<void> {
  if (!memoryScriptUrl || !memorySessionToken) {
    clearAppsScriptSession();
    return;
  }
  try {
    await callBridge(null, 'logout', {}, { requireAuth: true });
  } catch {
    // ออกจากระบบฝั่งเครื่องเสมอแม้เครือข่ายขัดข้อง
  } finally {
    clearAppsScriptSession();
  }
}

/* =========================
 * Drive & Sheets Operations
 * ========================= */

export async function asListAlbums(
  parentFolderId?: string,
  signal?: AbortSignal
): Promise<AlbumItem[]> {
  const data = await callBridge<BridgeBaseResponse & { albums: AlbumItem[] }>(
    null,
    'listAlbums',
    parentFolderId ? { parentFolderId } : {},
    { signal }
  );
  return data.albums ?? [];
}

export async function asListPhotos(
  albumId: string,
  signal?: AbortSignal
): Promise<PhotoItem[]> {
  const data = await callBridge<BridgeBaseResponse & { photos: PhotoItem[] }>(
    null,
    'listPhotos',
    { albumId },
    { signal }
  );
  return data.photos ?? [];
}

async function fallbackClientDeepSearch(
  query: string,
  rootFolderId?: string,
  signal?: AbortSignal
): Promise<DeepSearchResults> {
  const MAX_FOLDERS = 45;
  const MAX_PHOTOS = 100;
  const CONCURRENCY = 4;
  const qLower = query.trim().toLowerCase();

  const folders: SearchResultFolder[] = [];
  const photos: SearchResultPhoto[] = [];
  const visited = new Set<string>();
  const queue: Array<{ folderId?: string; path: AlbumItem[] }> = [
    { folderId: rootFolderId, path: [] },
  ];
  let processedFolders = 0;
  let truncated = false;

  while (queue.length > 0 && processedFolders < MAX_FOLDERS) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const batch = queue.splice(0, Math.min(CONCURRENCY, MAX_FOLDERS - processedFolders));
    processedFolders += batch.length;

    await Promise.all(
      batch.map(async (node) => {
        const currentFolder = node.path[node.path.length - 1];
        const childrenPromise = asListAlbums(node.folderId, signal);
        const photosPromise = currentFolder
          ? asListPhotos(currentFolder.id, signal)
          : Promise.resolve<PhotoItem[]>([]);

        const [childFolders, folderPhotos] = await Promise.all([
          childrenPromise,
          photosPromise,
        ]);

        for (const child of childFolders) {
          if (visited.has(child.id)) continue;
          visited.add(child.id);
          const nextPath = [...node.path, child];
          const pathLabel = nextPath.map((item) => item.name).join(' / ');
          if (
            child.name.toLowerCase().includes(qLower) ||
            pathLabel.toLowerCase().includes(qLower) ||
            child.uploaderName.toLowerCase().includes(qLower) ||
            child.uploaderEmail.toLowerCase().includes(qLower)
          ) {
            folders.push({ ...child, folderPath: nextPath, pathLabel });
          }
          queue.push({ folderId: child.id, path: nextPath });
        }

        if (currentFolder && photos.length < MAX_PHOTOS) {
          const pathLabel = node.path.map((item) => item.name).join(' / ');
          for (const ph of folderPhotos) {
            if (photos.length >= MAX_PHOTOS) {
              truncated = true;
              break;
            }
            if (
              ph.name.toLowerCase().includes(qLower) ||
              ph.uploaderName.toLowerCase().includes(qLower) ||
              ph.uploaderEmail.toLowerCase().includes(qLower)
            ) {
              photos.push({
                ...ph,
                folderId: currentFolder.id,
                folderName: currentFolder.name,
                folderPath: node.path,
                pathLabel,
              });
            }
          }
        }
      })
    );
  }

  if (queue.length > 0) {
    truncated = true;
  }

  return { folders, photos, truncated };
}

export async function asSearchDeep(
  query: string,
  parentFolderId?: string,
  signal?: AbortSignal
): Promise<DeepSearchResults> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { folders: [], photos: [], truncated: false };
  }
  try {
    const data = await callBridge<BridgeBaseResponse & DeepSearchResults>(
      null,
      'searchDeep',
      parentFolderId ? { query: trimmed, parentFolderId } : { query: trimmed },
      { signal }
    );
    return {
      folders: data.folders ?? [],
      photos: data.photos ?? [],
      truncated: Boolean(data.truncated),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('ไม่รองรับคำสั่ง: searchDeep')) {
      return fallbackClientDeepSearch(trimmed, parentFolderId, signal);
    }
    throw err;
  }
}

export async function asFetchAlbumCoverBlobUrl(
  albumId: string,
  signal?: AbortSignal
): Promise<string | null> {
  const data = await callBridge<
    BridgeBaseResponse & { cover: RawBase64Image | null }
  >(null, 'getAlbumCover', { albumId }, { signal });
  if (!data.cover?.base64Data) return null;
  return base64ToObjectUrl(data.cover);
}

export async function asFetchPhotoBlobUrl(
  photoId: string,
  full: boolean,
  signal?: AbortSignal
): Promise<string> {
  const data = await callBridge<
    BridgeBaseResponse & { photo: RawBase64Image }
  >(null, 'getPhotoData', { fileId: photoId, full }, { signal });
  if (!data.photo?.base64Data) {
    throw new Error('ไม่พบข้อมูลรูปภาพจากระบบหลังบ้าน');
  }
  return base64ToObjectUrl(data.photo);
}

export async function asCreateFolder(params: {
  parentFolderId?: string;
  name: string;
  logSubfolderCreation?: boolean;
  parentFolderName?: string;
}): Promise<{ album: AlbumItem; logWarning?: string }> {
  const data = await callBridge<
    BridgeBaseResponse & { album: AlbumItem; logWarning?: string }
  >(null, 'createFolder', params);
  return { album: data.album, logWarning: data.logWarning };
}

export async function asRenameFolder(
  folderId: string,
  newName: string
): Promise<{ name: string; logWarning?: string }> {
  const data = await callBridge<
    BridgeBaseResponse & { name: string; logWarning?: string }
  >(null, 'renameFolder', { folderId, newName });
  return { name: data.name || newName, logWarning: data.logWarning };
}

export async function asTrashItem(params: {
  fileId: string;
  type: 'album' | 'photo';
  albumName: string;
  itemName: string;
}): Promise<{ logWarning?: string }> {
  const data = await callBridge<BridgeBaseResponse & { logWarning?: string }>(
    null,
    'trashItem',
    params
  );
  return { logWarning: data.logWarning };
}

export async function asUploadPhoto(params: {
  albumId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
}): Promise<{ id: string; name: string }> {
  const base64Data = await blobToBase64(params.blob);
  const data = await callBridge<
    BridgeBaseResponse & { file: { id: string; name: string } }
  >(null, 'uploadPhoto', {
    albumId: params.albumId,
    fileName: params.fileName,
    mimeType: params.mimeType,
    base64Data,
  });
  return data.file;
}

export async function asLogUploadBatch(params: {
  albumId: string;
  albumName: string;
  files: Array<{ id: string; name: string }>;
}): Promise<void> {
  await callBridge(null, 'logUploadBatch', params);
}

/* =========================
 * Admin User & Config Management
 * ========================= */

export async function asListUsers(): Promise<AppsScriptUser[]> {
  const data = await callBridge<BridgeBaseResponse & { users: AppsScriptUser[] }>(
    null,
    'listUsers'
  );
  return data.users ?? [];
}

export async function asCreateUser(params: {
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  password: string;
}): Promise<AppsScriptUser> {
  const data = await callBridge<BridgeBaseResponse & { user: AppsScriptUser }>(
    null,
    'createUser',
    params
  );
  return data.user;
}

export async function asResetUserPassword(
  username: string,
  newPassword: string
): Promise<AppsScriptUser> {
  const data = await callBridge<BridgeBaseResponse & { user: AppsScriptUser }>(
    null,
    'resetUserPassword',
    { username, newPassword }
  );
  return data.user;
}

export async function asDeleteUser(username: string): Promise<void> {
  await callBridge(null, 'deleteUser', { username });
}

export async function asUpdateWorkspaceConfig(params: {
  driveFolderId: string;
  logSheetId: string;
}): Promise<AppsScriptWorkspaceTarget> {
  const data = await callBridge<
    BridgeBaseResponse & { workspace: AppsScriptWorkspaceTarget }
  >(null, 'updateWorkspaceConfig', params);
  return data.workspace;
}
