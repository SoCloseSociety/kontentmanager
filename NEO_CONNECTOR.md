# NEO_CONNECTOR -- KontentManager
- service: kontentmanager
- base_url_prod: NONE (local-only desktop app; FastAPI binds 127.0.0.1 on a RANDOM ephemeral port via `pick_free_port()` in `backend/app/server.py`; dev default `http://127.0.0.1:8770` from `KM_DEV_PORT`)
- auth: none (no auth layer anywhere; CORS restricted to `http://127.0.0.1:5173` / `localhost:5173`, `allow_credentials=False`)
- env_required: [] (no API keys, no secrets in the codebase; only runtime toggles `KM_DEV`, `KM_DEV_PORT`, `HOME` per `CLAUDE.md` / `backend/app/core/config.py`)
- generated_at:

> IMPORTANT -- DO NOT wire as Neo HTTP tools. This is a 100% local-first macOS desktop app
> (pywebview + FastAPI), not a network service. There is NO production base URL: the server binds
> strictly to `127.0.0.1` on a per-boot random port and the UI is served same-origin in the same
> process. There is NO authentication and CORS only allows the local Vite dev origin. The app is not
> reachable from the VPS where NeoBot runs. This manifest documents the HTTP surface for completeness,
> but Neo must NOT register these as callable tools. If a future need arises (e.g. a sidecar agent on
> the same Mac), it would have to discover the random port locally and there is no auth to gate it.

Proof of local-only / no-auth:
- `backend/app/server.py` `pick_free_port()` -> `s.bind(("127.0.0.1", 0))` (random loopback port).
- `backend/app/server.py` CORS `allow_origins=["http://127.0.0.1:5173","http://localhost:5173"]`,
  `allow_credentials=False`. No `Depends`/security scheme on any router (verified across all 10 routers).
- `README.md` / `CLAUDE.md`: "binds strictly to 127.0.0.1", "no account, no authentication, no cloud
  dependency", "No outbound network requests by default".

Response envelope (every JSON endpoint): `{"data": <...>, "error": null}` on success;
`{"data": null, "error": {"code","message","details"}}` on app error (`schemas.ok()`/`err()`).
App-level errors return **HTTP 200** with an `error` body (NOT HTTPException), except:
`KMError` -> its own status; `RequestValidationError` -> 422; unhandled -> 500; unknown `/api/*`
under SPA fallback -> JSON 404. `/api/thumbnails/{file_id}` is the lone exception that raises
`HTTPException(404)` instead of the envelope (`backend/app/api/thumbnails.py`).

## Endpoints

(38 total: 2 root + 10 projects + 2 clients + 11 cards + 6 ingest + 5 library + 1 thumbnails +
4 compression + 3 settings + 3 cloud + 1 WebSocket. All paths are `127.0.0.1:<port>`-relative.
None require auth. example_curl uses `$BASE` = the local random port, e.g. `http://127.0.0.1:8770`.)

### GET /api/health  (server.py)
- auth: no
- async: false
- input: none
- output: `{data:{status:"ok", version:str}, error:null}`
- errors: --
- example_curl: `curl $BASE/api/health`

### GET /api/hello  (server.py)
- auth: no
- async: false
- input: none
- output: `{data:{message:str, version:str}, error:null}`
- example_curl: `curl $BASE/api/hello`

### GET /api/projects  (projects.py)
- auth: no
- async: false
- input: query `include_archived` bool=false ; `include_deleted` bool=false
- output: `{data:[ProjectOut...], error:null}` (ProjectOut: id,name,slug,client_id?,status,color_hex?,description?,start_date?,compression_policy_id?,created_at,deleted_at?)
- example_curl: `curl "$BASE/api/projects?include_archived=true"`

### GET /api/projects/{project_id}
- auth: no | async: false
- output: `{data:ProjectOut, error:null}` or `err PROJECT_NOT_FOUND`
- example_curl: `curl $BASE/api/projects/prj_XXXX`

### POST /api/projects
- auth: no | async: false
- input (JSON body, ProjectCreate): name str req (1..128) ; client_id str? ; color_hex str? ; description str? ; start_date date? ; compression_policy_id str?
- output: `{data:ProjectOut, error:null}`
- example_curl: `curl -X POST $BASE/api/projects -H 'content-type:application/json' -d '{"name":"Shoot A"}'`

