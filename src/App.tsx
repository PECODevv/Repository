import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  FolderHeart,
  FolderOpen,
  FolderPlus,
  Images,
  LogOut,
  Menu,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import previewAtriumImg from './assets/images/gallery_studio_architecture_1797583172761.jpg';
import previewWorkshopImg from './assets/images/gallery_office_workshop_1797583171310.jpg';
import previewSeminarImg from './assets/images/gallery_company_seminar_1797583172478.jpg';
import { AlbumList } from './components/AlbumList';
import { AlbumView } from './components/AlbumView';
import { AppsScriptLoginPanel } from './components/AppsScriptLoginPanel';
import { ConfirmModal } from './components/ConfirmModal';
import { CreateSubfolderModal } from './components/CreateSubfolderModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RenameAlbumModal } from './components/RenameAlbumModal';
import { UploadModal } from './components/UploadModal';
import { UserManagementModal } from './components/UserManagementModal';
import { Viewer } from './components/Viewer';
import { WorkspaceSetup } from './components/WorkspaceSetup';
import { readAppEnv, type AppEnvConfig } from './config/env';
import { useGoogleAuth } from './hooks/auth';
import {
  asCreateFolder,
  asFetchAlbumCoverBlobUrl,
  asFetchPhotoBlobUrl,
  asListAlbums,
  asListPhotos,
  asRenameFolder,
  asSearchDeep,
  asTrashItem,
  logoutAppsScript,
  type AppsScriptAuthResponse,
} from './services/appsScriptClient';
import {
  createAlbumFolder,
  listAlbums,
  listPhotos,
  renameDriveFolder,
  searchDeepDrive,
  trashDriveItem,
} from './services/drive';
import { appendLogRows } from './services/sheets';
import {
  checkIsWorkspaceAdmin,
  loadCentralWorkspaceConfig,
  type CentralWorkspaceConfig,
} from './services/workspaceConfig';
import type {
  AlbumItem,
  DeepSearchResults,
  PhotoItem,
  SearchResultPhoto,
  UserProfile,
} from './types/album';
import { isTokenExpiredError } from './utils/authError';

type DeleteTarget =
  | { type: 'album'; album: AlbumItem }
  | { type: 'photo'; photo: PhotoItem; albumName: string };

