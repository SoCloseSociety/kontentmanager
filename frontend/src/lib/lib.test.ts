import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "./api";
import type { BackupRun, Card, CheckRun, Destination, ImportRun, IngestResult } from "./api-types";
import { formatBytes, formatDuration, plural } from "./format";
import { summarizeRun } from "./import-summary";
import { importSteps, nextTasks } from "./journey";
import { describeLastCheck, secondCopySettled, summarizeBackup, summarizeCheck, summarizeRepair } from "./protection-summary";

function run(result: Partial<IngestResult> | null, extra: Partial<ImportRun> = {}): ImportRun {
  return {
    id: "run_1",
    volume_uuid: "V",
    project_id: "p",
    status: "done",
    progress: { done: 0, total: 0, bytes_done: 0, bytes_total: 0, filename: "" },
    result: result && {
      persisted: 0, skipped_dupes: 0, failed: 0, cancelled: false, stopped_reason: null,
      destination_root: "/", verified_count: 0, ...result,
    },
    error: null,
    clear_status: null,
    clear_result: null,
    backup: null,
    ...extra,
  };
}

describe("summarizeRun", () => {
  it("is clean only when everything landed", () => {
    expect(summarizeRun(run({ persisted: 3, skipped_dupes: 1 }))).toMatchObject({ tone: "success", clean: true });
    for (const r of [
      run({ persisted: 3, failed: 1 }),
      run({ persisted: 3, cancelled: true }),
      run({ persisted: 3, stopped_reason: "disk_full" }),
      run(null, { status: "failed", error: { code: "X", message: "boum" } }),
    ]) {
      expect(summarizeRun(r)).toMatchObject({ tone: "error", clean: false });
    }
  });

  it("names the cause of an interruption", () => {
    expect(summarizeRun(run({ persisted: 2, stopped_reason: "card_ejected" })).text).toContain("débranché");
    expect(summarizeRun(run(null, { status: "failed", error: { code: "X", message: "boum" } })).text).toBe("boum");
  });
});

describe("second copy", () => {
  const backup = (extra: Partial<BackupRun> = {}): BackupRun => ({
    id: "bak_1", project_id: "p", root: "/Volumes/B/KontentManager", status: "done", done: 2, total: 2,
    bytes_done: 1, bytes_total: 1, copied: 2, failed: 0, error: null, ...extra,
  });

  it("only lets the card be freed once the requested copy is complete", () => {
    expect(secondCopySettled(run({}))).toBe(true);
    expect(secondCopySettled(run({}, { backup: backup() }))).toBe(true);
    for (const b of [
      backup({ failed: 1 }),
      backup({ status: "running" }),
      backup({ status: "cancelled" }),
      { root: "/", status: "waiting" as const, error: null },
      { root: "/", status: "failed" as const, error: "x" },
    ]) {
      expect(secondCopySettled(run({}, { backup: b }))).toBe(false);
    }
  });

  it("never announces a partial copy as a success", () => {
    expect(summarizeBackup(backup())).toMatchObject({ tone: "success" });
    expect(summarizeBackup(backup({ copied: 0, total: 0 })).text).toContain("déjà à jour");
    expect(summarizeBackup(backup({ failed: 1 }))).toMatchObject({ tone: "error" });
    expect(summarizeBackup(backup({ status: "failed", error: "disque plein" })).text).toContain("disque plein");
  });
});

describe("summarizeCheck", () => {
  const check = (extra: Partial<CheckRun>): CheckRun => ({
    id: "chk_1", project_id: "p", status: "done", done: 0, total: 0, bytes_done: 0, bytes_total: 0, filename: "",
    ok: 0, corrupted: 0, missing: 0, unreadable: 0, offline: 0, problems: [], repair_status: null, repaired: 0, unrepaired: 0, ...extra,
  });

  it("separates damage from an unplugged disk", () => {
    expect(summarizeCheck(check({ ok: 4 }))).toEqual({ tone: "success", text: "4 copies relues, intactes." });
    expect(summarizeCheck(check({ ok: 4, corrupted: 1, missing: 2 }))).toMatchObject({ tone: "error" });
    // Everything offline is not a clean bill of health.
    expect(summarizeCheck(check({ offline: 3 }))).toMatchObject({ tone: "info" });
  });
});

describe("summarizeRepair", () => {
  it("only claims what was really restored", () => {
    expect(summarizeRepair({ repair_status: null, repaired: 0, unrepaired: 0 })).toBeNull();
    expect(summarizeRepair({ repair_status: "running", repaired: 1, unrepaired: 0 })).toBeNull();
    expect(summarizeRepair({ repair_status: "done", repaired: 2, unrepaired: 0 })).toMatchObject({ tone: "success" });
    expect(summarizeRepair({ repair_status: "done", repaired: 0, unrepaired: 1 })).toMatchObject({ tone: "error" });
  });

  it("describes the last check", () => {
    expect(describeLastCheck(null)).toContain("Jamais");
    expect(describeLastCheck({ ended_at: "2026-12-27T10:00:00", ok: 4, problems: 2, offline: 1 })).toMatch(/27 décembre 2026 : 2 problèmes, 1 fichier hors ligne/);
  });
});

