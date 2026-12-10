import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const syncModule = await import("../src/webdav-sync.ts").catch(() => ({}));
const syncSource = await readFile(new URL("../src/webdav-sync.ts", import.meta.url), "utf8");
const clientSource = await readFile(new URL("../src/readflux-client.ts", import.meta.url), "utf8");
const appSource = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");

test("WebDAV PROPFIND responses expose collection names and ETags", () => {
  assert.equal(typeof syncModule.parseWebDavPropfind, "function");
  const entries = syncModule.parseWebDavPropfind(`<?xml version="1.0"?>
    <d:multistatus xmlns:d="DAV:">
      <d:response><d:href>/readflux/v1/clients/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
      <d:response><d:href>/readflux/v1/clients/client-a/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype><d:getetag>&quot;abc&quot;</d:getetag></d:prop></d:propstat></d:response>
    </d:multistatus>`);
  assert.deepEqual(entries.map(({ name, etag, collection }) => ({ name, etag, collection })), [
    { name: "clients", etag: "", collection: true },
    { name: "client-a", etag: '"abc"', collection: true },
  ]);
});

test("WebDAV PROPFIND excludes the requested collection's self response", () => {
  const entries = syncModule.parseWebDavPropfind(`<?xml version="1.0"?>
    <d:multistatus xmlns:d="DAV:">
      <d:response><d:href>/readflux/v1/clients/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
      <d:response><d:href>/readflux/v1/clients/client-a/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
    </d:multistatus>`, "https://dav.example/readflux/v1/clients/");
  assert.deepEqual(entries.map(({ name }) => name), ["client-a"]);
});

test("WebDAV connection identity includes the username and normalizes trailing slashes", () => {
  assert.equal(typeof syncModule.webDavConnectionIdentity, "function");
  assert.equal(
    syncModule.webDavConnectionIdentity({ url: "https://dav.example/readflux///", username: "alice" }),
    "https://dav.example/readflux/\nalice",
  );
  assert.notEqual(
    syncModule.webDavConnectionIdentity({ url: "https://dav.example/readflux", username: "alice" }),
    syncModule.webDavConnectionIdentity({ url: "https://dav.example/readflux", username: "bob" }),
  );
  assert.match(appSource, /webDavConnectionIdentity\(webDavConfig\)\s*!==\s*webDavConnectionIdentity\(next\)/);
});

