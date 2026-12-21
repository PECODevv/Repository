import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

const WORKSPACE_CONFIG_PATH = 'workspaceConfig/default';
const BOOTSTRAP_ADMIN_EMAIL = 'it.support@practicum.co.th';

const RESOURCE_ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
const DOMAIN_PATTERN = /^(|[a-z0-9][a-z0-9.-]+\.[a-z]{2,})$/;

export interface CentralWorkspaceConfig {
  driveFolderId: string;
  logSheetId: string;
  companyDomain: string;
  configuredByName: string;
}

export async function checkIsWorkspaceAdmin(): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) return false;

  if (
    currentUser.email?.trim().toLowerCase() ===
    BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
  ) {
    return true;
  }

  const adminDocPath = `admins/${currentUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', currentUser.uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, adminDocPath);
  }
}

export async function loadCentralWorkspaceConfig(): Promise<CentralWorkspaceConfig | null> {
  if (!auth.currentUser) return null;

  try {
    const snap = await getDoc(doc(db, 'workspaceConfig', 'default'));
    if (!snap.exists()) {
      return null;
    }

    const data = snap.data();
    return {
      driveFolderId:
        typeof data.driveFolderId === 'string' ? data.driveFolderId : '',
      logSheetId: typeof data.logSheetId === 'string' ? data.logSheetId : '',
      companyDomain:
        typeof data.companyDomain === 'string' ? data.companyDomain : '',
      configuredByName:
        typeof data.configuredByName === 'string' ? data.configuredByName : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, WORKSPACE_CONFIG_PATH);
  }
}

export async function saveCentralWorkspaceConfig(input: {
  driveFolderId: string;
  logSheetId: string;
  companyDomain: string;
}): Promise<CentralWorkspaceConfig> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('กรุณาเข้าสู่ระบบก่อนบันทึกการตั้งค่าบริษัท');
  }

  const driveFolderId = input.driveFolderId.trim();
  const logSheetId = input.logSheetId.trim();
  const companyDomain = input.companyDomain
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const configuredByName = (
    currentUser.displayName?.trim() ||
    currentUser.email?.split('@')[0] ||
    'ผู้ดูแลระบบ'
  ).slice(0, 150);

  // ตรวจสอบความถูกต้องของข้อมูลให้สอดคล้องกับ firebase-blueprint.json ก่อนเขียน
  if (
    driveFolderId.length < 10 ||
    driveFolderId.length > 200 ||
    !RESOURCE_ID_PATTERN.test(driveFolderId)
  ) {
    throw new Error(
      'รหัสโฟลเดอร์ Google Drive (Folder ID) ไม่ถูกต้อง กรุณาตรวจสอบรหัสหรือลิงก์อีกครั้ง'
    );
  }
  if (
    logSheetId.length < 10 ||
    logSheetId.length > 200 ||
    !RESOURCE_ID_PATTERN.test(logSheetId)
  ) {
    throw new Error(
      'รหัส Google Sheet สำหรับ Log (Spreadsheet ID) ไม่ถูกต้อง กรุณาตรวจสอบรหัสหรือลิงก์อีกครั้ง'
    );
  }
  if (companyDomain.length > 128 || !DOMAIN_PATTERN.test(companyDomain)) {
    throw new Error(
      'รูปแบบโดเมนอีเมลบริษัทไม่ถูกต้อง (ตัวอย่างที่ถูกต้อง: practicum.co.th หรือเว้นว่างไว้)'
    );
  }

  const configRef = doc(db, 'workspaceConfig', 'default');
  let existsAlready = false;

  try {
    const existingSnap = await getDoc(configRef);
    existsAlready = existingSnap.exists();
  } catch (error) {
    // หากเอกสารยังไม่มีอยู่และกฎ allow get อ้างอิง existing() อาจเกิด permission-denied ในบางจังหวะ
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (!msg.includes('permission')) {
      handleFirestoreError(error, OperationType.GET, WORKSPACE_CONFIG_PATH);
    }
    existsAlready = false;
  }

  try {
    if (existsAlready) {
      await updateDoc(configRef, {
        driveFolderId,
        logSheetId,
        companyDomain,
        configuredByUid: currentUser.uid,
        configuredByName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(configRef, {
        driveFolderId,
        logSheetId,
        companyDomain,
        configuredByUid: currentUser.uid,
        configuredByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsAlready ? OperationType.UPDATE : OperationType.CREATE,
      WORKSPACE_CONFIG_PATH
    );
  }

  return {
    driveFolderId,
    logSheetId,
    companyDomain,
    configuredByName,
  };
}
