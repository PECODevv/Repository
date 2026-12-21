export interface UserProfile {
  uid?: string;
  displayName: string;
  emailAddress: string;
  photoLink?: string;
  role?: 'admin' | 'user';
  authProvider?: 'google' | 'apps_script';
}

export interface DriveUserMeta {
  displayName?: string;
  emailAddress?: string;
  me?: boolean;
}

export interface AlbumItem {
  id: string;
  name: string;
  createdTime: string;
  uploaderName: string;
  uploaderEmail: string;
  isOwner: boolean;
}

export interface PhotoItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  createdTime: string;
  thumbnailLink?: string;
  uploaderName: string;
  uploaderEmail: string;
  isOwner: boolean;
}

export interface SearchResultFolder extends AlbumItem {
  folderPath: AlbumItem[];
  pathLabel: string;
}

export interface SearchResultPhoto extends PhotoItem {
  folderId: string;
  folderName: string;
  folderPath: AlbumItem[];
  pathLabel: string;
}

export interface DeepSearchResults {
  folders: SearchResultFolder[];
  photos: SearchResultPhoto[];
  truncated?: boolean;
}

export type SheetLogAction = 'อัปโหลด' | 'ลบ' | 'เปลี่ยนชื่อ' | 'สร้างโฟลเดอร์';

export interface SheetLogEntry {
  timestampIso: string;
  userName: string;
  userEmail: string;
  action: SheetLogAction;
  albumName: string;
  fileName: string;
  fileId: string;
}

export interface UploadFileProgress {
  currentIndex: number;
  totalFiles: number;
  currentFileName: string;
  filePercent: number;
  phase: 'converting' | 'creating_album' | 'uploading' | 'logging';
}