### PATCH /api/projects/{project_id}
- auth: no | async: false
- input (ProjectUpdate, all optional): name,client_id,color_hex,description,start_date,compression_policy_id,status
- output: `{data:ProjectOut}` or `err PROJECT_NOT_FOUND`
- example_curl: `curl -X PATCH $BASE/api/projects/prj_X -H 'content-type:application/json' -d '{"status":"archived"}'`

### DELETE /api/projects/{project_id}
- auth: no | async: false (soft delete)
- output: `{data:{deleted:bool}}`
- example_curl: `curl -X DELETE $BASE/api/projects/prj_X`

### POST /api/projects/{project_id}/restore
- auth: no | async: false
- output: `{data:{restored:bool}}`
- example_curl: `curl -X POST $BASE/api/projects/prj_X/restore`

### POST /api/projects/{source_id}/merge-into/{target_id}
- auth: no | async: false
- output: `{data:<merge result dict>}` (shape from ProjectManager.merge -- UNKNOWN exact keys, see services/project_manager.py)
- example_curl: `curl -X POST $BASE/api/projects/prj_A/merge-into/prj_B`

### POST /api/projects/{project_id}/duplicate
- auth: no | async: false
- output: `{data:ProjectOut}`
- example_curl: `curl -X POST $BASE/api/projects/prj_X/duplicate`

### GET /api/projects/{project_id}/backup-target
- auth: no | async: false
- output: `{data:{project_id,volume_uuid,volume_label?,subpath}|null}`
- example_curl: `curl $BASE/api/projects/prj_X/backup-target`

### PUT /api/projects/{project_id}/backup-target
- auth: no | async: false
- input (BackupTargetCreate): volume_uuid str req ; volume_label str? ; subpath str="KontentManager"
- output: `{data:{project_id,volume_uuid,volume_label?,subpath}}`
- example_curl: `curl -X PUT $BASE/api/projects/prj_X/backup-target -H 'content-type:application/json' -d '{"volume_uuid":"UUID"}'`

### DELETE /api/projects/{project_id}/backup-target
- auth: no | async: false
- output: `{data:{cleared:true}}`
- example_curl: `curl -X DELETE $BASE/api/projects/prj_X/backup-target`

### GET /api/clients  (clients.py)
- auth: no | async: false
- output: `{data:[ClientOut...]}` (ClientOut: id,name,slug,created_at)
- example_curl: `curl $BASE/api/clients`

### POST /api/clients
- auth: no | async: false
- input (ClientCreate): name str req (1..128)
- output: `{data:ClientOut}`
- example_curl: `curl -X POST $BASE/api/clients -H 'content-type:application/json' -d '{"name":"Acme"}'`

### GET /api/cards  (cards.py)
- auth: no | async: false
- output: `{data:[{volume_uuid,volume_name?,device_model?,filesystem?,size_bytes?,mount_point?,mapped_project_id?}...]}` (live snapshot from disk_watcher)
- example_curl: `curl $BASE/api/cards`

### GET /api/cards/mappings
- auth: no | async: false
- output: `{data:[{volume_uuid,project_id,volume_name?,device_model?,first_seen_at?,last_seen_at?,notes?}...]}`
- example_curl: `curl $BASE/api/cards/mappings`

### POST /api/cards/mappings
- auth: no | async: false
- input (MappingCreate): volume_uuid str req ; project_id str req ; notes str?
- output: `{data:<mapping dict>}`
- example_curl: `curl -X POST $BASE/api/cards/mappings -H 'content-type:application/json' -d '{"volume_uuid":"U","project_id":"prj_X"}'`

### DELETE /api/cards/mappings/{volume_uuid}
- auth: no | async: false
- output: `{data:{deleted:true}}`
- example_curl: `curl -X DELETE $BASE/api/cards/mappings/UUID`

### GET /api/cards/{volume_uuid}/summary
- auth: no | async: false (scans the card, counts only)
- output: `{data:{total_files:int,total_bytes:int,by_category:{cat:count}}}` or `err CARD_NOT_FOUND`
- example_curl: `curl $BASE/api/cards/UUID/summary`

