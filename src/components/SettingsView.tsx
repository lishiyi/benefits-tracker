import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  HelpCircle,
  Loader2,
  LogIn,
  LogOut,
  PlusCircle,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  applyAppUpdate,
  checkForAppUpdate,
  getAppUpdateState,
  subscribeAppUpdateState,
  type AppUpdateState,
} from '../pwa/registerSw';
import {
  buildBackupFilename,
  serializeAppDataForBackup,
  summarizeAppData,
  validateAppDataBackup,
  type AppDataSummary,
} from '../storage/backupValidator';
import type { StorageLike } from '../storage/localStore';
import { useAppStore } from '../store/useAppStore';
import {
  GIST_CONFIG_STORAGE_KEY,
  GIST_DATA_FILENAME,
  clearGistConfig,
  createPrivateGist,
  loadGistConfig,
  patchGistConfig,
  pullFromGist,
  pushToGist,
  type GistSyncConfig,
} from '../sync/gistSync';
import {
  GOOGLE_DRIVE_CONFIG_STORAGE_KEY,
  GOOGLE_DRIVE_DATA_FILENAME,
  getEnvGoogleClientId,
  getGoogleAccessToken,
  getGoogleDriveRuntimeSnapshot,
  isGoogleTokenValid,
  loadGoogleDriveConfig,
  patchGoogleDriveConfig,
  pullFromGoogleDrive,
  pushToGoogleDrive,
  requestGoogleAccessToken,
  resetGoogleAutoSyncState,
  resolveGoogleClientId,
  revokeGoogleAccessToken,
  subscribeGoogleDriveRuntime,
  type GoogleDriveRuntimeSnapshot,
  type GoogleDriveSyncConfig,
} from '../sync/googleDriveSync';
import {
  buildLocalChangedDuringPullConflict,
  computeAppDataContentHash,
  getActiveSyncOperation,
  subscribeSyncLock,
  type SyncActionDirection,
  type SyncConflictEvaluation,
  type SyncOperationKind,
} from '../sync/syncCommon';
import {
  applyCrossProviderPullGuard,
  resetSyncBaselinesForLocalReset,
} from '../sync/syncCoordinator';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import { exportTextFile } from '../utils/fileExport';
import { formatTimestamp } from '../utils/formatters';
import { BackupImportModal } from './BackupImportModal';
import { ConfirmDialog } from './ConfirmDialog';
import { IcsExportPanel } from './IcsExportModal';
import { SyncConflictModal } from './SyncConflictModal';

interface PendingImportState {
  data: AppData;
  summary: AppDataSummary;
  sourceLabel: string;
  migrated: boolean;
}

type SyncProviderTab = 'gdrive' | 'gist';

interface PendingConflictState {
  provider: SyncProviderTab;
  conflict: SyncConflictEvaluation;
  remoteData: AppData;
  fileId?: string;
  htmlUrl?: string;
}

interface StatusBanner {
  tone: 'success' | 'info' | 'error';
  message: string;
}

function getInitialSyncProvider(
  gist: GistSyncConfig,
  gdrive: GoogleDriveSyncConfig,
): SyncProviderTab {
  const hasGistConfigured = gist.token.trim().length > 0 || gist.gistId.trim().length > 0;
  const hasGdriveActivity =
    isGoogleTokenValid() || gdrive.fileId.trim().length > 0 || Boolean(gdrive.lastSyncedAt);
  if (hasGistConfigured && !hasGdriveActivity) {
    return 'gist';
  }
  return 'gdrive';
}

function getSyncDirectionLabel(
  direction?: SyncActionDirection,
  provider: SyncProviderTab = 'gist',
): string {
  switch (direction) {
    case 'pull':
      return '云端拉取';
    case 'push':
      return provider === 'gdrive' ? '云端上传' : '本地推送';
    case 'create':
      return provider === 'gdrive' ? '首次上传' : '创建私有 Gist';
    default:
      return '同步';
  }
}

export function applyBackupImportWithSyncGuard(
  importedData: AppData,
  replaceAppDataFn: (payload: AppData) => void,
  storage?: StorageLike | null,
): { disabledDriveAutoSync: boolean } {
  // Disable Google Drive auto-sync and clear Drive + Gist baselines BEFORE applying imported JSON
  // so older backups can never auto-upload 2.5s later and silently overwrite newer cloud data.
  const guardResult = resetSyncBaselinesForLocalReset(storage);
  replaceAppDataFn(importedData);
  return guardResult;
}

