import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  createStoryProjector,
  nextStoryRenderCount,
  STORY_RENDER_BATCH_SIZE,
  storyIdsPassedByScroll,
} from "../src/story-list.ts";
import { storyTextForEntry } from "../src/story-text.ts";

const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");

test("large article lists render in bounded progressive batches", () => {
  assert.equal(STORY_RENDER_BATCH_SIZE, 60);
  assert.equal(nextStoryRenderCount(0, 30), 30);
  assert.equal(nextStoryRenderCount(60, 824), 120);
  assert.equal(nextStoryRenderCount(820, 824), 824);
  assert.match(app, /const renderedRows = useMemo\([\s\S]*?listLayout\.rows\.slice\(0, renderedRowCount\)/);
  assert.match(app, /onScroll=\{handleStoryListScroll\}/);
  assert.match(app, /ref=\{storyListRef\}/);
  assert.match(app, /resetRenderedStories[\s\S]*?previousStoryListScrollTop\.current = 0;[\s\S]*?storyListRef\.current\.scrollTop = 0/);
  assert.match(app, /renderedRows\.map\(\(row\)/);
  assert.match(app, /const StoryRow = memo\(function StoryRow/);
  assert.match(app, /const StoryBundle = memo\(function StoryBundle/);
  assert.match(app, /selected=\{selected\?\.id === story\.id\}/);
  assert.match(app, /count: Math\.min\(STORY_RENDER_BATCH_SIZE, listLayout\.rows\.length - renderedRows\.length\)/);
  assert.match(app, /const renderedRowCount = Math\.max\(renderedStoryCount, selectedRow === undefined \? 0 : selectedRow \+ 1\);/, "the selected entry is always rendered");
  assert.match(app, /isEntryInSmartFeed\(entry, currentMode, entryLabels, readLaterFeedIdsRef\.current, todayWindowRef\.current\)/, "new-article hints respect the Today window");
  assert.doesNotMatch(app, /visible\.map\(\(story\) => <article/);
});

test("scroll-to-read selects only stories that fully passed the list boundary", () => {
  assert.deepEqual(storyIdsPassedByScroll([
    { id: 1, offsetTop: 0, offsetHeight: 80 },
    { id: 2, offsetTop: 80, offsetHeight: 100 },
    { id: 3, offsetTop: 180, offsetHeight: 100 },
  ], 180), [1, 2]);
  assert.deepEqual(storyIdsPassedByScroll([
    { id: 1, offsetTop: 0, offsetHeight: 80 },
  ], 79), []);
  assert.match(app, /const candidateIdSet = new Set\(candidateIds\);/);
  assert.match(app, /const unreadIds = entriesRef\.current\.flatMap/);
  assert.doesNotMatch(app, /candidateIds\.filter\([\s\S]{0,180}entriesRef\.current\.find/);
});

test("article text extraction is reused until title or content changes", () => {
  const entry = { title: "A title", content: "<p>Hello &amp; goodbye</p>" };
  const first = storyTextForEntry(entry);
  const cached = storyTextForEntry({ ...entry });
  const changedContent = storyTextForEntry({ ...entry, content: "<p>Different</p>" });
  const changedTitle = storyTextForEntry({ ...entry, title: "Another title" });

  assert.strictEqual(cached, first);
  assert.notStrictEqual(changedContent, first);
  assert.notStrictEqual(changedTitle, first);
  assert.equal(first.summary, "Hello & goodbye");
  assert.equal(first.recommendationText, "A title Hello & goodbye");
});

test("article text extraction stays cached across histories larger than the shared cache", () => {
  const entries = Array.from({ length: 6_000 }, (_, id) => ({ title: `Large ${id}`, content: `<p>Body ${id}</p>` }));
  const first = entries.map(storyTextForEntry);
  const second = entries.map(storyTextForEntry);
  second.forEach((text, index) => assert.strictEqual(text, first[index]));
});

test("live article updates reuse scores and untouched rows until list refresh", () => {
  let evaluations = 0;
  const derive = (entry) => {
    evaluations += 1;
    return { ...entry, score: entry.starred ? 100 : 10, reason: `score-${evaluations}` };
  };
  const entries = Array.from({ length: 10_000 }, (_, id) => ({ id, status: "unread", starred: false }));
  const project = createStoryProjector(derive);
  const initial = project(entries);
  const changed = entries.map((entry, index) => index === 0
    ? { id: entry.id, status: "read", starred: true, content: "loaded" }
    : entry);
  const live = project(changed);
  assert.equal(evaluations, entries.length);
  assert.equal(live[0].status, "read");
  assert.equal(live[0].starred, true);
  assert.equal(live[0].content, "loaded");
  assert.equal(live[0].score, initial[0].score);
  assert.equal(live[0].reason, initial[0].reason);
  live.slice(1).forEach((story, index) => assert.strictEqual(story, initial[index + 1]));
  assert.strictEqual(project(changed)[0], live[0]);
  assert.strictEqual(project(entries)[0], initial[0]); // rollback

  const withNew = project([...changed, { id: 10_000, status: "unread", starred: false }]);
  assert.equal(withNew.length, 10_001);
  assert.equal(evaluations, 10_001);
  const refreshed = createStoryProjector(derive)(changed);
  assert.equal(refreshed[0].score, 100);
  assert.equal(evaluations, 20_001);
});

test("recommendation inputs and list order share an explicit refresh boundary", () => {
  const snapshot = app.slice(app.indexOf("const recommendationSnapshot ="), app.indexOf("const interest =", app.indexOf("const recommendationSnapshot =")));
  assert.match(snapshot, /\[activeTimeZone, hideRead, listOrderVersion, listReadSnapshot, mode, query, topic\]/);
  assert.match(app, /const projectStories = useMemo\(\(\) => createStoryProjector/);
  assert.match(app, /const stories = useMemo<Story\[\]>/);
  assert.match(app, /text: story\.recommendationText/);
});

test("article selection paints before deferred reader work and list mutations", () => {
  assert.match(app, /const deferredSelectedId = useDeferredValue\(selectedId\)/);
  assert.match(app, /const readerSelected = deferredSelectedId === selectedId \? selected : null/);
  assert.match(app, /readerSelected\?\.id !== selected\.id[\s\S]*?reader\.loadingContent/);
  assert.match(app, /startTransition\(\(\) => \{\s*setEntryLabels\(\(current\) => withEntryLabel\(current, "updated", clearUpdated\)\)/);
  assert.match(app, /startTransition\(\(\) => \{\s*void updateEntry\(story\.id, \{ status: "read" \}/);
});

test("frozen list order does not require an effect-driven second render", () => {
  assert.doesNotMatch(app, /\[visibleIds, setVisibleIds\]/);
  assert.doesNotMatch(app, /setVisibleIds\(/);
  assert.match(app, /const frozenVisibleOrder = useMemo\([\s\S]*?ids: filtered\.map\(\(story\) => story\.id\)/);
  assert.match(app, /capturedVisibleOrder\.current === frozenVisibleOrder\.ids/);

  const captureStart = app.indexOf("if (capturedVisibleOrder.current === frozenVisibleOrder.ids)");
  const captureEnd = app.indexOf("}, [visible, frozenVisibleOrder", captureStart);
  const captureEffect = app.slice(captureStart, captureEnd);
  assert.ok(captureStart >= 0 && captureEnd > captureStart);
  assert.doesNotMatch(captureEffect, /setVisible|setListOrderVersion/);
});

test("background sync preserves the frozen list and sync reset restores the first batch", () => {
  assert.match(app, /const initialCacheHydration = hydratedConnectionRef\.current !== config;[\s\S]*?if \(initialCacheHydration \|\| snapshotMissesCache\) \{\s*setListOrderVersion/);
  assert.match(app, /if \(snapshotMissesCache\) \{\s*setListReadSnapshot/);
  assert.doesNotMatch(app, /replaceEntries\(cached\);\s*setListOrderVersion/);
  assert.match(app, /onResetSync=\{async \(\) => \{\s*syncResetInProgress\.current = true;\s*resetRenderedStories\(\);/);
});