describe("importSteps", () => {
  const states = (...args: Parameters<typeof importSteps>) => importSteps(...args).map((s) => s.state);
  const idle = { chosen: false, ready: false };
  const copied = (extra: Partial<BackupRun>) =>
    run({ persisted: 1, verified_count: 1 }, {
      backup: { id: "b", project_id: "p", root: "/B", status: "done", done: 1, total: 1, bytes_done: 1, bytes_total: 1, copied: 1, failed: 0, error: null, ...extra },
    });

  it("walks through the choices before the import", () => {
    expect(states(undefined, idle)).toEqual(["current", "todo", "todo", "todo", "todo"]);
    expect(states(undefined, { chosen: true, ready: false })).toEqual(["done", "current", "todo", "todo", "todo"]);
    expect(states(undefined, { chosen: true, ready: true })).toEqual(["done", "done", "current", "todo", "todo"]);
  });

  it("never offers to free the card before its copies are safe", () => {
    expect(states(run(null, { status: "running" }), idle)[4]).toBe("todo");
    expect(states(run({ persisted: 1, failed: 1 }), idle)).toEqual(["done", "done", "error", "skipped", "todo"]);
    expect(states(copied({ status: "running" }), idle).slice(3)).toEqual(["current", "todo"]);
    expect(states(copied({ failed: 1 }), idle).slice(3)).toEqual(["error", "todo"]);
    expect(states(copied({}), idle).slice(3)).toEqual(["done", "current"]);
    expect(states(run({ persisted: 1 }, { clear_result: { deleted: 1, skipped: 0, failed: 0 } }), idle)[4]).toBe("done");
  });
});

describe("nextTasks", () => {
  const card: Card = { volume_uuid: "V", volume_name: "CARTE", device_model: null, filesystem: null, size_bytes: 1, mount_point: "/", mapped_project_id: null };
  const mac: Destination = { path: "/", label: "Mac", kind: "internal", free_bytes: 50, total_bytes: 100, writable: true, volume_uuid: null, is_backup_target: false, has_library: true };
  const base = {
    cards: [], runs: [], projects: [{ id: "p", name: "Clip" }], stats: [], protection: { total: 0, protected: 0, last_check: null },
    destinations: [mac], missingTools: [], now: Date.parse("2026-12-27T00:00:00Z"),
  };
  const ids = (extra: Partial<Parameters<typeof nextTasks>[0]>) => nextTasks({ ...base, ...extra }).map((t) => t.id);
  const stats = (safe: number) => [{ project_id: "p", files: 3, bytes: 3, protected: safe, covers: [] }];

  it("has nothing to say when everything is fine", () => {
    const last_check = { ended_at: "2026-12-20T00:00:00", ok: 3, problems: 0, offline: 0 };
    expect(ids({ stats: stats(3), protection: { total: 3, protected: 3, last_check } })).toEqual([]);
  });

  it("puts the connected card first, then the risks", () => {
    expect(ids({ cards: [card], stats: stats(1), protection: { total: 3, protected: 1, last_check: null } })).toEqual(["import-V", "protect", "check"]);
    expect(ids({ cards: [card], runs: [run({ persisted: 1, verified_count: 1 })] })).toEqual(["clear-run_1"]);
    expect(nextTasks({ ...base, cards: [card], runs: [run({ persisted: 1, failed: 1 })] })[0]).toMatchObject({ tone: "warning", action: "Reprendre" });
  });

  it("treats a disk that holds the library as storage, and fixes before importing", () => {
    const disk = { ...mac, path: "/Volumes/CARTE", kind: "external" as const, volume_uuid: "V" };
    expect(ids({ cards: [card], destinations: [mac, disk] })).toEqual([]);
    const broken = run({ persisted: 1, failed: 1 }, { volume_uuid: "W" });
    expect(ids({ cards: [card, { ...card, volume_uuid: "W" }], runs: [broken] })).toEqual(["import-W", "import-V"]);
  });

  it("flags damage, low space, missing tools and a first start", () => {
    const last_check = { ended_at: "2026-12-20T00:00:00", ok: 2, problems: 1, offline: 0 };
    expect(ids({ protection: { total: 3, protected: 3, last_check } })).toEqual(["problems"]);
    expect(ids({ destinations: [{ ...mac, free_bytes: 5 }], missingTools: ["ffmpeg"], projects: [] })).toEqual(["space", "tools", "project"]);
  });
});

describe("format", () => {
  it("formats sizes, durations and plurals", () => {
    expect([formatBytes(null), formatBytes(0), formatBytes(1500), formatBytes(64e9)]).toEqual(["?", "0 o", "2 Ko", "64.0 Go"]);
    // 59.7 s must not render as "0:60".
    expect([formatDuration(59.7), formatDuration(3725)]).toEqual(["1:00", "1:02:05"]);
    expect([plural(0, "fichier"), plural(1, "fichier"), plural(2, "fichier")]).toEqual(["0 fichier", "1 fichier", "2 fichiers"]);
  });
});

describe("apiFetch", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: string, status = 200) => vi.stubGlobal("fetch", async () => new Response(body, { status }));

  it("unwraps data, including a legitimate null", async () => {
    reply('{"data":null,"error":null}');
    await expect(apiFetch("/x")).resolves.toBeNull();
  });
  it("throws the backend message even on HTTP 200", async () => {
    reply('{"data":null,"error":{"code":"C","message":"non"}}');
    await expect(apiFetch("/x")).rejects.toMatchObject({ message: "non", code: "C" });
  });
  it("survives a non-JSON answer and a dead backend", async () => {
    reply("<html>", 502);
    await expect(apiFetch("/x")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Load failed")));
    await expect(apiFetch("/x")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });
});