export function SettingsView() {
  const { data, isDemoDataLoaded, replaceAppData, loadDemoData, clearAllData, syncPresetBenefits } =
    useAppStore();
  const latestDataRef = useRef(data);
  latestDataRef.current = data;
  const currentSummary = useMemo(() => summarizeAppData(data), [data]);

  // --- Cloud Sync provider state (strictly isolated from AppData) ---
  const [gistConfig, setGistConfig] = useState<GistSyncConfig>(() => loadGistConfig());
  const [gdriveConfig, setGdriveConfig] = useState<GoogleDriveSyncConfig>(() =>
    loadGoogleDriveConfig(),
  );
  const [gdriveRuntime, setGdriveRuntime] = useState<GoogleDriveRuntimeSnapshot>(() =>
    getGoogleDriveRuntimeSnapshot(),
  );
  const [activeSyncOp, setActiveSyncOp] = useState<SyncOperationKind | null>(() =>
    getActiveSyncOperation(),
  );
  const [activeProvider, setActiveProvider] = useState<SyncProviderTab>(() =>
    getInitialSyncProvider(loadGistConfig(), loadGoogleDriveConfig()),
  );

  // Google Drive UI state
  const envGoogleClientId = useMemo(() => getEnvGoogleClientId(), []);
  const [showGdriveAdvanced, setShowGdriveAdvanced] = useState<boolean>(
    () => !getEnvGoogleClientId(),
  );
  const [gdriveBusy, setGdriveBusy] = useState<'connect' | 'pull' | 'push' | 'disconnect' | null>(
    null,
  );
  const [gdriveBanner, setGdriveBanner] = useState<StatusBanner | null>(null);

  // GitHub Gist UI state
  const [showToken, setShowToken] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [syncBusy, setSyncBusy] = useState<'create' | 'pull' | 'push' | 'resolve' | null>(null);
  const [syncBanner, setSyncBanner] = useState<StatusBanner | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null);

  const isAnySyncLocked = activeSyncOp !== null;

  useEffect(() => {
    return subscribeGoogleDriveRuntime((snapshot) => {
      setGdriveRuntime(snapshot);
      setGdriveConfig(loadGoogleDriveConfig());
      setGistConfig(loadGistConfig());
    });
  }, []);

  useEffect(() => {
    return subscribeSyncLock((op) => {
      setActiveSyncOp(op);
    });
  }, []);

  // --- Local JSON Backup & Restore state ---
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteJson, setPasteJson] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [backupBanner, setBackupBanner] = useState<StatusBanner | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImportState | null>(null);

  // --- Reset / Clear confirmation ---
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // --- PWA App Version & Auto-Update state ---
  const [updateState, setUpdateState] = useState<AppUpdateState>(getAppUpdateState);
  const [presetSyncMessage, setPresetSyncMessage] = useState<string | null>(null);
  useEffect(() => {
    return subscribeAppUpdateState(setUpdateState);
  }, []);

  const handleTokenChange = (value: string) => {
    const saved = patchGistConfig({ token: value });
    setGistConfig({ ...saved, token: value });
    if (syncBanner) setSyncBanner(null);
  };

  const handleGistIdChange = (value: string) => {
    const current = loadGistConfig();
    const gistIdChanged = value.trim() !== current.gistId.trim();
    const saved = patchGistConfig({
      gistId: value,
      ...(gistIdChanged ? { lastSyncedHash: undefined } : {}),
    });
    setGistConfig({ ...saved, gistId: value });
    if (syncBanner) setSyncBanner(null);
  };

  const handleClearGistCredentials = () => {
    clearGistConfig();
    setGistConfig({ token: '', gistId: '' });
    setSyncBanner({ tone: 'info', message: '已清除本机保存的 GitHub Token 与 Gist ID。' });
  };

  const handleCreatePrivateGist = async () => {
    const latestGist = loadGistConfig();
    const token = gistConfig.token.trim() || latestGist.token.trim();
    if (!token) {
      setSyncBanner({ tone: 'error', message: '请先填写 GitHub Personal Access Token（仅需 gist 权限）。' });
      return;
    }
    setSyncBusy('create');
    setSyncBanner(null);
    const result = await createPrivateGist(token, latestDataRef.current);
    setSyncBusy(null);

    if (!result.ok) {
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }

    const updatedConfig = patchGistConfig({
      token,
      gistId: result.gistId,
      lastSyncedAt: result.syncedAt,
      lastSyncedDirection: 'create',
      lastSyncedHash: result.contentHash,
    });
    setGistConfig(updatedConfig);
    setSyncBanner({
      tone: 'success',
      message: `已自动创建私有 Gist（${result.gistId}）并上传当前数据，已在本地保存 Gist ID。`,
    });
  };

  const handlePull = async () => {
    const latestGist = loadGistConfig();
    const initialLocal = latestDataRef.current;
    const initialLocalHash = computeAppDataContentHash(initialLocal);

    setSyncBusy('pull');
    setSyncBanner(null);
    const result = await pullFromGist(latestGist, initialLocal, {
      getLatestLocalData: () => latestDataRef.current,
    });
    setSyncBusy(null);

    if (result.status === 'error') {
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }
    if (result.status === 'conflict') {
      setPendingConflict({
        provider: 'gist',
        conflict: result.conflict,
        remoteData: result.remoteData,
        htmlUrl: result.htmlUrl,
      });
      return;
    }

    if (result.status === 'in-sync') {
      setGistConfig(loadGistConfig());
      setSyncBanner({
        tone: 'info',
        message: '本地与云端数据已完全一致，无需更新。',
      });
      return;
    }

    // Final guard right before replacing local state: abort if local data changed during pull.
    const currentLocal = latestDataRef.current;
    const currentLocalHash = computeAppDataContentHash(currentLocal);
    if (currentLocalHash !== initialLocalHash && currentLocalHash !== result.contentHash) {
      setPendingConflict({
        provider: 'gist',
        conflict: buildLocalChangedDuringPullConflict(
          currentLocal,
          result.data,
          latestGist.lastSyncedHash,
        ),
        remoteData: result.data,
        htmlUrl: result.htmlUrl,
      });
      return;
    }

    const { disabledDriveAutoSync } = applyCrossProviderPullGuard('gist');
    replaceAppData(result.data);
    setGistConfig(loadGistConfig());
    setGdriveConfig(loadGoogleDriveConfig());
    setSyncBanner({
      tone: 'success',
      message: disabledDriveAutoSync
        ? `已从云端拉取最新数据（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券），并已自动关闭 Google Drive 自动上传以防互覆。`
        : `已从云端拉取最新数据（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
    });
  };

  const handlePush = async () => {
    const latestGist = loadGistConfig();
    setSyncBusy('push');
    setSyncBanner(null);
    const result = await pushToGist(latestGist, latestDataRef.current);
    setSyncBusy(null);

    if (result.status === 'error') {
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }
    if (result.status === 'conflict') {
      setPendingConflict({
        provider: 'gist',
        conflict: result.conflict,
        remoteData: result.remoteData,
        htmlUrl: result.htmlUrl,
      });
      return;
    }

    setGistConfig(loadGistConfig());
    setSyncBanner({
      tone: result.status === 'in-sync' ? 'info' : 'success',
      message:
        result.status === 'in-sync'
          ? '本地与云端数据已完全一致，无需推送。'
          : `已安全推送至私有 Gist（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
    });
  };

  // --- Google Drive AppData Sync handlers ---
  const effectiveGoogleClientId = resolveGoogleClientId(gdriveConfig, envGoogleClientId);

  const handleCustomClientIdChange = (value: string) => {
    const saved = patchGoogleDriveConfig({ customClientId: value });
    setGdriveConfig({ ...saved, customClientId: value });
    if (gdriveBanner) setGdriveBanner(null);
  };

  const handleToggleAutoSync = () => {
    const current = loadGoogleDriveConfig();
    const nextAutoSync = !current.autoSync;
    const saved = patchGoogleDriveConfig({ autoSync: nextAutoSync });
    setGdriveConfig(saved);
    resetGoogleAutoSyncState();
    setGdriveBanner({
      tone: 'info',
      message: nextAutoSync
        ? '已开启数据变更后自动上传（防抖 2.5 秒，仅在已连接状态下生效）。'
        : '已关闭自动上传，之后需手动点击「上传到云端」。',
    });
  };

  const handleGoogleConnect = async () => {
    if (!effectiveGoogleClientId) {
      setShowGdriveAdvanced(true);
      setGdriveBanner({
        tone: 'error',
        message:
          '尚未配置 Google OAuth Client ID，请先在下方填写你的 Web Client ID（或在构建环境变量中配置 VITE_GOOGLE_CLIENT_ID）。',
      });
      return;
    }

    setGdriveBusy('connect');
    setGdriveBanner(null);
    const result = await requestGoogleAccessToken(effectiveGoogleClientId, { prompt: 'consent' });
    setGdriveBusy(null);

    if (!result.ok) {
      setGdriveBanner({ tone: 'error', message: result.error });
      return;
    }

    setGdriveBanner({
      tone: 'success',
      message: '已连接 Google 账号（仅授权隐藏的 appDataFolder 空间，令牌仅暂存于内存中）。',
    });
  };

  const handleGoogleDisconnect = async () => {
    setGdriveBusy('disconnect');
    setGdriveBanner(null);
    await revokeGoogleAccessToken();
    setGdriveBusy(null);
    setGdriveBanner({
      tone: 'info',
      message: '已断开 Google 连接并清除内存中的访问令牌（云端文件与本地数据不受影响）。',
    });
  };

  const handleGooglePush = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setGdriveBanner({
        tone: 'error',
        message: 'Google 授权已过期或未连接，请先点击「连接 Google 账号」。',
      });
      return;
    }

    const latestConfig = loadGoogleDriveConfig();
    setGdriveBusy('push');
    setGdriveBanner(null);
    const result = await pushToGoogleDrive(token, latestConfig, latestDataRef.current);
    setGdriveBusy(null);

    if (result.status === 'auth-expired' || result.status === 'error') {
      setGdriveBanner({ tone: 'error', message: result.error });
      return;
    }

    if (result.status === 'conflict') {
      setPendingConflict({
        provider: 'gdrive',
        conflict: result.conflict,
        remoteData: result.remoteData,
        fileId: result.fileId,
      });
      return;
    }

    resetGoogleAutoSyncState();
    setGdriveBanner({
      tone: result.status === 'in-sync' ? 'info' : 'success',
      message:
        result.status === 'in-sync'
          ? '本地与 Google Drive 云端数据已完全一致，无需上传。'
          : result.created
            ? `已首次在 Google Drive 应用专属空间创建 ${GOOGLE_DRIVE_DATA_FILENAME} 并上传（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`
            : `已安全上传至 Google Drive（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
    });
  };

  const handleGooglePull = async () => {
    const token = getGoogleAccessToken();
    if (!token) {
      setGdriveBanner({
        tone: 'error',
        message: 'Google 授权已过期或未连接，请先点击「连接 Google 账号」。',
      });
      return;
    }

    const latestConfig = loadGoogleDriveConfig();
    const initialLocal = latestDataRef.current;
    const initialLocalHash = computeAppDataContentHash(initialLocal);

    setGdriveBusy('pull');
    setGdriveBanner(null);
    const result = await pullFromGoogleDrive(token, latestConfig, initialLocal, {
      getLatestLocalData: () => latestDataRef.current,
    });
    setGdriveBusy(null);

    if (result.status === 'auth-expired' || result.status === 'error') {
      setGdriveBanner({ tone: 'error', message: result.error });
      return;
    }

    if (result.status === 'conflict') {
      setPendingConflict({
        provider: 'gdrive',
        conflict: result.conflict,
        remoteData: result.remoteData,
        fileId: result.fileId,
      });
      return;
    }

    if (result.status === 'in-sync') {
      resetGoogleAutoSyncState();
      setGdriveBanner({
        tone: 'info',
        message: '本地与 Google Drive 云端数据已完全一致，无需更新。',
      });
      return;
    }

    // Final guard right before replacing local state: abort if local data changed during pull.
    const currentLocal = latestDataRef.current;
    const currentLocalHash = computeAppDataContentHash(currentLocal);
    if (currentLocalHash !== initialLocalHash && currentLocalHash !== result.contentHash) {
      setPendingConflict({
        provider: 'gdrive',
        conflict: buildLocalChangedDuringPullConflict(
          currentLocal,
          result.data,
          latestConfig.lastSyncedHash,
        ),
        remoteData: result.data,
        fileId: result.fileId,
      });
      return;
    }

    applyCrossProviderPullGuard('gdrive');
    replaceAppData(result.data);
    setGistConfig(loadGistConfig());
    resetGoogleAutoSyncState();
    setGdriveBanner({
      tone: 'success',
      message: `已从 Google Drive 拉取最新数据（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
    });
  };

  const handleResolveUseRemote = () => {
    if (!pendingConflict) return;
    const syncedAt = new Date().toISOString();
    const remoteSummary = summarizeAppData(pendingConflict.remoteData);
    const remoteHash = computeAppDataContentHash(pendingConflict.remoteData);

    if (pendingConflict.provider === 'gdrive') {
      applyCrossProviderPullGuard('gdrive');
      replaceAppData(pendingConflict.remoteData);
      const updatedDrive = patchGoogleDriveConfig({
        ...(pendingConflict.fileId ? { fileId: pendingConflict.fileId } : {}),
        lastSyncedAt: syncedAt,
        lastSyncedDirection: 'pull',
        lastSyncedHash: remoteHash,
      });
      setGdriveConfig(updatedDrive);
      setGistConfig(loadGistConfig());
      resetGoogleAutoSyncState();
      setPendingConflict(null);
      setGdriveBanner({
        tone: 'success',
        message: `已使用 Google Drive 云端数据覆盖本地（${remoteSummary.cardCount} 张卡、${remoteSummary.benefitCount} 条福利、${remoteSummary.voucherCount} 张卡券）。`,
      });
      return;
    }

    const { disabledDriveAutoSync } = applyCrossProviderPullGuard('gist');
    replaceAppData(pendingConflict.remoteData);
    const updatedGist = patchGistConfig({
      lastSyncedAt: syncedAt,
      lastSyncedDirection: 'pull',
      lastSyncedHash: remoteHash,
    });
    setGistConfig(updatedGist);
    setGdriveConfig(loadGoogleDriveConfig());
    setPendingConflict(null);
    setSyncBanner({
      tone: 'success',
      message: disabledDriveAutoSync
        ? `已使用云端数据覆盖本地（${remoteSummary.cardCount} 张卡、${remoteSummary.benefitCount} 条福利、${remoteSummary.voucherCount} 张卡券），并已自动关闭 Google Drive 自动上传以防互覆。`
        : `已使用云端数据覆盖本地（${remoteSummary.cardCount} 张卡、${remoteSummary.benefitCount} 条福利、${remoteSummary.voucherCount} 张卡券）。`,
    });
  };

  const handleResolveForcePushLocal = async () => {
    if (!pendingConflict) return;

    if (pendingConflict.provider === 'gdrive') {
      const token = getGoogleAccessToken();
      if (!token) {
        setPendingConflict(null);
        setGdriveBanner({
          tone: 'error',
          message: 'Google 授权已过期，请重新连接 Google 账号后再试。',
        });
        return;
      }

      const latestDrive = loadGoogleDriveConfig();
      setSyncBusy('resolve');
      const result = await pushToGoogleDrive(
        token,
        {
          ...latestDrive,
          ...(pendingConflict.fileId ? { fileId: pendingConflict.fileId } : {}),
        },
        latestDataRef.current,
        { force: true },
      );
      setSyncBusy(null);

      if (result.status === 'auth-expired' || result.status === 'error') {
        setPendingConflict(null);
        setGdriveBanner({ tone: 'error', message: result.error });
        return;
      }
      if (result.status === 'pushed' || result.status === 'in-sync') {
        resetGoogleAutoSyncState();
        setPendingConflict(null);
        setGdriveBanner({
          tone: 'success',
          message: `已使用本地数据强制覆盖 Google Drive 云端备份（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
        });
      }
      return;
    }

    const latestGist = loadGistConfig();
    setSyncBusy('resolve');
    const result = await pushToGist(latestGist, latestDataRef.current, { force: true });
    setSyncBusy(null);

    if (result.status === 'error') {
      setPendingConflict(null);
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }
    if (result.status === 'pushed' || result.status === 'in-sync') {
      setGistConfig(loadGistConfig());
      setPendingConflict(null);
      setSyncBanner({
        tone: 'success',
        message: `已使用本地数据强制覆盖云端 Gist（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
      });
    }
  };

  // --- Local JSON Export / Import ---
  const handleExportJson = async () => {
    const filename = buildBackupFilename(new Date());
    let content: string;
    try {
      content = serializeAppDataForBackup(data);
    } catch (err) {
      setBackupBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : '导出备份失败：当前数据未通过完整性自检。',
      });
      return;
    }
    const result = await exportTextFile({
      content,
      filename,
      mimeType: 'application/json;charset=utf-8',
      title: filename,
    });
    if (result.method === 'cancelled') {
      return;
    }
    setBackupBanner({
      tone: 'success',
      message:
        result.method === 'share'
          ? `已通过系统分享导出备份文件 ${filename}（不含任何同步 Token 或凭证）。`
          : `已导出备份文件 ${filename}（不含任何同步 Token 或凭证）。`,
    });
  };

  const validateAndPreviewImport = (rawJson: string, sourceLabel: string) => {
    setImportErrors([]);
    setBackupBanner(null);

    const result = validateAppDataBackup(rawJson);
    if (!result.ok) {
      setImportErrors(result.errors);
      return;
    }

    setPendingImport({
      data: result.data,
      summary: result.summary,
      sourceLabel,
      migrated: result.migrated,
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange.
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      validateAndPreviewImport(content, file.name);
    };
    reader.onerror = () => {
      setImportErrors(['读取本地文件失败，请重试或改用粘贴 JSON 文本。']);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    applyBackupImportWithSyncGuard(pendingImport.data, replaceAppData);
    setGdriveConfig(loadGoogleDriveConfig());
    setGistConfig(loadGistConfig());
    setBackupBanner({
      tone: 'success',
      message: `恢复成功！已导入 ${pendingImport.summary.cardCount} 张卡、${pendingImport.summary.benefitCount} 条福利、${pendingImport.summary.voucherCount} 张卡券。已暂停自动同步并重置同步基线，如需将导入数据同步至云端请手动点击上传。`,
    });
    setPasteJson('');
    setImportErrors([]);
    setPendingImport(null);
  };

  const trimmedGistId = gistConfig.gistId.trim();
  const hasToken = gistConfig.token.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Header & Local Data Snapshot */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
              设置与多端同步
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              本地存储 Schema v{CURRENT_SCHEMA_VERSION} · 最近修改：{formatTimestamp(data.lastModified)}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            纯前端本地优先
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">信用卡</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.cardCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">周期福利</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.benefitCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">核销记录</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.benefitRecordCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">一次性卡券</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.voucherCount}
            </p>
          </div>
        </div>
      </section>

      {/* Section 1: Cloud Sync (Google Drive AppData & GitHub Private Gist) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Cloud className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                云端同步
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                支持 Google Drive 私有应用空间与 GitHub Private Gist 双向同步，内置防冲突检测
              </p>
            </div>
          </div>

          {/* Segmented Provider Switcher */}
          <div
            role="tablist"
            aria-label="选择云端同步提供方"
            className="grid w-full grid-cols-2 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800/80 sm:w-auto sm:shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeProvider === 'gdrive'}
              onClick={() => setActiveProvider('gdrive')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                activeProvider === 'gdrive'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Google Drive
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeProvider === 'gist'}
              onClick={() => setActiveProvider('gist')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                activeProvider === 'gist'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              GitHub Gist
            </button>
          </div>
        </div>

        {activeProvider === 'gdrive' ? (
          <div className="mt-4 space-y-4">
            {/* Privacy & AppData isolation note */}
            <div className="flex items-start gap-2 rounded-xl border border-slate-200/90 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                数据仅保存在你个人 Google Drive 的隐藏应用专属空间（
                <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-slate-700">
                  appDataFolder
                </code>
                ），应用<strong>无法访问</strong>你的其他网盘文件。OAuth 访问令牌仅保存在当前页面内存中，绝不写入{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-slate-700">
                  {GOOGLE_DRIVE_CONFIG_STORAGE_KEY}
                </code>{' '}
                或导出文件。
              </p>
            </div>

            {/* Connection Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`h-2 w-2 rounded-full ${
                    gdriveRuntime.connected
                      ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.2)]'
                      : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-semibold text-slate-900 dark:text-white">
                  {gdriveRuntime.connected
                    ? '已连接 Google 账号'
                    : gdriveRuntime.authExpired ||
                        gdriveRuntime.autoSyncState.status === 'paused-auth-expired'
                      ? 'Google 授权已过期'
                      : '未连接 Google 账号'}
                </span>
              </div>

              {gdriveConfig.lastSyncedAt ? (
                <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  上次{getSyncDirectionLabel(gdriveConfig.lastSyncedDirection, 'gdrive')}：
                  {formatTimestamp(gdriveConfig.lastSyncedAt)}
                </span>
              ) : (
                <span className="text-[11px] text-slate-400 dark:text-slate-500">尚未同步</span>
              )}
            </div>

            {/* Auth / Sync Controls */}
            {!gdriveRuntime.connected ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={gdriveBusy !== null || syncBusy !== null}
                  onClick={() => void handleGoogleConnect()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:w-auto sm:text-sm"
                >
                  {gdriveBusy === 'connect' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  {gdriveBusy === 'connect'
                    ? '正在授权...'
                    : gdriveRuntime.authExpired ||
                        gdriveRuntime.autoSyncState.status === 'paused-auth-expired'
                      ? '重新连接 Google 账号'
                      : '连接 Google 账号'}
                </button>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {gdriveRuntime.authExpired ||
                  gdriveRuntime.autoSyncState.status === 'paused-auth-expired'
                    ? '短期内存令牌已过期，重新连接后即可恢复云端同步'
                    : '刷新页面后需重新点击授权以获取短期内存令牌'}
                </span>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={gdriveBusy !== null || syncBusy !== null || isAnySyncLocked}
                    onClick={() => void handleGooglePush()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:flex-none sm:text-sm"
                  >
                    {gdriveBusy === 'push' ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudUpload className="h-4 w-4" aria-hidden="true" />
                    )}
                    上传到云端
                  </button>

                  <button
                    type="button"
                    disabled={gdriveBusy !== null || syncBusy !== null || isAnySyncLocked}
                    onClick={() => void handleGooglePull()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:flex-none sm:text-sm"
                  >
                    {gdriveBusy === 'pull' ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudDownload className="h-4 w-4" aria-hidden="true" />
                    )}
                    从云端拉取
                  </button>

                  <button
                    type="button"
                    disabled={gdriveBusy !== null || syncBusy !== null || isAnySyncLocked}
                    onClick={() => void handleGoogleDisconnect()}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-45 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:ml-auto"
                  >
                    {gdriveBusy === 'disconnect' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    断开连接
                  </button>
                </div>

                {/* Auto-Sync Toggle */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 dark:text-white">
                      数据变更后自动上传（防抖）
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      编辑卡片、福利或卡券 2.5 秒后自动推送；遇冲突或授权失效时静默暂停
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={gdriveConfig.autoSync}
                    aria-label="数据变更后自动上传（防抖）"
                    onClick={handleToggleAutoSync}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      gdriveConfig.autoSync
                        ? 'bg-emerald-600 dark:bg-emerald-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        gdriveConfig.autoSync ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}

            {/* Background Auto-Sync Live Status Notice */}
            {gdriveRuntime.autoSyncState.status !== 'idle' && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  gdriveRuntime.autoSyncState.status === 'synced'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : gdriveRuntime.autoSyncState.status === 'syncing'
                      ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-300'
                      : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {gdriveRuntime.autoSyncState.status === 'syncing' ? (
                  <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : gdriveRuntime.autoSyncState.status === 'synced' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <p className="leading-relaxed">
                  {gdriveRuntime.autoSyncState.message}
                  {gdriveRuntime.autoSyncState.updatedAt && (
                    <span className="ml-1.5 opacity-75 tabular-nums">
                      （{formatTimestamp(gdriveRuntime.autoSyncState.updatedAt)}）
                    </span>
                  )}
                </p>
              </div>
            )}

            {/* Google Drive Action Status Banner */}
            {gdriveBanner && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  gdriveBanner.tone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : gdriveBanner.tone === 'error'
                      ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
                }`}
              >
                {gdriveBanner.tone === 'error' ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <p className="leading-relaxed">{gdriveBanner.message}</p>
              </div>
            )}

            {/* Advanced Settings / Optional Google OAuth Client ID */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowGdriveAdvanced((prev) => !prev)}
                aria-expanded={showGdriveAdvanced}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Settings2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  {envGoogleClientId
                    ? '高级设置（自定义 Google OAuth Client ID）'
                    : '配置 Google OAuth Client ID（本地调试 / 自行部署）'}
                </span>
                {showGdriveAdvanced ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {showGdriveAdvanced && (
                <div className="space-y-2 border-t border-slate-200/80 px-3.5 py-3 dark:border-slate-800">
                  <label
                    htmlFor="gdrive-client-id-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Google OAuth Client ID（可选，优先于环境变量{' '}
                    <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code>）
                  </label>
                  <input
                    id="gdrive-client-id-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={gdriveConfig.customClientId}
                    onChange={(e) => handleCustomClientIdChange(e.target.value)}
                    placeholder={
                      envGoogleClientId
                        ? '留空则使用默认部署配置的 Client ID'
                        : '1234567890-xxxxxxxx.apps.googleusercontent.com'
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                  />
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    在 Google Cloud Console 创建 Web 应用类型 OAuth 2.0 客户端 ID，启用 Google Drive API，并将当前站点来源添加到「已获授权的 JavaScript 来源」即可使用。
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4">
            {gistConfig.lastSyncedAt && (
              <div className="mb-3 flex justify-end">
                <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  上次{getSyncDirectionLabel(gistConfig.lastSyncedDirection, 'gist')}：
                  {formatTimestamp(gistConfig.lastSyncedAt)}
                </span>
              </div>
            )}

            {/* Credential isolation security note */}
            <div className="flex items-start gap-2 rounded-xl border border-slate-200/90 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <p className="leading-relaxed">
                通过私有 Gist（{GIST_DATA_FILENAME}）同步。Token 与 Gist ID 独立保存在本机浏览器的{' '}
                <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-slate-700">
                  {GIST_CONFIG_STORAGE_KEY}
                </code>{' '}
                中，<strong>绝不包含</strong>在导出的 JSON 备份或上传至 Gist 的数据文件里。
              </p>
            </div>

            {/* Form Fields */}
            <div className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="gist-token-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  GitHub Personal Access Token（仅需 <code className="font-mono">gist</code> 权限）
                </label>
                <div className="relative mt-1">
                  <input
                    id="gist-token-input"
                    type={showToken ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={gistConfig.token}
                    onChange={(e) => handleTokenChange(e.target.value)}
                    placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-3 pr-10 font-mono text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((prev) => !prev)}
                    aria-label={showToken ? '隐藏 Token' : '显示 Token'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="gist-id-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Private Gist ID
                  </label>
                  {trimmedGistId && (
                    <a
                      href={`https://gist.github.com/${encodeURIComponent(trimmedGistId)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                    >
                      在 GitHub 查看
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
                <input
                  id="gist-id-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={gistConfig.gistId}
                  onChange={(e) => handleGistIdChange(e.target.value)}
                  placeholder="首次使用可留空，点击下方「自动创建私有 Gist」自动生成"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-sm"
                />
              </div>
            </div>

            {/* Sync Action Buttons */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {!trimmedGistId && (
                <button
                  type="button"
                  disabled={!hasToken || syncBusy !== null || isAnySyncLocked}
                  onClick={handleCreatePrivateGist}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
                >
                  {syncBusy === 'create' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  )}
                  自动创建私有 Gist
                </button>
              )}

              <button
                type="button"
                disabled={!hasToken || !trimmedGistId || syncBusy !== null || isAnySyncLocked}
                onClick={handlePull}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:text-sm"
              >
                {syncBusy === 'pull' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudDownload className="h-4 w-4" aria-hidden="true" />
                )}
                拉取（Pull）
              </button>

              <button
                type="button"
                disabled={!hasToken || !trimmedGistId || syncBusy !== null || isAnySyncLocked}
                onClick={handlePush}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
              >
                {syncBusy === 'push' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CloudUpload className="h-4 w-4" aria-hidden="true" />
                )}
                推送（Push）
              </button>

              {(hasToken || trimmedGistId) && (
                <button
                  type="button"
                  disabled={syncBusy !== null || isAnySyncLocked}
                  onClick={handleClearGistCredentials}
                  className="ml-auto inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-45 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  清除本机凭证
                </button>
              )}
            </div>

            {/* Sync Status Banner */}
            {syncBanner && (
              <div
                role="status"
                className={`mt-3.5 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  syncBanner.tone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : syncBanner.tone === 'error'
                      ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
                }`}
              >
                {syncBanner.tone === 'error' ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <p className="leading-relaxed">{syncBanner.message}</p>
              </div>
            )}

            {/* 3-Step GitHub Token Guide Accordion */}
            <div className="mt-4 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowGuide((prev) => !prev)}
                aria-expanded={showGuide}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                <span className="inline-flex items-center gap-1.5">
                  <HelpCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  3 步申请仅含 gist 权限的 GitHub Token 指引
                </span>
                {showGuide ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {showGuide && (
                <ol className="space-y-2 border-t border-slate-200/80 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  <li>
                    <strong className="text-slate-900 dark:text-white">第 1 步：</strong>
                    登录 GitHub，进入{' '}
                    <a
                      href="https://github.com/settings/tokens/new?scopes=gist&description=CardPerk%20Sync"
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-slate-900 underline decoration-slate-400 underline-offset-2 hover:decoration-slate-900 dark:text-white"
                    >
                      Settings → Developer settings → Personal access tokens → Tokens (classic)
                    </a>{' '}
                    点击「Generate new token」。
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-white">第 2 步：</strong>
                    填写备注（如 <code className="font-mono">CardPerk Sync</code>），
                    <strong>只勾选 <code className="font-mono">gist</code> 权限</strong>
                    （不要勾选 repo 等其他权限），然后点击页面底部的「Generate token」。
                  </li>
                  <li>
                    <strong className="text-slate-900 dark:text-white">第 3 步：</strong>
                    复制生成的 Token 粘贴到上方输入框；首次配置可留空 Gist ID 点击「自动创建私有 Gist」。在另一台设备只需填入相同的 Token 与 Gist ID 即可拉取或推送。
                  </li>
                </ol>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Calendar Reminders Export (.ics) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <CalendarPlus className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
              日历提醒导出（.ics）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              将卡券到期、年费退费窗口与月度/季度福利扫尾日导入系统日历，享受原生推送提醒
            </p>
          </div>
        </div>

        <IcsExportPanel />
      </section>

      {/* Section 3: Local JSON Backup & Restore */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <FileJson className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
              本地 JSON 备份与恢复
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              导出带日期戳的纯数据备份文件，或通过文件/文本进行严格校验后恢复
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-all hover:bg-slate-800 active:scale-[0.98] dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            导出 JSON 备份
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:text-sm"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            上传 JSON 文件恢复
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {/* Paste JSON Text Area */}
        <div className="mt-4 space-y-2">
          <label
            htmlFor="backup-paste-textarea"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            或直接粘贴 JSON 备份文本
          </label>
          <textarea
            id="backup-paste-textarea"
            rows={4}
            spellCheck={false}
            value={pasteJson}
            onChange={(e) => {
              setPasteJson(e.target.value);
              if (importErrors.length > 0) setImportErrors([]);
            }}
            placeholder='{"schemaVersion": 1, "lastModified": "...", "cards": [...], ...}'
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-base text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300 sm:text-xs"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={pasteJson.trim().length === 0}
              onClick={() => validateAndPreviewImport(pasteJson, '粘贴的 JSON 文本')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              校验并预览恢复
            </button>
          </div>
        </div>

        {/* Validation Errors */}
        {importErrors.length > 0 && (
          <div
            role="alert"
            className="mt-3.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Schema 校验未通过，已拦截导入（本地数据未受影响）：
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              {importErrors.map((errMsg, index) => (
                <li key={index}>{errMsg}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Backup Success/Info Banner */}
        {backupBanner && (
          <div
            role="status"
            className="mt-3.5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">{backupBanner.message}</p>
          </div>
        )}
      </section>

      {/* Section 3: App Version & Automatic PWA Updates */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <RefreshCw className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                应用版本与自动更新
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                支持 iPhone 主屏幕 PWA 切回前台自动检测增量更新，无需重新添加到主屏幕
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const res = syncPresetBenefits();
                if (res.changed) {
                  setPresetSyncMessage(
                    `已同步 ${res.cardDetails.length} 张卡片（新增 ${res.totalAdded} · 更新 ${res.totalUpdated} · 移除 ${res.totalRemoved}）`,
                  );
                } else {
                  setPresetSyncMessage('已添加的模板卡福利均为最新版本');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              同步模板福利
            </button>

            {updateState.status === 'ready' ? (
              <button
                type="button"
                onClick={() => void applyAppUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                立即应用新版
              </button>
            ) : (
              <button
                type="button"
                disabled={updateState.status === 'checking' || updateState.status === 'updating'}
                onClick={() => void checkForAppUpdate({ manual: true, allowAutoReload: false })}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    updateState.status === 'checking' || updateState.status === 'updating'
                      ? 'animate-spin'
                      : ''
                  }`}
                  aria-hidden="true"
                />
                {updateState.status === 'checking'
                  ? '检查中...'
                  : updateState.status === 'updating'
                    ? '预下载增量...'
                    : '检查更新'}
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
          <span>
            当前构建：<code className="font-mono text-slate-700 dark:text-slate-300">{updateState.currentBuildId}</code>
          </span>
          {updateState.currentBuiltAt && (
            <span>构建时间：{formatTimestamp(updateState.currentBuiltAt)}</span>
          )}
          {updateState.status === 'up-to-date' && updateState.lastCheckedAt && (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              已是最新版本
            </span>
          )}
          {updateState.status === 'ready' && updateState.remoteManifest && (
            <span className="font-medium text-sky-600 dark:text-sky-400">
              发现新版本 {updateState.remoteManifest.buildId}，增量资源已就绪
            </span>
          )}
          {presetSyncMessage && (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              {presetSyncMessage}
            </span>
          )}
        </div>
      </section>

      {/* Section 4: Demo Data & Local Reset */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Database className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                演示数据与本地重置
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                可一键载入虚构演示数据进行体验，或清空当前浏览器的全部卡片与卡券
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentSummary.cardCount === 0 && currentSummary.voucherCount === 0 ? (
              <button
                type="button"
                onClick={loadDemoData}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                加载演示数据
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {isDemoDataLoaded ? '清空演示数据' : '清空本地数据'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Modals */}
      <BackupImportModal
        open={pendingImport !== null}
        incomingSummary={pendingImport?.summary ?? null}
        currentSummary={currentSummary}
        sourceLabel={pendingImport?.sourceLabel}
        migrated={pendingImport?.migrated}
        onConfirm={handleConfirmImport}
        onCancel={() => setPendingImport(null)}
      />

      <SyncConflictModal
        open={pendingConflict !== null}
        conflict={pendingConflict?.conflict ?? null}
        providerLabel={pendingConflict?.provider === 'gdrive' ? 'Google Drive' : 'GitHub Gist'}
        busy={syncBusy === 'resolve'}
        onUseRemote={handleResolveUseRemote}
        onForcePushLocal={handleResolveForcePushLocal}
        onCancel={() => setPendingConflict(null)}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        title={isDemoDataLoaded ? '清空演示数据？' : '清空全部本地数据？'}
        description="清空后当前浏览器的所有卡片、周期福利、核销记录和卡券都将被移除（不会删除你的云端同步配置或云端备份）。建议先导出 JSON 备份。"
        confirmLabel="确认清空"
        onConfirm={() => {
          clearAllData();
          setConfirmClearOpen(false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