function PhotoArchiveApp() {
  const initialEnv = useMemo(() => readAppEnv(), []);
  const [workspaceConfig, setWorkspaceConfig] =
    useState<AppEnvConfig>(initialEnv);
  const [isLoadingWorkspaceConfig, setIsLoadingWorkspaceConfig] =
    useState(false);
  const [isWorkspaceAdmin, setIsWorkspaceAdmin] = useState(false);
  const [isEditingWorkspace, setIsEditingWorkspace] = useState(false);

  const [loginMode, setLoginMode] = useState<'apps_script' | 'google'>(
    'apps_script'
  );
  const [appsScriptUser, setAppsScriptUser] = useState<UserProfile | null>(null);
  const [appsScriptError, setAppsScriptError] = useState<string | null>(null);
  const [lastScriptUrl, setLastScriptUrl] = useState(initialEnv.appsScriptUrl);
  const [isUserManagementOpen, setIsUserManagementOpen] = useState(false);

  const {
    user: googleUser,
    isCheckingAuth,
    needsAuth: googleNeedsAuth,
    isTokenExpired: googleIsTokenExpired,
    isAuthenticating,
    authError,
    login,
    loginWithRedirect,
    switchAccount,
    cancelLogin,
    logout,
    getValidToken,
    reconnectGoogleAccess,
    ensureInteractiveToken,
    markTokenExpired,
    clearAuthError,
  } = useGoogleAuth(workspaceConfig.companyDomain);

  const isAppsScriptMode = Boolean(appsScriptUser);
  const user: UserProfile | null = appsScriptUser ?? googleUser;
  const needsAuth = isAppsScriptMode ? false : googleNeedsAuth;
  const isTokenExpired = isAppsScriptMode ? false : googleIsTokenExpired;
  const effectiveIsWorkspaceAdmin = isAppsScriptMode
    ? appsScriptUser?.role === 'admin'
    : isWorkspaceAdmin;

  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [isLoadingAlbums, setIsLoadingAlbums] = useState(false);
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine'>('all');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [folderStack, setFolderStack] = useState<AlbumItem[]>([]);
  const selectedAlbum =
    folderStack.length > 0 ? folderStack[folderStack.length - 1] : null;
  const parentFolder =
    folderStack.length > 1 ? folderStack[folderStack.length - 2] : null;
  const [subfolders, setSubfolders] = useState<AlbumItem[]>([]);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [isLoadingPhotos, setIsLoadingPhotos] = useState(false);

  const [activeViewerPhoto, setActiveViewerPhoto] = useState<PhotoItem | null>(
    null
  );
  const [viewerPhotosOverride, setViewerPhotosOverride] = useState<
    SearchResultPhoto[] | null
  >(null);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadTargetAlbum, setUploadTargetAlbum] = useState<AlbumItem | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [renameTarget, setRenameTarget] = useState<AlbumItem | null>(null);
  const [createSubfolderParent, setCreateSubfolderParent] =
    useState<AlbumItem | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationType, setMutationType] = useState<
    'delete' | 'rename' | 'create_folder' | null
  >(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // ป้องกัน race condition เมื่อผู้ใช้สลับโฟลเดอร์อย่างรวดเร็ว
  const albumFetchIdRef = useRef(0);
  const albumAbortRef = useRef<AbortController | null>(null);
  const albumsListAbortRef = useRef<AbortController | null>(null);

  const hasWorkspaceTarget = Boolean(
    workspaceConfig.driveFolderId && workspaceConfig.logSheetId
  );

  const isBusy =
    isAuthenticating ||
    isLoadingWorkspaceConfig ||
    isLoadingAlbums ||
    isLoadingPhotos ||
    isMutating;

  const handleAuthExpired = useCallback(() => {
    if (isAppsScriptMode) {
      void logoutAppsScript();
      setAppsScriptUser(null);
      setIsUserManagementOpen(false);
      setLoginMode('apps_script');
      setAppsScriptError(
        'เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่านใหม่อีกครั้ง'
      );
      return;
    }
    markTokenExpired();
  }, [isAppsScriptMode, markTokenExpired]);

  const handleAppsScriptAuthenticated = useCallback(
    (auth: AppsScriptAuthResponse, scriptUrl: string) => {
      setLastScriptUrl(scriptUrl);
      setAppsScriptError(null);
      setErrorBanner(null);
      setStatusMessage(null);
      setWorkspaceConfig((prev) => ({
        ...prev,
        driveFolderId: auth.workspace.driveFolderId || prev.driveFolderId,
        logSheetId: auth.workspace.logSheetId || prev.logSheetId,
        appsScriptUrl: scriptUrl,
      }));
      setAppsScriptUser({
        displayName: auth.user.displayName,
        emailAddress: auth.user.username,
        role: auth.user.role,
        authProvider: 'apps_script',
      });
    },
    []
  );

  // ดึงการตั้งค่าโฟลเดอร์กลางและชีต Log จาก Firestore ครั้งเดียวหลังล็อกอิน (เฉพาะโหมด Google OAuth)
  const syncWorkspaceConfigFromCloud = useCallback(async () => {
    if (isAppsScriptMode || !user || needsAuth) return;
    setIsLoadingWorkspaceConfig(true);
    setErrorBanner(null);

    try {
      const [adminFlag, centralConfig] = await Promise.all([
        checkIsWorkspaceAdmin(),
        loadCentralWorkspaceConfig(),
      ]);

      setIsWorkspaceAdmin(adminFlag);

      if (centralConfig) {
        if (
          centralConfig.companyDomain &&
          !user.emailAddress
            .toLowerCase()
            .endsWith(`@${centralConfig.companyDomain.toLowerCase()}`)
        ) {
          await logout(
            `บัญชี ${user.emailAddress} ไม่สามารถเข้าใช้งานได้ ระบบอนุญาตเฉพาะอีเมลที่ลงท้ายด้วย @${centralConfig.companyDomain} เท่านั้น`
          );
          return;
        }

        setWorkspaceConfig((prev) => ({
          ...prev,
          driveFolderId: centralConfig.driveFolderId || initialEnv.driveFolderId,
          logSheetId: centralConfig.logSheetId || initialEnv.logSheetId,
          companyDomain: centralConfig.companyDomain || initialEnv.companyDomain,
        }));
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถอ่านค่าโฟลเดอร์กลางจากฐานข้อมูลได้ กรุณาลองรีเฟรชหน้าเว็บ'
      );
    } finally {
      setIsLoadingWorkspaceConfig(false);
    }
  }, [
    isAppsScriptMode,
    user,
    needsAuth,
    logout,
    initialEnv.driveFolderId,
    initialEnv.logSheetId,
    initialEnv.companyDomain,
  ]);

  useEffect(() => {
    if (user && !needsAuth) {
      syncWorkspaceConfigFromCloud();
    } else {
      albumAbortRef.current?.abort();
      albumsListAbortRef.current?.abort();
      setIsWorkspaceAdmin(false);
      setIsLoadingWorkspaceConfig(false);
      setAlbums([]);
      setOwnerFilter('all');
      setIsMobileSidebarOpen(false);
      setFolderStack([]);
      setSubfolders([]);
      setPhotos([]);
      setActiveViewerPhoto(null);
      setIsUploadOpen(false);
      setUploadTargetAlbum(null);
      setDeleteTarget(null);
      setRenameTarget(null);
      setCreateSubfolderParent(null);
      setMutationType(null);
      setIsEditingWorkspace(false);
      setStatusMessage(null);
      setErrorBanner(null);
    }
  }, [user, needsAuth, syncWorkspaceConfigFromCloud]);

  const loadAlbums = useCallback(async () => {
    if (!user || !workspaceConfig.driveFolderId) return;
    albumsListAbortRef.current?.abort();
    const controller = new AbortController();
    albumsListAbortRef.current = controller;

    setIsLoadingAlbums(true);
    setErrorBanner(null);

    try {
      const fetched = isAppsScriptMode
        ? await asListAlbums(workspaceConfig.driveFolderId, controller.signal)
        : await listAlbums(
            getValidToken,
            workspaceConfig.driveFolderId,
            user.emailAddress,
            controller.signal
          );
      if (!controller.signal.aborted) {
        setAlbums(fetched);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (isTokenExpiredError(err)) {
        handleAuthExpired();
        return;
      }
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถโหลดรายการโฟลเดอร์ได้ กรุณาลองรีเฟรชอีกครั้ง'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingAlbums(false);
      }
    }
  }, [
    isAppsScriptMode,
    workspaceConfig.driveFolderId,
    getValidToken,
    user,
    handleAuthExpired,
  ]);

  useEffect(() => {
    if (
      user &&
      !needsAuth &&
      !isLoadingWorkspaceConfig &&
      workspaceConfig.driveFolderId &&
      workspaceConfig.logSheetId
    ) {
      loadAlbums();
    }
  }, [
    user,
    needsAuth,
    isLoadingWorkspaceConfig,
    workspaceConfig.driveFolderId,
    workspaceConfig.logSheetId,
    loadAlbums,
  ]);

  const loadFolderContents = useCallback(
    async (folder: AlbumItem) => {
      if (!user) return;

      // ยกเลิกคำขอของโฟลเดอร์เก่าและนับรอบคำขอใหม่เพื่อทิ้งผลลัพธ์เก่าเสมอ
      albumAbortRef.current?.abort();
      const controller = new AbortController();
      albumAbortRef.current = controller;
      const requestId = ++albumFetchIdRef.current;

      setSubfolders([]);
      setPhotos([]);
      setActiveViewerPhoto(null);
      setErrorBanner(null);
      setStatusMessage(null);
      setIsLoadingPhotos(true);

      try {
        const [fetchedSubfolders, fetchedPhotos] = isAppsScriptMode
          ? await Promise.all([
              asListAlbums(folder.id, controller.signal),
              asListPhotos(folder.id, controller.signal),
            ])
          : await Promise.all([
              listAlbums(
                getValidToken,
                folder.id,
                user.emailAddress,
                controller.signal
              ),
              listPhotos(
                getValidToken,
                folder.id,
                user.emailAddress,
                controller.signal
              ),
            ]);
        if (
          controller.signal.aborted ||
          requestId !== albumFetchIdRef.current
        ) {
          return;
        }
        setSubfolders(fetchedSubfolders);
        setPhotos(fetchedPhotos);
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === 'AbortError') ||
          requestId !== albumFetchIdRef.current
        ) {
          return;
        }
        if (isTokenExpiredError(err)) {
          handleAuthExpired();
          return;
        }
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'ไม่สามารถโหลดข้อมูลในโฟลเดอร์นี้ได้ กรุณาลองใหม่อีกครั้ง'
        );
      } finally {
        if (requestId === albumFetchIdRef.current) {
          setIsLoadingPhotos(false);
        }
      }
    },
    [isAppsScriptMode, getValidToken, user, handleAuthExpired]
  );

  const loadAlbumCoverBlobUrl = useCallback(
    async (albumId: string, signal?: AbortSignal) =>
      asFetchAlbumCoverBlobUrl(albumId, signal),
    []
  );

  const loadPhotoBlobUrl = useCallback(
    async (
      photo: PhotoItem,
      preferFullResolution: boolean,
      signal?: AbortSignal
    ) => asFetchPhotoBlobUrl(photo.id, preferFullResolution, signal),
    []
  );

  const handleSelectAlbum = useCallback(
    async (album: AlbumItem) => {
      setFolderStack([album]);
      await loadFolderContents(album);
    },
    [loadFolderContents]
  );

  const handleOpenSubfolder = useCallback(
    async (subfolder: AlbumItem) => {
      setFolderStack((prev) =>
        prev.some((item) => item.id === subfolder.id)
          ? prev
          : [...prev, subfolder]
      );
      await loadFolderContents(subfolder);
    },
    [loadFolderContents]
  );

  const handleOpenFolderPath = useCallback(
    async (path: AlbumItem[]) => {
      if (path.length === 0) return;
      const target = path[path.length - 1];
      setViewerPhotosOverride(null);
      setActiveViewerPhoto(null);
      setFolderStack(path);
      await loadFolderContents(target);
    },
    [loadFolderContents]
  );

  const handleDeepSearch = useCallback(
    async (query: string, signal?: AbortSignal): Promise<DeepSearchResults> => {
      if (isAppsScriptMode) {
        return asSearchDeep(query, workspaceConfig.driveFolderId || undefined, signal);
      }
      if (!workspaceConfig.driveFolderId || !user) {
        return { folders: [], photos: [], truncated: false };
      }
      return searchDeepDrive(
        getValidToken,
        workspaceConfig.driveFolderId,
        user.emailAddress,
        query,
        signal
      );
    },
    [isAppsScriptMode, workspaceConfig.driveFolderId, user, getValidToken]
  );

  const handleOpenSearchedPhoto = useCallback(
    (photo: SearchResultPhoto, allMatchedPhotos: SearchResultPhoto[]) => {
      setViewerPhotosOverride(allMatchedPhotos);
      setActiveViewerPhoto(photo);
    },
    []
  );

  const handleBackToAlbums = useCallback(() => {
    albumAbortRef.current?.abort();
    albumFetchIdRef.current += 1;
    setFolderStack([]);
    setSubfolders([]);
    setPhotos([]);
    setActiveViewerPhoto(null);
    setViewerPhotosOverride(null);
    setIsLoadingPhotos(false);
    setIsEditingWorkspace(false);
    setErrorBanner(null);
  }, []);

  const handleNavigateToDepth = useCallback(
    async (depthIndex: number) => {
      if (depthIndex < 0) {
        handleBackToAlbums();
        return;
      }
      const target = folderStack[depthIndex];
      if (!target) {
        handleBackToAlbums();
        return;
      }
      setFolderStack((prev) => prev.slice(0, depthIndex + 1));
      setIsEditingWorkspace(false);
      await loadFolderContents(target);
    },
    [folderStack, handleBackToAlbums, loadFolderContents]
  );

  const handleNavigateUp = useCallback(() => {
    if (folderStack.length > 1) {
      void handleNavigateToDepth(folderStack.length - 2);
    } else {
      handleBackToAlbums();
    }
  }, [folderStack.length, handleBackToAlbums, handleNavigateToDepth]);

  const handleReconnectGoogle = async () => {
    setErrorBanner(null);
    setStatusMessage(null);
    try {
      await reconnectGoogleAccess();
      setStatusMessage('ต่ออายุสิทธิ์เชื่อมต่อ Google Drive เรียบร้อยแล้ว');
      if (selectedAlbum) {
        await loadFolderContents(selectedAlbum);
      } else if (hasWorkspaceTarget) {
        await loadAlbums();
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถต่ออายุสิทธิ์ Google Drive ได้ กรุณาลองใหม่อีกครั้ง'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user || isMutating) return;

    setIsMutating(true);
    setMutationType('delete');
    setErrorBanner(null);
    setStatusMessage(null);

    try {
      if (isAppsScriptMode) {
        if (deleteTarget.type === 'album') {
          const targetAlbum = deleteTarget.album;
          const res = await asTrashItem({
            fileId: targetAlbum.id,
            type: 'album',
            albumName: targetAlbum.name,
            itemName: targetAlbum.name,
          });
          setAlbums((prev) => prev.filter((a) => a.id !== targetAlbum.id));
          setSubfolders((prev) => prev.filter((a) => a.id !== targetAlbum.id));
          const stackIdx = folderStack.findIndex((f) => f.id === targetAlbum.id);
          if (stackIdx === 0) {
            handleBackToAlbums();
          } else if (stackIdx > 0) {
            void handleNavigateToDepth(stackIdx - 1);
          }
          setDeleteTarget(null);
          setStatusMessage(
            `ย้ายโฟลเดอร์ "${targetAlbum.name}" ไปถังขยะและบันทึก Log เรียบร้อยแล้ว`
          );
          if (res.logWarning) {
            setErrorBanner(`ย้ายโฟลเดอร์สำเร็จ แต่บันทึก Log ไม่ได้ (${res.logWarning})`);
          }
        } else {
          const { photo, albumName } = deleteTarget;
          const res = await asTrashItem({
            fileId: photo.id,
            type: 'photo',
            albumName,
            itemName: photo.name,
          });
          setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
          setViewerPhotosOverride((prev) =>
            prev ? prev.filter((p) => p.id !== photo.id) : null
          );
          if (activeViewerPhoto?.id === photo.id) {
            setActiveViewerPhoto(null);
          }
          setDeleteTarget(null);
          setStatusMessage(
            `ย้ายรูปภาพ "${photo.name}" ไปถังขยะและบันทึก Log เรียบร้อยแล้ว`
          );
          if (res.logWarning) {
            setErrorBanner(`ย้ายรูปภาพสำเร็จ แต่บันทึก Log ไม่ได้ (${res.logWarning})`);
          }
        }
        return;
      }

      const token = await ensureInteractiveToken();
      const staticTokenProvider = async () => token;

      if (deleteTarget.type === 'album') {
        const targetAlbum = deleteTarget.album;
        await trashDriveItem(
          staticTokenProvider,
          targetAlbum.id,
          `โฟลเดอร์ "${targetAlbum.name}"`
        );

        // อัปเดตหน้าจอทันทีหลังจากย้ายรายการใน Drive สำเร็จ เพื่อไม่ให้ไฟล์ที่ถูกลบค้างบนจอ
        setAlbums((prev) => prev.filter((a) => a.id !== targetAlbum.id));
        setSubfolders((prev) => prev.filter((a) => a.id !== targetAlbum.id));
        const stackIdx = folderStack.findIndex((f) => f.id === targetAlbum.id);
        if (stackIdx === 0) {
          handleBackToAlbums();
        } else if (stackIdx > 0) {
          void handleNavigateToDepth(stackIdx - 1);
        }
        setDeleteTarget(null);

        try {
          await appendLogRows(staticTokenProvider, workspaceConfig.logSheetId, [
            {
              timestampIso: new Date().toISOString(),
              userName: user.displayName,
              userEmail: user.emailAddress,
              action: 'ลบ',
              albumName: targetAlbum.name,
              fileName: '(ทั้งอัลบั้ม)',
              fileId: targetAlbum.id,
            },
          ]);
          setStatusMessage(
            `ย้ายโฟลเดอร์ "${targetAlbum.name}" ไปถังขยะและบันทึก Log เรียบร้อยแล้ว`
          );
        } catch (logErr) {
          setStatusMessage(
            `ย้ายโฟลเดอร์ "${targetAlbum.name}" ไปถังขยะใน Google Drive เรียบร้อยแล้ว`
          );
          setErrorBanner(
            `ย้ายโฟลเดอร์สำเร็จ แต่ไม่สามารถบันทึก Log ลง Google Sheets ได้ (${
              logErr instanceof Error ? logErr.message : 'ไม่ทราบสาเหตุ'
            })`
          );
        }
      } else {
        const { photo, albumName } = deleteTarget;
        await trashDriveItem(
          staticTokenProvider,
          photo.id,
          `รูปภาพ "${photo.name}"`
        );

        // อัปเดตหน้าจอทันทีหลังจากย้ายรูปใน Drive สำเร็จ
        setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
        setViewerPhotosOverride((prev) =>
          prev ? prev.filter((p) => p.id !== photo.id) : null
        );
        if (activeViewerPhoto?.id === photo.id) {
          setActiveViewerPhoto(null);
        }
        setDeleteTarget(null);

        try {
          await appendLogRows(staticTokenProvider, workspaceConfig.logSheetId, [
            {
              timestampIso: new Date().toISOString(),
              userName: user.displayName,
              userEmail: user.emailAddress,
              action: 'ลบ',
              albumName,
              fileName: photo.name,
              fileId: photo.id,
            },
          ]);
          setStatusMessage(
            `ย้ายรูปภาพ "${photo.name}" ไปถังขยะและบันทึก Log เรียบร้อยแล้ว`
          );
        } catch (logErr) {
          setStatusMessage(
            `ย้ายรูปภาพ "${photo.name}" ไปถังขยะใน Google Drive เรียบร้อยแล้ว`
          );
          setErrorBanner(
            `ย้ายรูปภาพสำเร็จ แต่ไม่สามารถบันทึก Log ลง Google Sheets ได้ (${
              logErr instanceof Error ? logErr.message : 'ไม่ทราบสาเหตุ'
            })`
          );
        }
      }
    } catch (err) {
      if (isTokenExpiredError(err)) {
        handleAuthExpired();
      }
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถย้ายรายการไปถังขยะได้ กรุณาลองใหม่อีกครั้ง'
      );
      setDeleteTarget(null);
    } finally {
      setIsMutating(false);
      setMutationType(null);
    }
  };

  const handleConfirmRename = async (newName: string) => {
    if (!renameTarget || !user || isMutating) return;

    const trimmed = newName.trim();
    if (!trimmed || trimmed === renameTarget.name) {
      setRenameTarget(null);
      return;
    }

    setIsMutating(true);
    setMutationType('rename');
    setErrorBanner(null);
    setStatusMessage(null);

    try {
      const targetAlbum = renameTarget;
      const oldName = targetAlbum.name;

      if (isAppsScriptMode) {
        const res = await asRenameFolder(targetAlbum.id, trimmed);
        const savedName = res.name;
        setAlbums((prev) =>
          prev.map((a) => (a.id === targetAlbum.id ? { ...a, name: savedName } : a))
        );
        setSubfolders((prev) =>
          prev.map((a) => (a.id === targetAlbum.id ? { ...a, name: savedName } : a))
        );
        setFolderStack((prev) =>
          prev.map((a) => (a.id === targetAlbum.id ? { ...a, name: savedName } : a))
        );
        setUploadTargetAlbum((prev) =>
          prev && prev.id === targetAlbum.id ? { ...prev, name: savedName } : prev
        );
        setRenameTarget(null);
        setStatusMessage(
          `เปลี่ยนชื่อโฟลเดอร์จาก "${oldName}" เป็น "${savedName}" และบันทึก Log เรียบร้อยแล้ว`
        );
        if (res.logWarning) {
          setErrorBanner(
            `แก้ไขชื่อโฟลเดอร์สำเร็จ แต่บันทึก Log ไม่ได้ (${res.logWarning})`
          );
        }
        return;
      }

      const token = await ensureInteractiveToken();
      const staticTokenProvider = async () => token;

      const savedName = await renameDriveFolder(
        staticTokenProvider,
        targetAlbum.id,
        trimmed
      );

      setAlbums((prev) =>
        prev.map((a) => (a.id === targetAlbum.id ? { ...a, name: savedName } : a))
      );
      setSubfolders((prev) =>
        prev.map((a) => (a.id === targetAlbum.id ? { ...a, name: savedName } : a))
      );
      setFolderStack((prev) =>
        prev.map((a) => (a.id === targetAlbum.id ? { ...a, name: savedName } : a))
      );
      setUploadTargetAlbum((prev) =>
        prev && prev.id === targetAlbum.id ? { ...prev, name: savedName } : prev
      );
      setRenameTarget(null);

      try {
        await appendLogRows(staticTokenProvider, workspaceConfig.logSheetId, [
          {
            timestampIso: new Date().toISOString(),
            userName: user.displayName,
            userEmail: user.emailAddress,
            action: 'เปลี่ยนชื่อ',
            albumName: savedName,
            fileName: `(เปลี่ยนจาก "${oldName}")`,
            fileId: targetAlbum.id,
          },
        ]);
        setStatusMessage(
          `เปลี่ยนชื่อโฟลเดอร์จาก "${oldName}" เป็น "${savedName}" และบันทึก Log เรียบร้อยแล้ว`
        );
      } catch (logErr) {
        setStatusMessage(
          `เปลี่ยนชื่อโฟลเดอร์จาก "${oldName}" เป็น "${savedName}" ใน Google Drive เรียบร้อยแล้ว`
        );
        setErrorBanner(
          `แก้ไขชื่อโฟลเดอร์สำเร็จ แต่ไม่สามารถบันทึก Log ลง Google Sheets ได้ (${
            logErr instanceof Error ? logErr.message : 'ไม่ทราบสาเหตุ'
          })`
        );
      }
    } catch (err) {
      if (isTokenExpiredError(err)) {
        handleAuthExpired();
      }
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถแก้ไขชื่อโฟลเดอร์ได้ กรุณาลองใหม่อีกครั้ง'
      );
      setRenameTarget(null);
    } finally {
      setIsMutating(false);
      setMutationType(null);
    }
  };

  const handleConfirmCreateSubfolder = async (folderName: string) => {
    if (!createSubfolderParent || !user || isMutating) return;

    const trimmed = folderName.trim();
    if (!trimmed) return;

    setIsMutating(true);
    setMutationType('create_folder');
    setErrorBanner(null);
    setStatusMessage(null);

    try {
      const parentAlbum = createSubfolderParent;

      if (isAppsScriptMode) {
        const res = await asCreateFolder({
          parentFolderId: parentAlbum.id,
          name: trimmed,
          logSubfolderCreation: true,
          parentFolderName: parentAlbum.name,
        });
        setSubfolders((prev) => [res.album, ...prev]);
        setCreateSubfolderParent(null);
        setStatusMessage(
          `สร้างโฟลเดอร์ย่อย "${res.album.name}" ภายใน "${parentAlbum.name}" และบันทึก Log เรียบร้อยแล้ว`
        );
        if (res.logWarning) {
          setErrorBanner(
            `สร้างโฟลเดอร์ย่อยสำเร็จ แต่บันทึก Log ไม่ได้ (${res.logWarning})`
          );
        }
        return;
      }

      const token = await ensureInteractiveToken();
      const staticTokenProvider = async () => token;

      const createdFolder = await createAlbumFolder(
        staticTokenProvider,
        parentAlbum.id,
        trimmed
      );

      setSubfolders((prev) => [createdFolder, ...prev]);
      setCreateSubfolderParent(null);

      try {
        await appendLogRows(staticTokenProvider, workspaceConfig.logSheetId, [
          {
            timestampIso: new Date().toISOString(),
            userName: user.displayName,
            userEmail: user.emailAddress,
            action: 'สร้างโฟลเดอร์',
            albumName: createdFolder.name,
            fileName: `(โฟลเดอร์ย่อยใน "${parentAlbum.name}")`,
            fileId: createdFolder.id,
          },
        ]);
        setStatusMessage(
          `สร้างโฟลเดอร์ย่อย "${createdFolder.name}" ภายใน "${parentAlbum.name}" และบันทึก Log เรียบร้อยแล้ว`
        );
      } catch (logErr) {
        setStatusMessage(
          `สร้างโฟลเดอร์ย่อย "${createdFolder.name}" ใน Google Drive เรียบร้อยแล้ว`
        );
        setErrorBanner(
          `สร้างโฟลเดอร์ย่อยสำเร็จ แต่ไม่สามารถบันทึก Log ลง Google Sheets ได้ (${
            logErr instanceof Error ? logErr.message : 'ไม่ทราบสาเหตุ'
          })`
        );
      }
    } catch (err) {
      if (isTokenExpiredError(err)) {
        handleAuthExpired();
      }
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถสร้างโฟลเดอร์ย่อยได้ กรุณาลองใหม่อีกครั้ง'
      );
      setCreateSubfolderParent(null);
    } finally {
      setIsMutating(false);
      setMutationType(null);
    }
  };

  const handleUploadComplete = (
    targetAlbumResult: AlbumItem,
    uploadedCount: number,
    isExistingAlbum: boolean
  ) => {
    setIsUploadOpen(false);
    setUploadTargetAlbum(null);

    if (isExistingAlbum) {
      void loadFolderContents(targetAlbumResult);
      setStatusMessage(
        `เพิ่มภาพ ${uploadedCount} รูปเข้าโฟลเดอร์ "${targetAlbumResult.name}" พร้อมบันทึก Log เรียบร้อยแล้ว`
      );
    } else {
      setAlbums((prev) => [targetAlbumResult, ...prev]);
      void handleSelectAlbum(targetAlbumResult);
      setStatusMessage(
        `สร้างโฟลเดอร์ "${targetAlbumResult.name}" และบันทึกภาพ ${uploadedCount} รูปพร้อมบันทึก Log เรียบร้อยแล้ว`
      );
    }
  };

  const handleSaveWorkspaceTarget = (saved: CentralWorkspaceConfig) => {
    setWorkspaceConfig((prev) => ({
      ...prev,
      driveFolderId: saved.driveFolderId,
      logSheetId: saved.logSheetId,
      companyDomain: saved.companyDomain,
    }));
    setIsEditingWorkspace(false);
    setFolderStack([]);
    setSubfolders([]);
    setPhotos([]);
    setStatusMessage(
      isAppsScriptMode
        ? 'บันทึกโฟลเดอร์กลาง Google Drive และชีต Log ลงระบบหลังบ้านเรียบร้อยแล้ว'
        : 'บันทึกโฟลเดอร์กลาง Google Drive และชีต Log ลงระบบเรียบร้อยแล้ว พนักงานทุกคนสามารถล็อกอินเข้าใช้งานได้ทันที'
    );
  };

  const handleLogout = async () => {
    if (isAppsScriptMode) {
      await logoutAppsScript();
      setAppsScriptUser(null);
      setIsUserManagementOpen(false);
      setAppsScriptError(null);
      setWorkspaceConfig(initialEnv);
      return;
    }
    await logout();
    setWorkspaceConfig(initialEnv);
  };

  if (isCheckingAuth) {
    return (
      <div className="workspace-canvas flex min-h-screen items-center justify-center p-6 text-slate-900">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-4 shadow-xs">
          <RefreshCw className="h-5 w-5 animate-spin text-[#1E40AF]" aria-hidden="true" />
          <span className="text-sm font-medium text-slate-700">
            กำลังตรวจสอบสถานะการเข้าสู่ระบบ...
          </span>
        </div>
      </div>
    );
  }

  // หน้าจอก่อนเข้าสู่ระบบ
  if (needsAuth || !user) {
    return (
      <div className="workspace-canvas min-h-screen text-slate-900">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-4 sm:px-6">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              บันทึกภาพ
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
              ระบบบันทึกภาพเป็นโฟลเดอร์ภายในบริษัท
            </span>
          </div>
        </header>

        <main className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-12 sm:px-6 lg:flex-row lg:items-center lg:py-16">
          <div className="flex flex-1 flex-col justify-center">
            <p className="text-xs font-semibold text-[#1E40AF]">
              พื้นที่จัดการคลังภาพบริษัท · เชื่อมต่อ Google Drive และ Google Sheets
            </p>
            <h1 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-slate-900 sm:text-5xl">
              คลังเก็บไฟล์ภาพและอัลบั้ม
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัสผ่าน (ไม่ต้องใช้อีเมล Google) หรือเลือกเข้าสู่ระบบด้วยบัญชี Google เพื่อดูโฟลเดอร์ภาพกิจกรรม อัปโหลดหลายไฟล์พร้อมกัน และบันทึกประวัติลง Google Sheets โดยอัตโนมัติ
            </p>

            {/* ตัวสลับโหมดการเข้าสู่ระบบ */}
            <div
              role="tablist"
              aria-label="วิธีเข้าสู่ระบบ"
              className="mt-7 inline-flex w-fit items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'apps_script'}
                onClick={() => {
                  setLoginMode('apps_script');
                  clearAuthError();
                }}
                className={`min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  loginMode === 'apps_script'
                    ? 'bg-white text-[#1E40AF] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                เข้าสู่ระบบด้วย User / Pass
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'google'}
                onClick={() => {
                  setLoginMode('google');
                  setAppsScriptError(null);
                }}
                className={`min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  loginMode === 'google'
                    ? 'bg-white text-[#1E40AF] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                เข้าสู่ระบบด้วย Google
              </button>
            </div>

            {loginMode === 'apps_script' ? (
              <div className="mt-5 space-y-4">
                {appsScriptError && (
                  <div
                    role="alert"
                    className="flex max-w-md items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                    <span>{appsScriptError}</span>
                  </div>
                )}

                <AppsScriptLoginPanel
                  defaultScriptUrl={lastScriptUrl}
                  defaultDriveFolderId={workspaceConfig.driveFolderId}
                  defaultLogSheetId={workspaceConfig.logSheetId}
                  onAuthenticated={handleAppsScriptAuthenticated}
                />

                <div>
                  <PWAInstallButton variant="inline" />
                </div>
              </div>
            ) : (
              <>
                {authError && (
                  <div
                    role="alert"
                    className="mt-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
                    <div className="flex-1">
                      <p className="leading-relaxed">{authError}</p>
                      <button
                        type="button"
                        onClick={clearAuthError}
                        className="mt-1.5 text-xs font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                      >
                        รับทราบ
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-6 flex flex-col items-start gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={isAuthenticating}
                      onClick={login}
                      className="inline-flex min-h-12 items-center gap-3 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 shadow-xs transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                    >
                      <svg
                        className="h-5 w-5 shrink-0"
                        viewBox="0 0 48 48"
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                      {isAuthenticating
                        ? 'กำลังเชื่อมต่อบัญชี Google...'
                        : 'เข้าสู่ระบบด้วย Google'}
                    </button>

                    {isAuthenticating ? (
                      <button
                        type="button"
                        onClick={cancelLogin}
                        className="inline-flex min-h-12 items-center rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] whitespace-nowrap"
                      >
                        ยกเลิก
                      </button>
                    ) : (
                      <PWAInstallButton variant="inline" />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {workspaceConfig.companyDomain && (
                      <span>
                        จำกัดเฉพาะบัญชีอีเมลบริษัทที่ลงท้ายด้วย{' '}
                        <span className="font-medium text-slate-900">
                          @{workspaceConfig.companyDomain}
                        </span>
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={isAuthenticating}
                      onClick={switchAccount}
                      className="font-medium text-[#1E40AF] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50"
                    >
                      เลือกบัญชี Google อื่น
                    </button>
                    {window.self === window.top && (
                      <button
                        type="button"
                        disabled={isAuthenticating}
                        onClick={loginWithRedirect}
                        className="font-medium text-slate-600 underline-offset-2 hover:text-[#1E40AF] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50"
                      >
                        เข้าสู่ระบบแบบเปิดหน้าใหม่ (สำหรับมือถือ)
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-1 items-center justify-center lg:items-stretch">
            <div className="w-full max-w-lg">
              <div className="grid grid-cols-2 gap-3.5">
                <div className="relative col-span-2 aspect-4/3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center text-slate-300"
                  >
                    <Images className="h-10 w-10" />
                  </div>
                  <img
                    src={previewAtriumImg}
                    alt="โถงสำนักงานร่วมสมัยภายในบริษัทสำหรับจัดเก็บภาพกิจกรรม"
                    referrerPolicy="no-referrer"
                    className="relative h-full w-full object-cover"
                  />
                </div>

                <div className="relative aspect-4/3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center text-slate-300"
                  >
                    <Images className="h-7 w-7" />
                  </div>
                  <img
                    src={previewWorkshopImg}
                    alt="บรรยากาศการประชุมเชิงปฏิบัติการของทีมงาน"
                    referrerPolicy="no-referrer"
                    className="relative h-full w-full object-cover"
                  />
                </div>

                <div className="relative aspect-4/3 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center text-slate-300"
                  >
                    <Images className="h-7 w-7" />
                  </div>
                  <img
                    src={previewSeminarImg}
                    alt="งานสัมมนาและการบรรยายภายในบริษัท"
                    referrerPolicy="no-referrer"
                    className="relative h-full w-full object-cover"
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-medium text-slate-700">
                  จัดการโฟลเดอร์ภาพเป็นตารางและมุมมองการ์ดในหน้าเดียว
                </span>
                <span>อัปโหลดและบันทึก Log อัตโนมัติ</span>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white text-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => {
            setOwnerFilter('all');
            handleBackToAlbums();
            setIsMobileSidebarOpen(false);
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 transition-colors hover:text-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          บันทึกภาพ
        </button>

        <button
          type="button"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-label="ปิดเมนูด้านข้าง"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav
        aria-label="เมนูคลังภาพ"
        className="flex-1 space-y-6 overflow-y-auto px-3 py-5"
      >
        <div className="space-y-1">
          <p className="px-3 pb-1.5 text-[11px] font-semibold text-slate-400">
            คลังเก็บไฟล์ภาพ
          </p>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setOwnerFilter('all');
              handleBackToAlbums();
              setIsMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
              !selectedAlbum && !isEditingWorkspace && ownerFilter === 'all'
                ? 'bg-blue-50 font-semibold text-[#1E40AF]'
                : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              โฟลเดอร์ทั้งหมด
            </span>
            <span className="text-xs tabular-nums text-slate-500">
              {albums.length}
            </span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setOwnerFilter('mine');
              handleBackToAlbums();
              setIsMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
              !selectedAlbum && !isEditingWorkspace && ownerFilter === 'mine'
                ? 'bg-blue-50 font-semibold text-[#1E40AF]'
                : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <FolderHeart className="h-4 w-4 shrink-0" aria-hidden="true" />
              โฟลเดอร์ของฉัน
            </span>
            <span className="text-xs tabular-nums text-slate-500">
              {albums.filter((a) => a.isOwner).length}
            </span>
          </button>

          {effectiveIsWorkspaceAdmin && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setIsEditingWorkspace(true);
                setIsMobileSidebarOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
                isEditingWorkspace
                  ? 'bg-blue-50 font-semibold text-[#1E40AF]'
                  : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Settings2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ตั้งค่าปลายทาง
            </button>
          )}

          {isAppsScriptMode && appsScriptUser?.role === 'admin' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setIsUserManagementOpen(true);
                setIsMobileSidebarOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
            >
              <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
              จัดการผู้ใช้งาน
            </button>
          )}
        </div>

        {hasWorkspaceTarget && (
          <div className="space-y-1 border-t border-slate-200 pt-4">
            <p className="px-3 pb-1.5 text-[11px] font-semibold text-slate-400">
              ระบบปลายทางที่เชื่อมต่อ
            </p>

            <a
              href={`https://drive.google.com/drive/folders/${encodeURIComponent(
                workspaceConfig.driveFolderId
              )}`}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <span className="flex items-center gap-2.5 truncate">
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                เปิด Google Drive หลัก
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            </a>

            <a
              href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
                workspaceConfig.logSheetId
              )}/edit`}
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <span className="flex items-center gap-2.5 truncate">
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                เปิด Google Sheet Log
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            </a>
          </div>
        )}
      </nav>

      <div className="border-t border-slate-200 p-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {user.displayName}
          </p>
          <p className="truncate text-xs text-slate-500">{user.emailAddress}</p>
        </div>

        <div className="mt-3 space-y-2">
          <PWAInstallButton variant="sidebar" />

          <button
            type="button"
            disabled={isBusy}
            onClick={handleLogout}
            aria-label="ออกจากระบบ"
            className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            ออกจากระบบ
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="workspace-canvas flex min-h-screen text-slate-900">
      {/* แถบเมนูด้านข้างบนเดสก์ท็อป */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* ลิ้นชักเมนูด้านข้างบนมือถือ */}
      {isMobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="เมนูหลัก"
        >
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
          <div className="relative z-10 w-64 border-r border-slate-200 bg-white shadow-xl">
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* แถบด้านบนของ Workspace พร้อม Breadcrumb */}
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(true)}
                aria-label="เปิดเมนูคลังภาพ"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>

              <nav
                aria-label="ตำแหน่งหน้าปัจจุบัน"
                className="flex min-w-0 items-center gap-1.5 overflow-x-auto text-sm"
              >
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleBackToAlbums}
                  className="font-medium text-slate-500 transition-colors hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] whitespace-nowrap shrink-0"
                >
                  คลังบันทึกภาพ
                </button>
                {isEditingWorkspace ? (
                  <>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold text-slate-900">
                      ตั้งค่าปลายทาง
                    </span>
                  </>
                ) : folderStack.length > 0 ? (
                  folderStack.map((folder, idx) => {
                    const isLast = idx === folderStack.length - 1;
                    return (
                      <span
                        key={folder.id}
                        className="flex min-w-0 items-center gap-1.5"
                      >
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        {isLast ? (
                          <span className="max-w-44 truncate font-semibold text-slate-900 sm:max-w-60">
                            {folder.name}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleNavigateToDepth(idx)}
                            className="max-w-32 truncate font-medium text-slate-500 transition-colors hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] sm:max-w-44"
                          >
                            {folder.name}
                          </button>
                        )}
                      </span>
                    );
                  })
                ) : (
                  <>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold text-slate-900">
                      {ownerFilter === 'mine'
                        ? 'โฟลเดอร์ของฉัน'
                        : 'โฟลเดอร์ทั้งหมด'}
                    </span>
                  </>
                )}
              </nav>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={isBusy || !hasWorkspaceTarget}
                onClick={() => {
                  setUploadTargetAlbum(null);
                  setIsUploadOpen(true);
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#1E40AF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                สร้างโฟลเดอร์และบันทึกภาพ
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {isBusy && (
            <div
              role="status"
              aria-live="polite"
              className="mb-6 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
            >
              <RefreshCw className="h-4 w-4 animate-spin text-[#1E40AF]" aria-hidden="true" />
              <span>
                {isLoadingWorkspaceConfig
                  ? 'กำลังเชื่อมต่อการตั้งค่าโฟลเดอร์กลางของบริษัท...'
                  : isMutating
                  ? mutationType === 'rename'
                    ? 'กำลังบันทึกชื่อโฟลเดอร์ใหม่และบันทึก Log...'
                    : mutationType === 'create_folder'
                    ? 'กำลังสร้างโฟลเดอร์ย่อยและบันทึก Log...'
                    : 'กำลังดำเนินการย้ายรายการไปถังขยะและบันทึก Log...'
                  : isLoadingPhotos
                  ? 'กำลังโหลดข้อมูลในโฟลเดอร์...'
                  : 'กำลังโหลดรายการโฟลเดอร์...'}
              </span>
            </div>
          )}

          {isTokenExpired && (
            <div
              role="alert"
              className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  สิทธิ์การเชื่อมต่อ Google Drive หมดอายุแล้ว กรุณากดปุ่มต่ออายุสิทธิ์เพื่อโหลดและบันทึกภาพต่อ
                </span>
              </div>
              <button
                type="button"
                disabled={isAuthenticating}
                onClick={handleReconnectGoogle}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-amber-800 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isAuthenticating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {isAuthenticating ? 'กำลังต่ออายุสิทธิ์...' : 'ต่ออายุสิทธิ์ Google Drive'}
              </button>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>{statusMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-xs font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                ปิด
              </button>
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{errorBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="shrink-0 text-xs font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
              >
                ปิด
              </button>
            </div>
          )}

          {isLoadingWorkspaceConfig ? (
            <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
              <RefreshCw
                className="mx-auto h-7 w-7 animate-spin text-[#1E40AF]"
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-slate-900">
                กำลังโหลดการตั้งค่าโฟลเดอร์กลางจากระบบ...
              </p>
            </div>
          ) : !hasWorkspaceTarget || isEditingWorkspace ? (
            effectiveIsWorkspaceAdmin ? (
              <WorkspaceSetup
                initialFolderId={workspaceConfig.driveFolderId}
                initialSheetId={workspaceConfig.logSheetId}
                initialCompanyDomain={workspaceConfig.companyDomain}
                ensureInteractiveToken={ensureInteractiveToken}
                isAppsScriptMode={isAppsScriptMode}
                onSaveConfig={handleSaveWorkspaceTarget}
                onCancel={
                  hasWorkspaceTarget
                    ? () => setIsEditingWorkspace(false)
                    : undefined
                }
              />
            ) : (
              <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-blue-50 text-[#1E40AF]">
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="mt-4 font-display text-lg font-semibold text-slate-900">
                  ผู้ดูแลระบบยังไม่ได้ตั้งค่าโฟลเดอร์กลาง
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  กรุณาแจ้งผู้ดูแลระบบ (it.support@practicum.co.th) ให้เข้าสู่ระบบเพื่อกำหนดโฟลเดอร์ Google Drive และชีต Log ครั้งแรก เมื่อตั้งค่าแล้วคุณจะสามารถกดรีเฟรชและเข้าดูโฟลเดอร์ทั้งหมดได้ทันที
                </p>
                <div className="mt-6">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={syncWorkspaceConfigFromCloud}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1E40AF] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:opacity-50"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    ตรวจสอบการตั้งค่าอีกครั้ง
                  </button>
                </div>
              </div>
            )
          ) : selectedAlbum ? (
            <AlbumView
              album={selectedAlbum}
              parentFolderName={parentFolder?.name ?? null}
              subfolders={subfolders}
              photos={photos}
              isLoading={isLoadingPhotos}
              isBusy={isBusy}
              getValidToken={getValidToken}
              loadPhotoBlobUrl={isAppsScriptMode ? loadPhotoBlobUrl : undefined}
              onBack={handleNavigateUp}
              onOpenSubfolder={handleOpenSubfolder}
              onCreateSubfolder={() => setCreateSubfolderParent(selectedAlbum)}
              onOpenPhoto={(photo) => setActiveViewerPhoto(photo)}
              onRequestDeletePhoto={(photo) =>
                setDeleteTarget({
                  type: 'photo',
                  photo,
                  albumName: selectedAlbum.name,
                })
              }
              onRequestRenameAlbum={(album) => setRenameTarget(album)}
              onRequestDeleteAlbum={(album) =>
                setDeleteTarget({ type: 'album', album })
              }
              onAddPhotosToAlbum={() => {
                setUploadTargetAlbum(selectedAlbum);
                setIsUploadOpen(true);
              }}
              onTokenExpired={handleAuthExpired}
            />
          ) : (
            <section aria-labelledby="shelf-heading">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1
                    id="shelf-heading"
                    className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl"
                  >
                    โฟลเดอร์บันทึกภาพ
                  </h1>
                  <p className="mt-1 text-sm text-slate-500">
                    เรียงตามโฟลเดอร์ที่สร้างล่าสุด · กดที่แถวหรือการ์ดเพื่อเปิดดูและบันทึกภาพทั้งหมด
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={loadAlbums}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  รีเฟรชรายการโฟลเดอร์
                </button>
              </div>

              <AlbumList
                albums={albums}
                isLoading={isLoadingAlbums}
                isBusy={isBusy}
                getValidToken={getValidToken}
                loadAlbumCoverBlobUrl={
                  isAppsScriptMode ? loadAlbumCoverBlobUrl : undefined
                }
                loadPhotoBlobUrl={isAppsScriptMode ? loadPhotoBlobUrl : undefined}
                onDeepSearch={handleDeepSearch}
                onSelectFolderPath={handleOpenFolderPath}
                onOpenSearchedPhoto={handleOpenSearchedPhoto}
                onRequestDeletePhoto={(photo) =>
                  setDeleteTarget({
                    type: 'photo',
                    photo,
                    albumName: photo.folderName,
                  })
                }
                ownerFilter={ownerFilter}
                onOwnerFilterChange={setOwnerFilter}
                onSelectAlbum={handleSelectAlbum}
                onRequestRenameAlbum={(album) => setRenameTarget(album)}
                onRequestDeleteAlbum={(album) =>
                  setDeleteTarget({ type: 'album', album })
                }
                onOpenUpload={() => {
                  setUploadTargetAlbum(null);
                  setIsUploadOpen(true);
                }}
                onTokenExpired={handleAuthExpired}
              />
            </section>
          )}
        </main>
      </div>

      <Viewer
        photos={viewerPhotosOverride ?? photos}
        activePhoto={activeViewerPhoto}
        getValidToken={getValidToken}
        loadPhotoBlobUrl={isAppsScriptMode ? loadPhotoBlobUrl : undefined}
        isBusy={isBusy}
        onClose={() => {
          setActiveViewerPhoto(null);
          setViewerPhotosOverride(null);
        }}
        onChangePhoto={(photo) => setActiveViewerPhoto(photo)}
        onRequestDelete={(photo) => {
          const matchedFromSearch = viewerPhotosOverride?.find(
            (item) => item.id === photo.id
          );
          const albumName = matchedFromSearch?.folderName ?? selectedAlbum?.name;
          if (!albumName) return;
          setDeleteTarget({
            type: 'photo',
            photo,
            albumName,
          });
        }}
        onTokenExpired={handleAuthExpired}
      />

      <UploadModal
        isOpen={isUploadOpen}
        targetAlbum={uploadTargetAlbum}
        user={user}
        env={workspaceConfig}
        getValidToken={getValidToken}
        ensureInteractiveToken={ensureInteractiveToken}
        isAppsScriptMode={isAppsScriptMode}
        onTokenExpired={handleAuthExpired}
        onClose={() => {
          setIsUploadOpen(false);
          setUploadTargetAlbum(null);
        }}
        onUploadComplete={handleUploadComplete}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title={
          deleteTarget?.type === 'album'
            ? 'ยืนยันการย้ายโฟลเดอร์ไปถังขยะ'
            : 'ยืนยันการย้ายรูปภาพไปถังขยะ'
        }
        description={
          deleteTarget?.type === 'album'
            ? `คุณต้องการย้ายโฟลเดอร์ "${deleteTarget.album.name}" พร้อมรูปภาพภายในไปยังถังขยะของ Google Drive ใช่หรือไม่? (ไม่ลบถาวร สามารถกู้คืนจากถังขยะของ Drive ได้)`
            : deleteTarget?.type === 'photo'
            ? `คุณต้องการย้ายรูปภาพ "${deleteTarget.photo.name}" ไปยังถังขยะของ Google Drive ใช่หรือไม่?`
            : ''
        }
        confirmLabel="ย้ายไปถังขยะ"
        isBusy={isMutating}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isMutating) setDeleteTarget(null);
        }}
      />

      <RenameAlbumModal
        album={renameTarget}
        isBusy={isMutating}
        onConfirm={handleConfirmRename}
        onCancel={() => {
          if (!isMutating) setRenameTarget(null);
        }}
      />

      <CreateSubfolderModal
        parentAlbum={createSubfolderParent}
        isBusy={isMutating}
        onConfirm={handleConfirmCreateSubfolder}
        onCancel={() => {
          if (!isMutating) setCreateSubfolderParent(null);
        }}
      />

      {isAppsScriptMode && appsScriptUser?.role === 'admin' && (
        <UserManagementModal
          isOpen={isUserManagementOpen}
          currentUsername={appsScriptUser.emailAddress}
          onClose={() => setIsUserManagementOpen(false)}
          onTokenExpired={handleAuthExpired}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PhotoArchiveApp />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
