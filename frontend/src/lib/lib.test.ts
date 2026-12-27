import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "./api";
import type { ImportRun, IngestResult } from "./api-types";
import { formatBytes, formatDuration, plural } from "./format";
import { summarizeRun } from "./import-summary";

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
