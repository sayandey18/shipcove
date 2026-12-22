/**
 * @shipcove/engine — the part of Shipcove that does the work: finds WordPress
 * Studio sites, exports them, builds a verified deployment package, and
 * publishes it to a site running the Shipcove Receiver plugin.
 *
 * The Electron app imports everything from here. See README.md.
 */

export { ENGINE_VERSION, GENERATOR } from './version';
export * from './errors';
export { envSetting, envSettingWithName } from './env';
export { EventBus, Redactor, type EngineEvent, type EventListener, type LogLevel, type Phase } from './events';

// WordPress Studio
export {
  detectStudioSites,
  findSite,
  inspectSite,
  parseSites,
  studioConfigDir,
  studioSiteUrl,
  type DetectOptions,
  type DetectResult,
  type SiteInspection,
  type StudioConfigSource,
  type StudioSite,
} from './studio/detect';
export { locateStudioCli, runStudioCli, type LocateCliOptions, type StudioCli } from './studio/cli';
export { exportDatabase, type DbExportStrategy, type ExportDbOptions, type ExportDbResult } from './studio/export-db';
export { readSiteUrls } from './studio/site-url';
export { parseWpConfig, readWpConfig, type WpConfigInfo } from './studio/wp-config';

// Database
export { convertSqliteToMysql, type ConvertOptions, type ConvertResult } from './db/sqlite-to-mysql';
export { checkAndCleanDump, classifyStatement, SqlStatementSplitter, type DumpCheckResult } from './db/dump';

// Packages
export { buildPackage, formatBytes, type BuildPackageOptions, type BuiltPackage } from './package/builder';
export { collectWpContent, DEPLOYED_DIRS, DEPLOYIGNORE_REASON, USER_EXCLUDED_REASON, type SkippedEntry } from './package/files';
export { KEEP_GROUPS, keepGroupsFor, keepTablesFor, type KeepGroup, type KeepGroupId } from './deploy/keep';
export { previewPackage, type PackagePreview, type PreviewPackageOptions } from './package/preview';
export { validateManifest, type PackageManifest } from './package/manifest';
export { verifyPackage, DEFAULT_LIMITS, type PackageLimits, type VerifyResult } from './package/verify';
export { sha256File } from './package/zip';

// Talking to the receiver
export {
  parseConnectionString,
  formatConnectionString,
  checkConnection,
  normaliseSiteUrl,
  type SiteConnection,
} from './http/connection';
export { ShipcoveClient, type ClientOptions, type FetchLike } from './http/client';
export { signRequest, stringToSign, makeNonce, EMPTY_BODY_SHA256 } from './http/signing';
export * from './http/types';

// Deploying
export {
  connect,
  deploy,
  rollback,
  resume,
  history,
  cancelDeployment,
  runJob,
  checkServerStatus,
  checkKeepTables,
  checkScope,
  stepsFor,
  FILES_ONLY_MIN_RECEIVER,
  DELTA_UPLOAD_MIN_RECEIVER,
  canSendChangedOnly,
  mergeLiveTree,
  limitsFromStatus,
  type ConnectOptions,
  type DeployOptions,
  type DeployResult,
  type RunJobResult,
} from './deploy/orchestrator';
export { uploadChunks, expectedChunks, chunkLength } from './deploy/uploader';
export { pullSite, restorePull, isAllowedPath, PULL_MIN_RECEIVER, type PullOptions, type PullResult } from './pull/pull';
export { listTar, type TarEntry } from './pull/tar';
export { liveTreeToJson, liveTreeFromJson, MAX_LIVE_TREE_FILES, type LiveTree, type SavedLiveTree } from './deploy/live-tree';

// Saved sites and local history
export {
  ProfileStore,
  createAesGcmCipher,
  type SecretCipher,
  type SiteProfile,
  type SaveProfileInput,
} from './store/profiles';
export { HistoryStore, type HistoryEntry } from './store/history';