test("recommendation sync uses client-owned monthly files and read-only remote mirrors", () => {
  assert.match(clientSource, /REMOTE_EVENTS\s*=\s*"remote-reading-events"/);
  assert.match(clientSource, /REMOTE_RANKING_EXPOSURES\s*=\s*"remote-ranking-exposures"/);
  assert.match(clientSource, /sourceMonth:\s*string/);
  assert.match(appSource, /recommendationEvents\s*=\s*useMemo\(\(\)\s*=>\s*\[\.\.\.events,\s*\.\.\.remoteEvents\]/);
  assert.match(appSource, /recommendationExposures\s*=\s*useMemo\(\(\)\s*=>\s*\[\.\.\.exposures,\s*\.\.\.remoteExposures\]/);
  assert.match(appSource, /event\.remoteClientId[\s\S]*?remoteReadOnly/);
  assert.match(syncSource, /v1\/clients\/\$\{clientId\}\/exposures\/\$\{month\}\.json/);
});

test("malformed topic feedback is rejected without throwing", () => {
  const event = {
    id: "event-1",
    entryId: 1,
    feedId: 2,
    title: "LLVM",
    source: "Compiler feed",
    terms: ["llvm"],
    openedAt: "2026-08-14T00:00:00.000Z",
    activeSeconds: 10,
    scrollDepth: 0.5,
    origin: "feed",
    updatedAt: "2026-08-14T00:00:00.000Z",
    topicFeedback: [null],
  };
  assert.doesNotThrow(() => syncModule.validReadingEvent(event));
  assert.equal(syncModule.validReadingEvent(event), false);
});

test("ranking exposures stay readable with and without optional feed metadata", () => {
  const item = {
    entryId: 1,
    rank: 1,
    score: 50,
    sourceScore: 10,
    termScore: 0,
    freshnessScore: 10,
    savedBonus: 0,
    negativePenalty: 0,
    statusPriority: 1,
    matchedTerms: [],
  };
  const exposure = (items) => ({
    id: "ranking-1",
    createdAt: "2026-08-14T00:00:00.000Z",
    algorithmVersion: "heuristic-v3-fixed-topic-weights",
    schemaVersion: 2,
    surface: "today",
    candidateCount: items.length,
    displayedCount: items.length,
    items,
  });
  assert.equal(syncModule.validRankingExposure(exposure([item])), true);
  assert.equal(syncModule.validRankingExposure(exposure([{ ...item, feedId: 3, publishedAt: "2026-08-13T00:00:00Z" }])), true);
  assert.equal(syncModule.validRankingExposure(exposure([{ ...item, feedId: "3" }])), false);
  assert.equal(syncModule.validRankingExposure(exposure([{ ...item, publishedAt: 1 }])), false);
  assert.doesNotThrow(() => syncModule.validRankingExposure(exposure([null])));
  assert.equal(syncModule.validRankingExposure(exposure([null])), false);
  const scoped = (scope) => ({ ...exposure([item]), scope });
  assert.equal(syncModule.validRankingExposure(scoped({ kind: "feed", id: 3 })), true);
  assert.equal(syncModule.validRankingExposure(scoped({ kind: "category", id: 2 })), true);
  assert.equal(syncModule.validRankingExposure(scoped({ kind: "topic", id: 2 })), false);
  assert.equal(syncModule.validRankingExposure(scoped({ kind: "feed", id: "3" })), false);
  assert.doesNotThrow(() => syncModule.validRankingExposure(scoped(null)));
  assert.equal(syncModule.validRankingExposure(scoped(null)), false);
});

test("WebDAV settings support the agreed automatic intervals and manual sync", () => {
  assert.match(clientSource, /WebDavSyncInterval\s*=\s*0\s*\|\s*5\s*\|\s*15\s*\|\s*30\s*\|\s*60/);
  assert.match(appSource, /onSyncWebDav/);
  assert.match(appSource, /30_000/);
});

test("WebDAV disconnect matches the Miniflux disconnect treatment", () => {
  const disconnectButtons = appSource.match(/<button className="disconnect"[^>]*>[\s\S]*?<\/button>/g) ?? [];
  assert.equal(disconnectButtons.length, 3);
  assert.ok(disconnectButtons.some((button) => button.includes('t("sync.disconnect")')));
  assert.ok(disconnectButtons.some((button) => button.includes('t("webdav.disconnect")')));
  assert.ok(disconnectButtons.some((button) => button.includes('t("ai.disconnect")')));
});

test("WebDAV connection checks and syncs share serialization without UI lock resets", () => {
  assert.match(syncModule.testWebDavConnection.toString(), /serialize/);
  assert.doesNotMatch(appSource, /webDavSyncInFlight/);
});

test("WebDAV upload claims dirty months before snapshotting and restores unfinished months", () => {
  const upload = syncModule.synchronizeWebDav.toString();
  assert.match(clientSource, /export async function claimDirtyReadingEventMonths/);
  assert.match(clientSource, /store\.put\(\[\], WEBDAV_DIRTY_MONTHS\)/);
  assert.match(clientSource, /export async function markReadingEventMonthsDirty/);
  assert.match(upload, /serialize/);
  const claimAt = syncSource.indexOf("await claimDirtyReadingEventMonths()");
  const snapshotAt = syncSource.indexOf("await getReadingEvents()", claimAt);
  const restoreAt = syncSource.indexOf("markReadingEventMonthsDirty(dirtyMonths.slice(uploaded))", snapshotAt);
  assert.ok(claimAt >= 0 && snapshotAt > claimAt && restoreAt > snapshotAt);
  assert.doesNotMatch(syncSource.slice(claimAt, restoreAt), /clearDirtyReadingEventMonth/);
  assert.match(clientSource, /export async function claimDirtyRankingExposureMonths/);
  assert.match(clientSource, /export async function markRankingExposureMonthsDirty/);
  const exposureClaimAt = syncSource.indexOf("await claimDirtyRankingExposureMonths()");
  const exposureSnapshotAt = syncSource.indexOf("await getRankingExposures()", exposureClaimAt);
  const exposureRestoreAt = syncSource.indexOf("markRankingExposureMonthsDirty(dirtyMonths.slice(uploaded))", exposureSnapshotAt);
  assert.ok(exposureClaimAt >= 0 && exposureSnapshotAt > exposureClaimAt && exposureRestoreAt > exposureSnapshotAt);
});
