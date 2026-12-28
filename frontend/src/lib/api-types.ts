export type Project = {
  id: string;
  name: string;
  slug: string;
  client_id: string | null;
  status: "active" | "archived" | "deleted";
  color_hex: string | null;
  description: string | null;
  start_date: string | null;
  compression_policy_id: string | null;
  created_at: string;
  deleted_at: string | null;
};

export type Client = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
};

export type Card = {
  volume_uuid: string;
  volume_name: string | null;
  device_model: string | null;
  filesystem: string | null;
  size_bytes: number | null;
  mount_point: string | null;
  mapped_project_id: string | null;
};

export type Mapping = {
  volume_uuid: string;
  project_id: string;
  volume_name: string | null;
  device_model: string | null;
  first_seen_at: string;
  last_seen_at: string | null;
  notes: string | null;
};

export type DetectResult = {
  level: 1 | 2 | 3;
  score: number;
  project_id: string | null;
  candidates: Array<{ project_id: string; project_name: string; score: number }>;
};

export type FileRow = {
  id: string;
  project_id: string;
  original_name: string;
  dest_path: string;
  size_bytes: number;
  content_hash: string;
  file_category: string | null;
  mime_type: string | null;
  codec: string | null;
  camera_make: string | null;
  camera_model: string | null;
  capture_date: string | null;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  gps_lat: number | null;
  gps_lng: number | null;
  is_compressed: number;
  protected: number;
  recommended_preset: string | null;
  ingested_at: string;
};

export type LibraryStats = {
  count: number;
  total_bytes: number;
  by_category: Record<string, number>;
};

export type LibraryPlace = {
  path: string;
  label: string;
  kind: "internal" | "external";
  count: number;
  bytes: number;
  online: boolean;
  missing: number;
};

export type LibraryPlaces = { library_root: string; places: LibraryPlace[] };

export type BrowseEntry = {
  name: string;
  rel_path: string;
  is_dir: boolean;
  size_bytes: number;
  kind: string;
  ext: string | null;
  mtime: number;
  child_count: number | null;
};

export type BrowseResult = {
  path: string;
  parent: string;
  entries: BrowseEntry[];
};

export type GalleryEntry = {
  name: string;
  rel_path: string;
  kind: string;
  size_bytes: number;
  mtime: number;
};

/** What the library already holds of a whole card, compared by content. */
export type KnownFiles = { paths: string[]; bytes: number; media: number; media_total: number };

export type GalleryResult = {
  path: string;
  entries: GalleryEntry[];
  truncated: boolean;
};

export type ScanSummary = {
  total_files: number;
  total_bytes: number;
  by_category: Record<string, number>;
  detection: DetectResult;
};

export type Destination = {
  path: string;
  label: string;
  kind: "internal" | "external";
  free_bytes: number | null;
  total_bytes: number | null;
  writable: boolean;
  volume_uuid: string | null;
  is_backup_target: boolean;
  /** Already holds rushes put there by the app. */
  has_library: boolean;
};

export type IngestResult = {
  persisted: number;
  skipped_dupes: number;
  failed: number;
  cancelled: boolean;
  stopped_reason: "card_ejected" | "destination_lost" | "disk_full" | null;
  destination_root: string;
  verified_count: number;
};

export type BackupRun = {
  id: string;
  project_id: string;
  root: string;
  status: "running" | "done" | "cancelled" | "failed";
  done: number;
  total: number;
  bytes_done: number;
  bytes_total: number;
  copied: number;
  failed: number;
  error: string | null;
};

export type CheckProblem = {
  file_id: string;
  name: string;
  path: string;
  state: "corrupted" | "missing" | "unreadable";
  where: "library" | "copy";
};

export type CheckRun = {
  id: string;
  project_id: string | null;
  status: "running" | "done" | "cancelled" | "failed";
  done: number;
  total: number;
  bytes_done: number;
  bytes_total: number;
  filename: string;
  ok: number;
  corrupted: number;
  missing: number;
  unreadable: number;
  offline: number;
  problems: CheckProblem[];
  repair_status: "running" | "done" | null;
  repaired: number;
  unrepaired: number;
};

export type Protection = {
  total: number;
  protected: number;
  last_check: { ended_at: string; ok: number; problems: number; offline: number } | null;
};

export type ProjectStats = {
  project_id: string;
  files: number;
  bytes: number;
  protected: number;
  covers: string[];
};

export type PastImport = {
  id: string;
  volume_name: string | null;
  started_at: string;
  ended_at: string | null;
  total_files: number | null;
  total_bytes: number | null;
  status: string | null;
};

export type ImportRun = {
  id: string;
  volume_uuid: string;
  project_id: string;
  status: "running" | "done" | "failed";
  progress: { done: number; total: number; bytes_done: number; bytes_total: number; filename: string };
  result: IngestResult | null;
  error: { code: string; message: string } | null;
  clear_status: "running" | "done" | null;
  clear_result: { deleted: number; skipped: number; failed: number } | null;
  /** null when no second copy was asked for; a bare status until it is launched. */
  backup: BackupRun | { root: string; status: "waiting" | "failed"; error: string | null } | null;
};

export type CompressionJob = {
  id: string;
  source_file_id: string;
  source_name: string | null;
  percent: number | null;
  job_type: string | null;
  preset: string | null;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  priority: number;
  size_before: number | null;
  size_after: number | null;
  error_message: string | null;
};