### GET /api/cards/{volume_uuid}/gallery
- auth: no | async: false
- input: query `path` str="" ; `recursive` bool=true
- output: `{data:<flat media list>}` or `err CARD_NOT_FOUND | INVALID_PATH`
- example_curl: `curl "$BASE/api/cards/UUID/gallery?recursive=true"`

### GET /api/cards/{volume_uuid}/media
- auth: no | async: false
- input: query `path` str req
- output: binary FileResponse (Range supported) or `err CARD_NOT_FOUND | INVALID_PATH | NOT_A_FILE`
- example_curl: `curl "$BASE/api/cards/UUID/media?path=DCIM/x.mp4" --output x.mp4`

### GET /api/cards/{volume_uuid}/thumb
- auth: no | async: false
- input: query `path` str req
- output: image/png FileResponse or `err CARD_NOT_FOUND | INVALID_PATH | NOT_A_FILE | NO_PREVIEW | THUMB_FAILED`
- example_curl: `curl "$BASE/api/cards/UUID/thumb?path=DCIM/x.jpg" --output t.png`

### GET /api/cards/{volume_uuid}/browse
- auth: no | async: false
- input: query `path` str=""
- output: `{data:{entries:[{name,is_dir,size_bytes,already_imported?}...], ...}}` or `err CARD_NOT_FOUND | INVALID_PATH`
- example_curl: `curl "$BASE/api/cards/UUID/browse?path=DCIM"`

### POST /api/cards/{volume_uuid}/eject
- auth: no | async: false (runs `diskutil eject`)
- output: `{data:{ejected:true}}` or `err CARD_NOT_FOUND | EJECT_FAILED`
- example_curl: `curl -X POST $BASE/api/cards/UUID/eject`

### POST /api/cards/{volume_uuid}/detect
- auth: no | async: false (project detection)
- output: `{data:{level:int,score:int,project_id?,candidates:[...]}}`
- example_curl: `curl -X POST $BASE/api/cards/UUID/detect`

### GET /api/ingest/destinations  (ingest.py)
- auth: no | async: false
- input: query `project_id` str?
- output: `{data:[<destination dict>...]}`
- example_curl: `curl "$BASE/api/ingest/destinations?project_id=prj_X"`

### POST /api/ingest/scan
- auth: no | async: false (scans + reads EXIF + detects)
- input (ScanRequest): volume_uuid str req ; include_other bool=false
- output: `{data:{total_files,total_bytes,by_category,detection:{level,score,project_id?,candidates}}}` or `err CARD_NOT_FOUND`
- example_curl: `curl -X POST $BASE/api/ingest/scan -H 'content-type:application/json' -d '{"volume_uuid":"U"}'`

### POST /api/ingest/run
- auth: no | **async: true** (long-running copy; progress streamed over /ws `copy.progress`; cancel via /api/ingest/cancel)
- input (IngestRequest): volume_uuid str req ; project_id str req ; destination_root str? ; include_other bool=false ; subpaths list[str]?
- output: `{data:<ingest result dict>}` or `err CARD_NOT_FOUND | NO_FILES_SELECTED | INVALID_DESTINATION`
- example_curl: `curl -X POST $BASE/api/ingest/run -H 'content-type:application/json' -d '{"volume_uuid":"U","project_id":"prj_X"}'`

### POST /api/ingest/cancel
- auth: no | async: false (signals an in-flight import to stop)
- input (CancelRequest): volume_uuid str req
- output: `{data:{cancelling:bool}}`
- example_curl: `curl -X POST $BASE/api/ingest/cancel -H 'content-type:application/json' -d '{"volume_uuid":"U"}'`

### POST /api/ingest/clear-source
- auth: no | async: false (re-hashes then deletes verified files from the card)
- input (ClearSourceRequest): items list[{source:str, content_hash:str}] req
- output: `{data:<clear result dict>}`
- example_curl: `curl -X POST $BASE/api/ingest/clear-source -H 'content-type:application/json' -d '{"items":[{"source":"/Volumes/X/a.mp4","content_hash":"h"}]}'`

### GET /api/library/files  (library.py)
- auth: no | async: false
- input: query `project_id` str? ; `category` str? ; `search` str? ; `limit` int=200 ; `offset` int=0
- output: `{data:[FileOut...]}` (FileOut: id,project_id,original_name,dest_path,size_bytes,content_hash,file_category?,mime_type?,camera_make?,camera_model?,capture_date?,duration_sec?,width?,height?,gps_lat?,gps_lng?,is_compressed,protected,recommended_preset?,ingested_at)
- example_curl: `curl "$BASE/api/library/files?project_id=prj_X&limit=50"`

### GET /api/library/stats
- auth: no | async: false
- input: query `project_id` str?
- output: `{data:{count:int,total_bytes:int,by_category:{cat:count}}}`
- example_curl: `curl "$BASE/api/library/stats?project_id=prj_X"`

### POST /api/library/reveal
- auth: no | async: false (runs `open -R` in Finder)
- input (RevealRequest): file_id str req
- output: `{data:{revealed:path}}` or `err FILE_NOT_FOUND | FILE_MISSING_ON_DISK`
- example_curl: `curl -X POST $BASE/api/library/reveal -H 'content-type:application/json' -d '{"file_id":"fil_X"}'`

### POST /api/library/reassign
- auth: no | async: false (physically moves files between projects)
- input (ReassignRequest): file_ids list[str] req ; project_id str req
- output: `{data:{moved:int,skipped:int,failed:int}}`
- example_curl: `curl -X POST $BASE/api/library/reassign -H 'content-type:application/json' -d '{"file_ids":["fil_X"],"project_id":"prj_Y"}'`

### GET /api/library/media/{file_id}
- auth: no | async: false
- output: binary FileResponse (Range supported) or `err FILE_NOT_FOUND | FILE_MISSING_ON_DISK`
- example_curl: `curl $BASE/api/library/media/fil_X --output out.mp4`

### GET /api/thumbnails/{file_id}  (thumbnails.py)
- auth: no | async: false
- output: image/png FileResponse. **Errors here are raw HTTPException 404** (not the envelope): file not found / no thumbnail for this type / thumb not available.
- example_curl: `curl $BASE/api/thumbnails/fil_X --output t.png`

### GET /api/compression/jobs  (compression.py)
- auth: no | async: false
- input: query `status` str? ; `limit` int=100
- output: `{data:[{id,source_file_id,job_type,preset,status,priority,size_before,size_after,error_message}...]}`
- example_curl: `curl "$BASE/api/compression/jobs?status=running"`

### POST /api/compression/video/h265
- auth: no | **async: true** (enqueues a background H.265 job; track via /api/compression/jobs + /ws)
- input (EnqueueVideo): file_id str req ; preset str="balanced"
- output: `{data:{job_id:str}}` or `err CANNOT_COMPRESS`
- example_curl: `curl -X POST $BASE/api/compression/video/h265 -H 'content-type:application/json' -d '{"file_id":"fil_X","preset":"balanced"}'`

### POST /api/compression/pause
- auth: no | async: false
- output: `{data:{paused:true}}`
- example_curl: `curl -X POST $BASE/api/compression/pause`

### POST /api/compression/resume
- auth: no | async: false
- output: `{data:{paused:false}}`
- example_curl: `curl -X POST $BASE/api/compression/resume`

### GET /api/settings  (settings.py)
- auth: no | async: false
- output: `{data:<full config>}` (library_root, log_level, sound_enabled, haptic_enabled, check_updates_manually, cloud_enabled)
- example_curl: `curl $BASE/api/settings`

### PATCH /api/settings
- auth: no | async: false
- input (SettingsUpdate, all optional; unknown keys rejected): library_root,log_level,sound_enabled,haptic_enabled,check_updates_manually,cloud_enabled
- output: `{data:<merged config>}`
- example_curl: `curl -X PATCH $BASE/api/settings -H 'content-type:application/json' -d '{"sound_enabled":false}'`

### GET /api/settings/privacy
- auth: no | async: false
- output: `{data:{local_only:bool,network_calls:str,paths:{config,database,thumbnails,logs,library_root},bundled_binaries:[...],telemetry:"none",auto_update:str}}`
- example_curl: `curl $BASE/api/settings/privacy`

### GET /api/cloud/status  (cloud.py)
- auth: no | async: false
- output: `{data:{enabled:bool,rclone_available:bool,remotes:[...]}}`
- example_curl: `curl $BASE/api/cloud/status`

### POST /api/cloud/enable
- auth: no | async: false
- input (EnableRequest): enabled bool req
- output: `{data:{enabled:bool}}`
- example_curl: `curl -X POST $BASE/api/cloud/enable -H 'content-type:application/json' -d '{"enabled":true}'`

### POST /api/cloud/upload
- auth: no | **async: true** (fire-and-forget rclone upload; progress + result on /ws via `cloud.upload.*` events)
- input (UploadRequest): project_id str req ; remote str req
- output: `{data:{started:true}}` or `err CLOUD_DISABLED | RCLONE_MISSING | NO_REMOTE`
- example_curl: `curl -X POST $BASE/api/cloud/upload -H 'content-type:application/json' -d '{"project_id":"prj_X","remote":"gdrive:"}'`

### WS /ws  (ws.py)
- auth: no | async: streaming
- protocol: client connects, server pushes `{"type":<event>, "payload":<dict>}` for every EventBus event. No client->server messages consumed.
- event types (from `bus.publish(...)` across the codebase): `card.plugged`, `card.unplugged`,
  `scan.started`, `ingest.started`, `ingest.error`, `copy.progress`, `project.created`,
  `project.updated`, `project.deleted`, `project.restored`, `project.merged`, `mapping.upserted`,
  `backup_target.set`, `cloud.upload.started`, `cloud.upload.completed`, `cloud.upload.failed`.
- example: `websocat $BASE/ws` (replace http with ws scheme)

## Flows

1. Long-running import:
   `POST /api/ingest/scan {volume_uuid}` -> totals + detection ;
   `POST /api/ingest/run {volume_uuid, project_id}` -> returns final result dict, while progress
   streams live over `WS /ws` (`copy.progress`) ; cancel mid-run with `POST /api/ingest/cancel` ;
   after a verified offload, free the card with `POST /api/ingest/clear-source`.
2. Background H.265 compression:
   `POST /api/compression/video/h265 {file_id}` -> `{job_id}` ; poll `GET /api/compression/jobs`
   and/or watch `WS /ws` ; pause/resume the worker via `POST /api/compression/pause|resume`.
3. Opt-in cloud upload (off by default):
   `POST /api/cloud/enable {enabled:true}` -> `GET /api/cloud/status` (rclone availability + remotes)
   -> `POST /api/cloud/upload {project_id, remote}` (returns immediately; `cloud.upload.*` on /ws).
4. Card -> project mapping:
   `GET /api/cards` (live snapshot) -> `POST /api/cards/{uuid}/detect` -> `POST /api/cards/mappings`.

## Gaps
- base_url_prod: NONE by design (random loopback port per boot). No remote/prod URL exists -- not a gap
  to fill, an architectural fact. Neo cannot reach this service over the network.
- `POST /api/projects/{source}/merge-into/{target}` response shape: exact keys returned by
  `ProjectManager.merge()` not enumerated here -- verify `backend/app/services/project_manager.py`.
- `GET /api/ingest/destinations` and `GET /api/cards/{uuid}/gallery|browse` return shapes are passed
  through from `services/destinations.py` and `services/browser.py` respectively; exact field lists
  not transcribed -- verify those service modules if a precise schema is needed.
- `POST /api/ingest/run` and `clear-source` result dicts come from `services/ingest.py` /
  `services/source_cleaner.py`; high-level only documented here.
- Alembic declared but unwired (`init_db` does `create_all` only) -- additive schema only; not an
  endpoint concern but affects any field added to FileOut/ProjectOut over time.
- No OpenAPI customisation found; FastAPI auto `/openapi.json` + `/docs` exist by default but are also
  only reachable on the local loopback port.

## Recap
- Endpoints found: 38 (37 HTTP + 1 WebSocket). 3 are async/long-running (ingest/run,
  compression/video/h265, cloud/upload).
- Coverage by Neo: 0 wired, 0 should-be-wired. This is a local-first desktop app with no production
  URL and no auth; it must NOT be exposed as Neo HTTP tools. Manifest is documentation-only.
