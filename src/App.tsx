import { CSSProperties, FormEvent, memo, ReactNode, startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  imageReferrerPolicy,
  imageURLForMode,
  minifluxReferrerScope,
  originalImageURL,
  resolveImageLoadingMode,
  shouldRefreshProxyContent,
  updateDefaultImageLoadingMode,
  updateFeedImageLoadingMode,
  type ImageLoadingMode,
} from "./article-images";
import { renderArticleMath } from "./article-math";
import { markArticleChanges,titleChanges, type TextPart } from "./article-changes";
import { articleMediaURL, isWeiboLivePhotoURL, youtubeEmbedURL } from "./article-content";
import {
  AI_EFFORTS,
  AI_PROVIDER_DEFAULTS,
  AI_TARGET_LANGUAGES,
  aiLanguageForInterface,
  AiRequestError,
  connectionTestPrompt,
  isAiEffort,
  listAiModels,
  streamAiCompletion,
  summaryLines,
  type AiConfig,
  type AiEffort,
  type AiModelOption,
  type AiProvider,
  type AiTargetLanguage,
} from "./ai-client";
import { useArticleAi, type ArticleSummary, type ArticleTranslation } from "./article-ai";
import { runExclusive } from "./async-lock";
import { incrementalChangedAfter, mergeSyncedEntries, newestChangedAt, sameJsonValue, syncIntervalElapsed } from "./entry-sync";
import {
  entryMutationPatches,
  flushEntryMutationOutbox,
  loadEntryMutationPatches,
  protectPendingEntryMutations,
  type EntryMutationPatch,
} from "./entry-mutation-sync";
import { entryLabelRestore, hasEntryLabel, sameEntryLabels, withEntryLabel, type EntryLabels } from "./entry-labels";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "./i18n";
import { loadOptionalMinifluxTimeZone } from "./miniflux-timezone.mjs";
import { articleLinkHref, readLaterFeedFileURL, readLaterFeedIds as findReadLaterFeedIds, readLaterLinkTitle, readLaterLinkURL, ReadLaterError, readLaterSourceFromTags, readLaterSourceTag, saveReadLaterLink } from "./read-later";
import { articleHash, parseAppRoute, type AppRoute } from "./routes";
import { compareSmartFeedEntries, countSmartFeedEntries, formatStoryListDate, formatZonedDateTime, formatZonedTime, isEntryInSmartFeed, nextDayBoundary, selectTimeZone, smartFeedStatusPriority, smartFeedTimeBucket, toZonedDateTimeInput, zonedDateTimeInputToIso } from "./smart-feeds.mjs";
import { createStoryProjector, nextStoryRenderCount, STORY_RENDER_BATCH_SIZE, storyIdsPassedByScroll } from "./story-list";
import { advanceReadingClock, createReadingAttentionTracker, READING_PERSIST_MS, READING_TICK_MS, readingForegroundActive, type ReadingAttentionTracker, type ReadingClock } from "./reading-time";
import { storyTextForEntry } from "./story-text";
import {
  CachedFeedIcon,
  clearAiConfig,
  clearAiResults,
  clearConnection,
  clearRemoteRankingExposures,
  clearRemoteReadingEvents,
  clearWebDavConfig,
  ConnectionConfig,
  DEFAULT_FULL_SYNC_INTERVAL,
  DEFAULT_INCREMENTAL_SYNC_INTERVAL,
  deleteReadingEvent,
  EntrySyncPhase,
  EntrySyncState,
  type EntryMutation,
  type StoredEntryMutation,
  getAiConfig,
  getAiResultStats,
  getCachedEntries,
  getCachedFeedCatalog,
  getCachedFeedIcons,
  getConnection,
  getEntryLabels,
  getEntryRevision,
  getEntrySyncState,
  type EntryRevision,
  getProfileSettings,
  getRankingExposures,
  getReadingEvents,
  getRemoteRankingExposures,
  getRemoteReadingEvents,
  getWebDavConfig,
  labelUpdatedEntries,
  MinifluxRequestError,
  MinifluxSyncInterval,
  minifluxFetch,
  newReadingEvent,
  markAllRankingExposureMonthsDirty,
  markAllReadingEventMonthsDirty,
  normalizeReadingEventOpenedAt,
  patchReadingEvent,
  pruneEntryRevisions,
  putCachedEntries,
  putCachedFeedIcons,
  putEntryLabels,
  queueEntryMutations,
  ProfileSettings,
  putRankingExposure,
  putReadingEvent,
  RankingExposure,
  ReadingEvent,
  resetEntrySync,
  saveAiConfig,
  saveCachedFeedCatalog,
  saveConnection,
  saveEntrySyncState,
  saveProfileSettings,
  saveWebDavConfig,
  DEFAULT_TODAY_WINDOW_DAYS,
  ThemeName,
  TODAY_WINDOW_DAY_OPTIONS,
  TodayWindowDays,
  WebDavConfig,
  WebDavSyncInterval,
} from "./readflux-client";
import { layoutTodayList, stepTodayOrder, TODAY_FEED_CAP, todayOrderAfter, type TodayListRow } from "./today-layout";
import { createRankingExposure, deriveInterestProfile, followedTopicTerms, isEngagedReadingEvent, RANKING_EXPOSURE_LIMIT, rankingAttribution, recommendationDiagnostics, recordBulkDismissal, recordSeenEntries, scoreRecommendation, selectedTopicTermsByEntry, selectedTopicTermsForEntry, sourceScoreForAffinity, BASE_SCORE, MAX_SOURCE_SCORE, MAX_TERM_SCORE, TERM_SCORE_SCALE, type RecommendationScoreBreakdown, type SourceAffinity, type SourceBaseline, type TopicAffinity } from "./recommendation";
import { buildRecommendationExport, recommendationExportFileName, withActiveReadingEvent } from "./recommendation-export";
import { articleTopicTerms, extractRecommendationCandidateTermsAsync, initializeChineseRecommendationTerms, normalizeRecommendationTerm, normalizeSelectedTopic, prioritizeFollowedTopicTerms } from "./recommendation-terms";
import {
  clearWebDavEtagCache,
  synchronizeWebDav,
  testWebDavConnection,
  webDavConnectionIdentity,
  type WebDavSyncResult,
} from "./webdav-sync";

type Feed = {
  id: number;
  title: string;
  feed_url?: string;
  category?: { id: number; title: string };
  icon?: { feed_id: number; icon_id: number } | null;
};
type Category = { id: number; title: string };
type FeedIcon = { id: number; data: string; mime_type: string };
type MinifluxUser = { timezone?: string };
type Entry = {
  id: number;
  feed_id: number;
  status: "read" | "unread" | "removed";
  title: string;
  url: string;
  content: string;
  author?: string;
  published_at: string;
  changed_at?: string;
  starred: boolean;
  reading_time?: number;
  tags?: string[];
  feed?: Feed;
};
type Story = Entry & {
  source: string;
  category: string;
  categoryId?: number;
  mark: string;
  summary: string;
  score: number;
  scoreBreakdown: RecommendationScoreBreakdown;
};
type BaseStory = Entry & Omit<Story, keyof Entry | "score" | "scoreBreakdown"> & {
  recommendationText: string;
};
type EntryPage = { total: number; entries: Entry[] };
type ListMode = "today" | "all" | "updated" | "saved" | "later";
type Topic = { kind: "category" | "feed"; id: number } | null;

/**
 * Updated entries are read by definition, and Read later keeps an entry,
 * read or not, until its tag is removed.
 */
const unreadOnlyApplies = (mode: ListMode) => mode !== "updated" && mode !== "later";

/**
 * Lets Enter and Space activate a focused button without also reaching the
 * reader's window shortcuts (open original, scroll, next article).
 */
function keepButtonKeysFromReader(event: React.KeyboardEvent) {
  if ((event.key === "Enter" || event.key === " ") && event.target instanceof HTMLButtonElement) event.stopPropagation();
}
type TopicSelection = {
  term: string;
  top: number;
  left: number;
  arrowLeft: number;
};
/** A link clicked in the article body, as the link action menu needs it. */
type ArticleLink = {
  /** What the link opens, fragment included; actions and imports use it. */
  url: string;
  /** The URL without its fragment, for matching synced entries. */
  matchURL: string;
  text: string;
  title: string;
  imageAlt: string;
  anchor: HTMLAnchorElement;
  rect: DOMRect;
};
type LinkMenu = ArticleLink & {
  /** A synced entry that already has this URL, preferring one tagged Read later, then a subscribed one. */
  match: { entryId: number; readLater: boolean } | null;
  top: number;
  left: number;
  arrowLeft: number;
  /** Where the arrow points from, or null when the menu was moved off the link to fit. */
  arrow: "above" | "below" | null;
  maxHeight: number;
};
type Toast = { message: string; action?: { label: string; run: () => void } };
type SyncProgress = {
  kind: "full" | "incremental" | "search";
  phase?: EntrySyncPhase;
  loaded: number;
  total: number;
};

type EntrySyncMode = "auto" | "full" | "incremental";
type EntrySyncOptions = { background?: boolean; mode?: EntrySyncMode };

const ENTRY_PAGE_SIZE = 100;
const SEEN_VISIBLE_RATIO = 0.5;
const SEEN_DWELL_MS = 500;
const SEEN_FLUSH_MS = 2000;

type LocalizedError = { key: string; status?: number };

function errorDetails(cause: unknown, fallback: string): LocalizedError {
  if (cause instanceof MinifluxRequestError) return { key: "errors.minifluxRequest", status: cause.status };
  return { key: fallback };
}

function errorMessage(cause: unknown, t: TFunction, fallback: string) {
  const error = errorDetails(cause, fallback);
  return t(error.key, { status: error.status });
}

function readLaterErrorMessage(cause: unknown, t: TFunction) {
  if (cause instanceof ReadLaterError) {
    return cause.kind === "unsupported"
      ? t("readLater.unsupported", { version: cause.version ?? "?" })
      : t("readLater.feedUnavailable", { url: cause.feedURL ?? "" });
  }
  return errorMessage(cause, t, "readLater.failed");
}

function aiErrorMessage(cause: unknown, t: TFunction) {
  if (!(cause instanceof AiRequestError)) return t("ai.errorUnknown");
  if (cause.kind === "network") return t("ai.errorNetwork");
  if (cause.kind === "refusal") return t("ai.errorRefusal");
  if (cause.kind === "empty") return t("ai.errorEmpty");
  if (cause.kind === "truncated") return t("ai.errorTruncated");
  if (cause.kind === "incomplete") return t("ai.errorIncomplete");
  if (cause.status === 401 || cause.status === 403) return t("ai.errorAuth");
  if (cause.kind === "http") return t("ai.errorStatus", { status: cause.status, detail: cause.detail ?? "" });
  return t("ai.errorProvider", { detail: cause.detail ?? "" });
}

/** Ctrl+click (⌘+click on Apple platforms) forces a fresh AI result. */
const AI_FORCE_MODIFIER = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

const aiForceRequested = (event: { ctrlKey: boolean; metaKey: boolean }) => event.ctrlKey || event.metaKey;

function aiLanguageLabel(language: AiTargetLanguage, locale: string) {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(language) ?? language;
  } catch {
    return language;
  }
}

function aiHost(baseURL: string) {
  try {
    return new URL(baseURL).host;
  } catch {
    return baseURL;
  }
}

function readStoredBoolean(key: string) {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

async function loadEntryPages(
  config: ConnectionConfig,
  filters: Record<string, string>,
  onPage: (entries: Entry[], loaded: number, total: number, nextOffset: number) => Promise<void>,
  startOffset = 0,
) {
  let offset = startOffset;
  let total = Number.POSITIVE_INFINITY;

  while (offset < total) {
    const params = new URLSearchParams({
      limit: String(ENTRY_PAGE_SIZE),
      offset: String(offset),
      order: "published_at",
      direction: "desc",
      ...filters,
    });
    const page = await minifluxFetch<EntryPage>(config, `/v1/entries?${params}`);
    const batch = page.entries ?? [];
    total = page.total ?? offset + batch.length;
    const nextOffset = offset + batch.length;
    await onPage(batch, Math.min(nextOffset, total), total, nextOffset);
    if (!batch.length || nextOffset >= total) break;
    offset = nextOffset;
  }

}

function safeHtml(html: string, minifluxURL: string, imageMode: ImageLoadingMode) {
  if (typeof window === "undefined") return "";
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll("script,style,object,embed,form,audio").forEach((node) => node.remove());
  parsed.querySelectorAll("iframe").forEach((frame) => {
    const src = youtubeEmbedURL(frame.getAttribute("src") ?? "");
    if (!src) {
      frame.remove();
      return;
    }
    frame.setAttribute("src", src);
    frame.setAttribute("loading", "eager");
    frame.setAttribute("referrerpolicy", imageReferrerPolicy(imageMode));
    frame.setAttribute("allow", "accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
    frame.setAttribute("allowfullscreen", "");
    if (!frame.getAttribute("title")) frame.setAttribute("title", "YouTube video player");
  });
  parsed.querySelectorAll("video").forEach((video) => {
    const src = articleMediaURL(video.getAttribute("src") ?? "", minifluxURL);
    if (src) video.setAttribute("src", src);
    else video.removeAttribute("src");

    video.querySelectorAll("source").forEach((source) => {
      const sourceSrc = articleMediaURL(source.getAttribute("src") ?? "", minifluxURL);
      if (!sourceSrc) source.remove();
      else source.setAttribute("src", sourceSrc);
    });
    video.querySelectorAll("track").forEach((track) => {
      const trackSrc = articleMediaURL(track.getAttribute("src") ?? "", minifluxURL);
      if (!trackSrc) track.remove();
      else track.setAttribute("src", trackSrc);
    });
    if (!src && !video.querySelector("source")) {
      video.remove();
      return;
    }

    video.setAttribute("referrerpolicy", imageReferrerPolicy(imageMode));
    const poster = articleMediaURL(video.getAttribute("poster") ?? "", minifluxURL);
    if (poster) {
      video.setAttribute("poster", imageURLForMode(poster, minifluxURL, imageMode));
    } else video.removeAttribute("poster");
    video.removeAttribute("autoplay");
    video.setAttribute("playsinline", "");
    video.setAttribute("preload", "metadata");
    if (src && isWeiboLivePhotoURL(src)) {
      video.removeAttribute("controls");
      video.removeAttribute("poster");
      video.setAttribute("muted", "");
      video.setAttribute("loop", "");
      video.setAttribute("preload", "auto");
      video.classList.add("articleLivePhoto");
      const frame = parsed.createElement("span");
      frame.className = "articleLivePhotoFrame";
      frame.setAttribute("role", "button");
      frame.setAttribute("tabindex", "0");
      frame.setAttribute("aria-label", "Live Photo");
      frame.setAttribute("aria-pressed", "false");
      const posterImage = poster ? parsed.createElement("img") : null;
      if (posterImage && poster) {
        frame.classList.add("hasPoster");
        posterImage.className = "articleLivePhotoPoster";
        posterImage.setAttribute("src", imageURLForMode(poster, minifluxURL, imageMode));
        posterImage.setAttribute("loading", "lazy");
        posterImage.setAttribute("referrerpolicy", "origin");
        posterImage.setAttribute("alt", "");
      }
      const badge = parsed.createElement("span");
      badge.className = "articleLivePhotoBadge";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = "● LIVE";
      video.replaceWith(frame);
      frame.append(...(posterImage ? [posterImage, video, badge] : [video, badge]));
    } else video.setAttribute("controls", "");
  });
  parsed.querySelectorAll("source,track").forEach((mediaChild) => {
    if (!mediaChild.closest("video")) mediaChild.remove();
  });
  parsed.querySelectorAll("*").forEach((node) => {
    [...node.attributes].forEach((attribute) => {
      if (attribute.name.startsWith("on") || attribute.name === "style" || attribute.name === "srcdoc") {
        node.removeAttribute(attribute.name);
      }
    });
  });
  parsed.querySelectorAll("a").forEach((link) => {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noopener noreferrer");
  });
  parsed.querySelectorAll("img").forEach((image) => {
    const parentLink = image.parentElement?.tagName === "A" ? image.parentElement : null;
    if (parentLink?.children.length === 1 && parentLink.textContent?.trim()) {
      image.classList.add("articleInlineIcon");
    }
    const currentSrc = image.getAttribute("src") ?? "";
    const originalSrc = imageMode === "proxy"
      ? originalImageURL(currentSrc, minifluxURL)
      : null;
    const src = imageURLForMode(currentSrc, minifluxURL, imageMode);
    if (!/^https?:\/\//i.test(src)) image.remove();
    else {
      image.setAttribute("src", src);
      if (originalSrc) {
        image.setAttribute("data-readflux-original-src", originalSrc);
      }
      const srcset = image.getAttribute("srcset");
      if (srcset) {
        image.setAttribute("srcset", srcset.replace(
          /https?:\/\/[^\s,]+/gi,
          (candidate) => imageURLForMode(candidate, minifluxURL, imageMode),
        ));
      }
      image.setAttribute("loading", "lazy");
      image.setAttribute("referrerpolicy", imageReferrerPolicy(imageMode));
      image.setAttribute("data-readflux-src", src);
      if (!image.classList.contains("articleInlineIcon")) image.classList.add(ARTICLE_IMAGE_PENDING_CLASS);
    }
  });
  // Formulas become MathML here, before change marking, which ignores text inside <math>
  // so an edited formula is never split into raw TeX around a mark.
  return renderArticleMath(parsed.body.innerHTML);
}

const ARTICLE_IMAGE_PENDING_CLASS = "articleImagePending";

/** The image each failure placeholder replaced, so Retry can put it back. */
const failedArticleImages = new WeakMap<Element, HTMLImageElement>();

function imageHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

const linkHost = (url: string) => imageHost(url).replace(/^www\./, "");

function handleArticleImageLoad(event: React.SyntheticEvent<HTMLDivElement>) {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.classList.contains(ARTICLE_IMAGE_PENDING_CLASS)) return;
  image.classList.remove(ARTICLE_IMAGE_PENDING_CLASS);
  image.classList.add("articleImageLoaded");
}

/** Tries the original URL once after a proxy failure, then shows a placeholder the size of the image. */
function handleArticleImageError(event: React.SyntheticEvent<HTMLDivElement>, t: TFunction) {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const originalSrc = image.dataset.readfluxOriginalSrc;
  if (originalSrc && image.dataset.readfluxFallback !== "true") {
    image.dataset.readfluxFallback = "true";
    image.removeAttribute("srcset");
    image.src = originalSrc;
    image.referrerPolicy = "no-referrer";
    return;
  }
  const document = image.ownerDocument;
  const width = Number(image.getAttribute("width"));
  const height = Number(image.getAttribute("height"));
  const inline = image.classList.contains("articleInlineIcon");
  const source = originalSrc ?? image.dataset.readfluxSrc ?? image.src;
  const description = image.alt.trim() || imageHost(source);
  const label = description ? t("reader.imageFailed", { description }) : t("reader.imageFailedShort");
  const fallback = document.createElement("span");
  fallback.className = "articleImageFallback";
  if (inline) fallback.classList.add("inline");
  else if (width > 0 && height > 0) {
    fallback.style.width = `${width}px`;
    fallback.style.aspectRatio = `${width} / ${height}`;
  }
  fallback.setAttribute("role", "group");
  fallback.setAttribute("aria-label", label);
  fallback.title = label;
  const icon = document.createElement("span");
  icon.className = "articleImageBrokenIcon";
  icon.setAttribute("aria-hidden", "true");
  // Two halves of the picture icon, split along a zigzag, read as a torn image.
  icon.innerHTML = '<i class="bi bi-image"></i><i class="bi bi-image"></i>';
  fallback.append(icon);
  if (!inline && !((width > 0 && width < 160) || (height > 0 && height < 100))) {
    const overlay = document.createElement("span");
    overlay.className = "articleImageFallbackOverlay";
    const text = document.createElement("span");
    text.textContent = description ? `${t("reader.imageFailedShort")} · ${description}` : t("reader.imageFailedShort");
    const retry = document.createElement("button");
    retry.type = "button";
    retry.dataset.readfluxImageRetry = "";
    retry.title = t("reader.retryImage");
    retry.setAttribute("aria-label", t("reader.retryImage"));
    retry.innerHTML = '<i class="bi bi-arrow-clockwise" aria-hidden="true"></i>';
    const open = document.createElement("a");
    open.href = source;
    open.target = "_blank";
    open.rel = "noopener noreferrer";
    open.title = t("reader.openImage");
    open.setAttribute("aria-label", t("reader.openImage"));
    open.innerHTML = '<i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>';
    overlay.append(text, retry, open);
    fallback.append(overlay);
  } else fallback.classList.add("small");
  failedArticleImages.set(fallback, image);
  image.replaceWith(fallback);
}

/** Puts a failed image back and loads it again from the first URL. */
function retryArticleImage(target: EventTarget | null) {
  if (!(target instanceof Element) || !target.closest("[data-readflux-image-retry]")) return false;
  const fallback = target.closest(".articleImageFallback");
  const image = fallback && failedArticleImages.get(fallback);
  if (!fallback || !image) return false;
  failedArticleImages.delete(fallback);
  delete image.dataset.readfluxFallback;
  image.classList.add(ARTICLE_IMAGE_PENDING_CLASS);
  image.classList.remove("articleImageLoaded");
  if (image.dataset.readfluxSrc) image.src = image.dataset.readfluxSrc;
  fallback.replaceWith(image);
  return true;
}

function toggleLivePhoto(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  const frame = target.closest<HTMLElement>(".articleLivePhotoFrame");
  const video = frame?.querySelector("video");
  if (!frame || !video) return false;
  if (video.paused) {
    video.muted = true;
    void video.play().then(() => {
      frame.classList.add("playing");
      frame.setAttribute("aria-pressed", "true");
    }).catch(() => {
      frame.classList.remove("playing");
      frame.setAttribute("aria-pressed", "false");
    });
  } else {
    video.pause();
    frame.classList.remove("playing");
    frame.setAttribute("aria-pressed", "false");
  }
  return true;
}

const SourceIcon = ({ children, src }: { children: React.ReactNode; src?: string }) => (
  <span className={`sourceIcon ${src ? "hasImage" : ""}`}>
    {src ? <img src={src} alt="" /> : children}
  </span>
);

const StoryRow = memo(function StoryRow({
  story,
  selected,
  updated,
  readLater,
  feedIcon,
  todayClock,
  timeZone,
  locale,
  onChoose,
  t,
}: {
  story: Story;
  selected: boolean;
  updated: boolean;
  readLater: boolean;
  feedIcon?: string;
  todayClock: number;
  timeZone: string;
  locale: string;
  onChoose: (story: Story) => void;
  t: TFunction;
}) {
  const statusKey = story.starred
    ? "feed.saved"
    : readLater
      ? "sidebar.later"
      : story.status === "unread"
        ? "feed.unread"
        : updated
          ? "feed.updated"
          : "feed.read";
  return <article
    data-entry-id={story.id}
    data-seen-entry-id={story.id}
    role="button"
    tabIndex={0}
    className={`story ${selected ? "selected" : ""} ${story.status === "read" ? "read" : ""} ${updated ? "updated" : ""} ${story.starred ? "starred" : ""} ${readLater ? "later" : ""}`}
    onClick={() => onChoose(story)}
    onKeyDown={(event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      onChoose(story);
    }}
  >
    <div className="storyMain">
      <div className="storySource"><SourceIcon src={feedIcon}>{story.mark}</SourceIcon><span>{story.source}</span></div>
      <h2>{story.title}</h2>
      <footer>{t("feed.minutes", { count: story.reading_time || 1 })}</footer>
    </div>
    <div className="storyStatus">
      <time
        dateTime={story.published_at}
        title={formatZonedDateTime(story.published_at, timeZone)}
      >{formatStoryListDate(story.published_at, todayClock, timeZone, locale)}</time>
      <i aria-hidden="true" />
      <span className="sr-only">{t(statusKey)}</span>
    </div>
  </article>;
});

const NO_BUNDLES: ReadonlySet<string> = new Set();

/**
 * One feed's entries beyond Today's per-tier cap. It lists the first titles,
 * which open like cards and count as seen; scrolling past it marks nothing read.
 */
const StoryBundle = memo(function StoryBundle({
  row,
  selectedId,
  feedIcon,
  todayClock,
  timeZone,
  locale,
  onChoose,
  onToggle,
  t,
}: {
  row: Extract<TodayListRow<Story>, { kind: "bundle" }>;
  selectedId: number | null;
  feedIcon?: string;
  todayClock: number;
  timeZone: string;
  locale: string;
  onChoose: (story: Story) => void;
  onToggle: (key: string) => void;
  t: TFunction;
}) {
  const [first] = row.preview;
  const unread = row.members.filter((story) => story.status === "unread").length;
  // Enter and Space on its buttons must not reach the open-original and page shortcuts.
  return <section className="storyBundle" onKeyDown={keepButtonKeysFromReader} aria-label={t("feed.bundleLabel", { source: first.source, count: row.total })}>
    <header>
      <SourceIcon src={feedIcon}>{first.mark}</SourceIcon>
      <strong>{first.source}</strong>
      <span>{t("feed.bundleMore", { count: row.total, unread })}</span>
    </header>
    <ul>{row.preview.map((story) => <li key={story.id}>
      <button
        type="button"
        data-seen-entry-id={story.id}
        className={`${story.status === "read" ? "read" : ""} ${selectedId === story.id ? "selected" : ""}`}
        aria-current={selectedId === story.id ? "true" : undefined}
        onClick={() => onChoose(story)}
      >
        <i aria-hidden="true" />
        <span>{story.title}</span>
        <time dateTime={story.published_at} title={formatZonedDateTime(story.published_at, timeZone)}>{formatStoryListDate(story.published_at, todayClock, timeZone, locale)}</time>
        <span className="sr-only">{t(story.status === "unread" ? "feed.unread" : "feed.read")}</span>
      </button>
    </li>)}</ul>
    {row.total > row.preview.length && <button type="button" className="storyBundleToggle" aria-expanded={false} onClick={() => onToggle(row.key)}>
      <i className="bi bi-chevron-down" aria-hidden="true" />{t("feed.bundleExpand", { count: row.total })}
    </button>}
  </section>;
});

function captureTextSelection(root: HTMLElement, onTextSelection: (text: string, rect: DOMRect) => void) {
  window.setTimeout(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    if (!selection.anchorNode || !selection.focusNode
      || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    onTextSelection(selection.toString(), rect);
  });
}

const AUTHOR_SEPARATOR = /\s*[,，、;；&]\s*|\s+and\s+/i;

/** Keeps up to two authors; longer lists show the first author and a count. */
function compactAuthors(authors: string, t: TFunction) {
  const names = authors.split(AUTHOR_SEPARATOR).map((name) => name.trim()).filter(Boolean);
  if (names.length <= 2) return authors;
  return t("reader.authorsMore", { first: names[0], count: names.length - 1 });
}

/** Text with its change marks, which carry the replaced or removed text for the hover card. */
function ChangedText({ parts }: { parts: TextPart[] }) {
  return <>{parts.map((part, index) => !part.change
    ? part.text
    : part.change === "removed"
      ? <span key={index} className="articleChangeCut" tabIndex={0} data-change="removed" data-previous={part.previous} />
      : <ins key={index} className="articleChange" tabIndex={0} data-change={part.change} data-previous={part.previous}>{part.text}</ins>)}</>;
}

function ArticleMetadata({
  story,
  feedIcon,
  timeZone,
  onReadingTick,
  onTextSelection,
  topics,
  titleChanges,
  changeCount,
  t,
}: {
  story: Story;
  feedIcon?: string;
  timeZone: string;
  onReadingTick: () => number;
  onTextSelection: (text: string, rect: DOMRect) => void;
  topics?: ReactNode;
  titleChanges?: TextPart[] | null;
  changeCount?: number;
  t: TFunction;
}) {
  useEffect(() => {
    const timer = window.setInterval(onReadingTick, READING_TICK_MS);
    return () => window.clearInterval(timer);
  }, [onReadingTick]);

  return <header className="articleHead"><div><h2
    onMouseUp={(event) => captureTextSelection(event.currentTarget, onTextSelection)}
    onTouchEnd={(event) => captureTextSelection(event.currentTarget, onTextSelection)}
  >{titleChanges ? <ChangedText parts={titleChanges} /> : story.title}</h2><p><SourceIcon src={feedIcon}>{story.mark}</SourceIcon><span className="articleAuthor" title={story.author || story.source}>{compactAuthors(story.author || story.source, t)}</span>· {formatZonedDateTime(story.published_at, timeZone)} · {t("feed.minutes", { count: story.reading_time || 1 })}{changeCount ? <> · <span className="articleChangeCount">{t("reader.changeCount", { count: changeCount })}</span></> : null}{topics}</p></div></header>;
}

type ChangeTip = { change: string; previous: string; x: number; y: number; below: boolean; start: boolean };

const CHANGE_TIP_ID = "articleChangeTip";

/**
 * The card for a change mark: what a changed word replaced, or what was
 * removed. A mouse shows it on hover; touch shows it on a tap, except on a
 * link, which keeps its own menu.
 */
function ArticleChangeTip({ container, t }: { container: React.RefObject<HTMLElement | null>; t: TFunction }) {
  const [tip, setTip] = useState<ChangeTip | null>(null);
  const card = useRef<HTMLDivElement>(null);

  // Keep the card inside the window once its width is known.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element || !tip) return;
    const width = element.offsetWidth;
    const left = tip.start ? tip.x : tip.x - width / 2;
    const shift = Math.min(0, window.innerWidth - 8 - (left + width)) || Math.max(0, 8 - left);
    element.style.marginLeft = `${shift}px`;
  }, [tip]);

  useEffect(() => {
    const root = container.current;
    if (!root) return;
    let touch = false;
    let described: HTMLElement | null = null;
    const markAt = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>("[data-change]") : null;
    /** Without a pointer, as on focus, the card anchors on the mark's first line. */
    const show = (mark: HTMLElement, pointer?: { x: number; y: number }) => {
      const rects = [...mark.getClientRects()];
      const first = rects[0] ?? mark.getBoundingClientRect();
      const block = mark.dataset.change === "added-block";
      // A wrapped mark anchors on the line under the pointer; a whole paragraph on the pointer itself.
      const rect = !pointer
        ? (block ? new DOMRect(first.left, first.top, 0, Math.min(first.height, 24)) : first)
        : block
          ? new DOMRect(pointer.x, pointer.y - 10, 0, 20)
          : rects.find((box) => pointer.y >= box.top - 2 && pointer.y <= box.bottom + 2) ?? first;
      described?.removeAttribute("aria-describedby");
      described = mark;
      mark.setAttribute("aria-describedby", CHANGE_TIP_ID);
      const below = rect.top < 140;
      // A removed paragraph's marker sits in the margin, and a focused paragraph starts at its edge,
      // so their cards open toward the text.
      const start = mark.dataset.change === "removed-block" || (!pointer && block);
      setTip({
        change: mark.dataset.change ?? "",
        previous: mark.dataset.previous ?? "",
        x: start ? rect.left - 4 : rect.left + rect.width / 2,
        y: below ? rect.bottom : rect.top,
        below,
        start,
      });
    };
    const hide = () => {
      described?.removeAttribute("aria-describedby");
      described = null;
      setTip(null);
    };
    const over = (event: MouseEvent) => {
      if (touch) return;
      const mark = markAt(event.target);
      if (mark) show(mark, { x: event.clientX, y: event.clientY });
      else hide();
    };
    const pointerDown = (event: PointerEvent) => { touch = event.pointerType !== "mouse"; };
    const click = (event: MouseEvent) => {
      if (!touch) return;
      const mark = event.target instanceof Element && !event.target.closest("a[href]") ? markAt(event.target) : null;
      if (mark) show(mark, { x: event.clientX, y: event.clientY });
      else hide();
    };
    const focusIn = (event: FocusEvent) => {
      const mark = event.target instanceof HTMLElement && event.target.matches("[data-change]") ? event.target : null;
      if (mark) show(mark);
      else hide();
    };
    const focusOut = (event: FocusEvent) => { if (event.target === described) hide(); };
    const keyDown = (event: KeyboardEvent) => { if (event.key === "Escape" && described) hide(); };
    // Focusing a mark can scroll it into view; a focused mark keeps its card.
    const scroll = () => {
      if (described && document.activeElement === described) show(described);
      else hide();
    };
    root.addEventListener("mouseover", over);
    root.addEventListener("mouseleave", hide);
    root.addEventListener("pointerdown", pointerDown, true);
    root.addEventListener("click", click);
    root.addEventListener("focusin", focusIn);
    root.addEventListener("focusout", focusOut);
    root.addEventListener("keydown", keyDown);
    root.addEventListener("scroll", scroll, { passive: true });
    return () => {
      described?.removeAttribute("aria-describedby");
      root.removeEventListener("mouseover", over);
      root.removeEventListener("mouseleave", hide);
      root.removeEventListener("pointerdown", pointerDown, true);
      root.removeEventListener("click", click);
      root.removeEventListener("focusin", focusIn);
      root.removeEventListener("focusout", focusOut);
      root.removeEventListener("keydown", keyDown);
      root.removeEventListener("scroll", scroll);
    };
  }, [container]);

  if (!tip) return null;
  const removed = tip.change === "removed" || tip.change === "removed-block";
  const label = removed
    ? t("reader.changeRemoved")
    : tip.change === "replaced"
      ? t("reader.changeBefore")
      : t(tip.change === "added-block" ? "reader.changeAddedParagraph" : "reader.changeAdded");
  return <div ref={card} id={CHANGE_TIP_ID} className={`articleChangeTip ${tip.below ? "below" : ""} ${tip.start ? "start" : ""}`} role="tooltip" style={{ left: tip.x, top: tip.y }}>
    <small>{label}</small>
    {tip.previous && tip.change !== "inserted" && tip.change !== "added-block" && tip.previous.split("\n\n").map((text, index) => removed
      ? <del key={index}>{text}</del>
      : <p key={index}>{text}</p>)}
  </div>;
}

/** Candidate topics as byline hashtags; following one adds it to the interest profile. */
function ArticleTopics({
  terms,
  followed,
  loading,
  onToggle,
  t,
}: {
  terms: string[];
  followed: Set<string>;
  loading: boolean;
  onToggle: (term: string) => void;
  t: TFunction;
}) {
  if (loading) return <span className="articleTopics" aria-live="polite"><span className="articleTopicsLoading"><i className="bi bi-arrow-repeat" aria-hidden="true" />{t("recommendation.extractingTopics")}</span></span>;
  if (!terms.length) return null;
  return <span className="articleTopics" role="group" aria-label={t("recommendation.candidateTopics")}>
    {terms.map((term) => {
      const isFollowed = followed.has(term);
      const label = t(isFollowed ? "recommendation.unfollowTopic" : "recommendation.followTopic", { term });
      return <button key={term} type="button" className={isFollowed ? "followed" : undefined} aria-pressed={isFollowed} aria-label={label} data-tooltip={t(isFollowed ? "recommendation.unfollowShort" : "recommendation.followShort")} onClick={() => onToggle(term)}>#{term}</button>;
    })}
  </span>;
}

/**
 * A plain click or tap on an article link opens the link menu. Modified and
 * middle clicks keep the browser's own behavior, as do links to the article
 * itself and links that are not http(s).
 */
function articleLinkFromClick(event: React.MouseEvent<HTMLElement>, articleURL: string): ArticleLink | null {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!anchor || !event.currentTarget.contains(anchor) || anchor.closest(".articleImageFallback")) return null;
  const url = articleLinkHref(anchor.getAttribute("href"), articleURL);
  const matchURL = readLaterLinkURL(url);
  if (!url || !matchURL || matchURL === readLaterLinkURL(articleURL)) return null;
  const rects = [...anchor.getClientRects()];
  // A keyboard click has no pointer position; a wrapped link uses the line that was clicked.
  const rect = (event.detail > 0
    ? rects.find((box) => event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom)
    : undefined) ?? rects[0] ?? anchor.getBoundingClientRect();
  return {
    url,
    matchURL,
    text: anchor.textContent ?? "",
    title: anchor.getAttribute("title") ?? "",
    imageAlt: anchor.querySelector("img")?.getAttribute("alt") ?? "",
    anchor,
    rect,
  };
}

const ArticleBody = memo(function ArticleBody({
  content,
  markedHtml,
  articleURL,
  minifluxURL,
  imageMode,
  onTextSelection,
  onLinkClick,
  t,
}: {
  content: string;
  /** Sanitized `content` with its change marks, shown instead of it. */
  markedHtml?: string;
  articleURL: string;
  minifluxURL: string;
  imageMode: ImageLoadingMode;
  onTextSelection: (text: string, rect: DOMRect) => void;
  onLinkClick: (link: ArticleLink) => void;
  t: TFunction;
}) {
  const markup = useMemo(() => ({
    __html: markedHtml ?? safeHtml(content, minifluxURL, imageMode),
  }), [markedHtml, content, minifluxURL, imageMode]);
  const container = useRef<HTMLDivElement>(null);

  // Images already decoded from cache may finish before the load listener sees them.
  useEffect(() => {
    container.current?.querySelectorAll<HTMLImageElement>(`img.${ARTICLE_IMAGE_PENDING_CLASS}`).forEach((image) => {
      if (image.complete && image.naturalWidth > 0) image.classList.remove(ARTICLE_IMAGE_PENDING_CLASS);
    });
  }, [markup]);

  // Image load and error events do not bubble; React delivers them to ancestors only in the capture phase.
  return <div
    ref={container}
    className={`body articleContent ${markedHtml ? "articleChanges" : ""}`}
    onLoadCapture={handleArticleImageLoad}
    onErrorCapture={(event) => handleArticleImageError(event, t)}
    onClick={(event) => {
      if (retryArticleImage(event.target) || toggleLivePhoto(event.target)) return;
      const link = articleLinkFromClick(event, articleURL);
      if (!link) return;
      event.preventDefault();
      onLinkClick(link);
    }}
    onMouseUp={(event) => captureTextSelection(event.currentTarget, onTextSelection)}
    onTouchEnd={(event) => captureTextSelection(event.currentTarget, onTextSelection)}
    onKeyUp={(event) => {
      if (event.shiftKey || event.key.startsWith("Arrow")) captureTextSelection(event.currentTarget, onTextSelection);
    }}
    onKeyDown={(event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      // Keep the placeholder's own buttons and the links away from the reader
      // shortcuts; Enter on a link opens its menu, not the original article.
      if (event.target instanceof Element && event.target.closest(".articleImageFallback")) event.stopPropagation();
      else if (event.key === "Enter" && event.target instanceof Element && event.target.closest("a[href]")) event.stopPropagation();
      else if (toggleLivePhoto(event.target)) event.preventDefault();
    }}
    dangerouslySetInnerHTML={markup}
  />;
});

const ignoreTextSelection = () => undefined;

/**
 * Enter and Space activate the focused button natively; stopping them here
 * keeps the reader's global shortcuts (open original, scroll) from also firing.
 * Ctrl/⌘+Enter is the keyboard form of Ctrl/⌘+click.
 */
function aiActionKeyDown(action: (force: boolean) => void) {
  return (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.stopPropagation();
    if (event.key === "Enter" && aiForceRequested(event)) {
      event.preventDefault();
      action(true);
    }
  };
}

/** Original / translation switch and summary toggle shown under the article byline. */
function AiArticleControls({
  summary,
  summaryBusy,
  translation,
  translating,
  language,
  disabled,
  onSummary,
  onTranslation,
  t,
}: {
  summary: ArticleSummary | null;
  summaryBusy: boolean;
  translation: ArticleTranslation | null;
  translating: boolean;
  language: string;
  disabled: boolean;
  onSummary: (force: boolean) => void;
  onTranslation: (force: boolean) => void;
  t: TFunction;
}) {
  const modifier = AI_FORCE_MODIFIER;
  const summaryLabel = summaryBusy
    ? t("ai.cancelSummary")
    : t(summary?.open ? "ai.hideSummary" : "ai.summarize", { modifier });
  const showingTranslation = translating || (translation?.status === "done" && translation.showing);
  const translationLabel = translation?.status === "translating"
    ? t("ai.translatingProgress", { done: translation.done, total: translation.total })
    : t(showingTranslation ? "ai.retranslate" : "ai.translate", { language, modifier });
  const originalLabel = translating ? t("ai.cancelTranslation") : t("ai.showOriginal");
  return <div className="aiControls">
    <div className="aiVersion" role="group" aria-label={t("ai.version")}>
      <button
        type="button"
        className={showingTranslation ? undefined : "on"}
        disabled={disabled}
        aria-pressed={!showingTranslation}
        title={originalLabel}
        onClick={() => { if (showingTranslation) onTranslation(false); }}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
      >{t("ai.original")}</button>
      <button
        type="button"
        className={showingTranslation ? "on" : undefined}
        disabled={disabled}
        aria-pressed={showingTranslation}
        title={translationLabel}
        onClick={(event) => {
          const force = aiForceRequested(event);
          if (force || !showingTranslation) onTranslation(force);
        }}
        onKeyDown={aiActionKeyDown(onTranslation)}
      >
        <i className="bi bi-translate" aria-hidden="true" />{language}
        {translation?.status === "translating" && <small>{translation.done}/{translation.total}</small>}
      </button>
    </div>
    <button
      type="button"
      className={`aiChip ${summary?.open ? "pressed" : ""} ${summaryBusy ? "busy" : ""}`}
      disabled={disabled}
      aria-pressed={summary?.open ?? false}
      title={summaryLabel}
      onClick={(event) => onSummary(aiForceRequested(event))}
      onKeyDown={aiActionKeyDown(onSummary)}
    >
      <i className={`bi ${summaryBusy ? "bi-arrow-repeat" : "bi-stars"}`} aria-hidden="true" />
      {t(summaryBusy ? "ai.summarizing" : summary?.open ? "ai.hideSummaryShort" : "ai.summarizeShort")}
    </button>
  </div>;
}

function AiSummaryPanel({
  summary,
  onCopy,
  onRetry,
  t,
}: {
  summary: ArticleSummary;
  onCopy: () => void;
  onRetry: () => void;
  t: TFunction;
}) {
  const lines = summaryLines(summary.text);
  const pending = summary.status === "loading" || summary.status === "streaming";
  return <section
    className="aiSummary"
    aria-labelledby="ai-summary-title"
    aria-busy={pending}
    onKeyDown={keepButtonKeysFromReader}
  >
    <header>
      <i className="bi bi-stars" aria-hidden="true" />
      <strong id="ai-summary-title">{t("ai.summaryTitle")}</strong>
      {summary.status === "done" && <button type="button" title={t("ai.copySummary")} aria-label={t("ai.copySummary")} onClick={onCopy}><i className="bi bi-clipboard" aria-hidden="true" /></button>}
    </header>
    {summary.status === "error"
      ? <div className="aiSummaryError" role="alert">
        <i className="bi bi-exclamation-triangle" aria-hidden="true" />
        <span>{aiErrorMessage(summary.error, t)}</span>
        <button type="button" onClick={onRetry}>{t("common.retry")}</button>
      </div>
      : <ul aria-live="polite">
        {lines.map((line, index) => <li key={index}>{line}{pending && index === lines.length - 1 && <span className="aiSummaryCaret" aria-hidden="true" />}</li>)}
        {pending && !lines.length && <li className="aiSummaryWaiting"><span className="sr-only">{t("ai.summarizing")}</span><span className="aiSummaryCaret" aria-hidden="true" /></li>}
      </ul>}
  </section>;
}

const SMART_FEED_TIER_LABELS = ["recommendation.tierToday", "recommendation.tierYesterday", "recommendation.tierWeek", "recommendation.tierMonth", "recommendation.tierYear", "recommendation.tierOlder"] as const;

const formatScorePoints = (value: number) => `+${Number(value.toFixed(1))}`;

function formatPublishedAge(publishedAt: string, now: number, locale: string) {
  const published = new Date(publishedAt).getTime();
  if (!Number.isFinite(published)) return null;
  const minutes = Math.max(0, (now - published) / 60_000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (minutes < 60) return format.format(-Math.round(minutes), "minute");
  if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), "hour");
  return format.format(-Math.round(minutes / 1440), "day");
}

/** Article-end explanation of the list order and every score component. */
function RecommendationBreakdown({
  story,
  mode,
  listedStatus,
  timeBucket,
  source,
  sourceBaseline,
  topics,
  now,
  locale,
  t,
}: {
  story: Story;
  mode: ListMode;
  listedStatus: Entry["status"];
  timeBucket: number;
  source?: SourceAffinity;
  sourceBaseline: SourceBaseline | null;
  topics: ReadonlyMap<string, TopicAffinity>;
  now: number;
  locale: string;
  t: TFunction;
}) {
  const breakdown = story.scoreBreakdown;
  const age = formatPublishedAge(story.published_at, now, locale);
  const matchedTopics = breakdown.matchedTerms.map((term) => topics.get(term)).filter((topic): topic is TopicAffinity => !!topic);
  const rows: { key: string; label: string; value: string; points: number; detail: string; notes?: string[] }[] = [
    { key: "base", label: t("recommendation.breakdownBase"), value: String(BASE_SCORE), detail: t("recommendation.breakdownBaseDetail"), points: BASE_SCORE },
    {
      key: "terms",
      label: t("recommendation.breakdownTerms"),
      value: formatScorePoints(breakdown.termScore),
      points: breakdown.termScore,
      detail: matchedTopics.length
        ? t("recommendation.breakdownTermsDetail", { terms: matchedTopics.map((topic) => `${topic.term} ×${topic.weight.toFixed(2)}`).join(", ") })
        : t(topics.size ? "recommendation.breakdownTermsNone" : "recommendation.breakdownTermsNoneFollowed"),
      notes: [
        ...matchedTopics.map((topic) => sourceBaseline
          ? t("recommendation.breakdownTopicDetail", {
            term: topic.term,
            engagement: Math.round(topic.engagement * 100),
            reads: topic.readingWeight.toFixed(1),
            opens: topic.opens.toFixed(1),
            impressions: topic.impressions.toFixed(1),
            affinity: topic.relativeAffinity.toFixed(2),
          })
          : t("recommendation.breakdownTopicNoData", { term: topic.term })),
        t("recommendation.breakdownTermsFormula", { max: MAX_TERM_SCORE, scale: TERM_SCORE_SCALE }),
      ],
    },
    {
      key: "source",
      label: t("recommendation.breakdownSource"),
      value: formatScorePoints(breakdown.sourceScore),
      points: breakdown.sourceScore,
      detail: source
        ? t("recommendation.breakdownSourceDetail", { source: story.source, affinity: source.relativeAffinity.toFixed(2), max: MAX_SOURCE_SCORE })
        : sourceBaseline
          ? t("recommendation.breakdownSourceUnknown", { source: story.source })
          : t("recommendation.breakdownSourceEmpty"),
      notes: source && [t("recommendation.sourceAffinityDetail", {
        engagement: Math.round(source.engagement * 100),
        reads: source.readingWeight.toFixed(1),
        opens: source.opens.toFixed(1),
        impressions: source.impressions.toFixed(1),
        openRate: (sourceBaseline?.openRate ? source.openRate / sourceBaseline.openRate : 1).toFixed(2),
        stars: source.stars.toFixed(1),
        starWeight: source.starWeight.toFixed(2),
      })],
    },
    {
      key: "fresh",
      label: t("recommendation.breakdownFresh"),
      value: formatScorePoints(breakdown.freshnessScore),
      points: breakdown.freshnessScore,
      detail: age ? t("recommendation.breakdownFreshDetail", { age }) : t("recommendation.breakdownFreshUnknown"),
      notes: [t("recommendation.breakdownFreshFormula")],
    },
    {
      key: "saved",
      label: t("recommendation.breakdownSaved"),
      value: formatScorePoints(breakdown.savedBonus),
      points: breakdown.savedBonus,
      // The bonus is captured with the score until the next list refresh, so describe it rather than live saved state.
      detail: t(breakdown.savedBonus > 0 ? "recommendation.breakdownSavedYes" : "recommendation.breakdownSavedNo"),
    },
  ];
  return <>
    <section className="feedback" aria-labelledby="recommendation-reason-title">
      <header>
        <h3 id="recommendation-reason-title">{t("recommendation.reason")}</h3>
        <span>{t("recommendation.scoreLabel")} <b>{breakdown.score}</b> / 99</span>
      </header>
      {mode === "today"
        ? <p className="feedbackOrder">{t("recommendation.orderToday")} <span className="current">{t(SMART_FEED_TIER_LABELS[timeBucket] ?? SMART_FEED_TIER_LABELS[5])}</span><span className="current">{t(listedStatus === "unread" ? "recommendation.orderUnread" : "recommendation.orderRead")}</span><span className="current">{t("recommendation.orderScore", { score: breakdown.score })}</span><span>{t("recommendation.orderTime")}</span></p>
        : <p className="feedbackOrder">{t(mode === "updated" ? "recommendation.orderByChanged" : "recommendation.orderByPublished")}</p>}
      <div className="feedbackBar" aria-hidden="true">{rows.filter((row) => row.points > 0).map((row) => <i key={row.key} className={row.key} style={{ width: `${row.points / 99 * 100}%` }} />)}</div>
      <table>
        <tbody>
          {rows.map((row) => <tr key={row.key} className={row.points > 0 ? undefined : "zero"}>
            <th scope="row"><i className={row.key} aria-hidden="true" />{row.label}</th>
            <td>{row.value}</td>
            <td>{row.detail}{row.notes?.map((note) => <small key={note}>{note}</small>)}</td>
          </tr>)}
          <tr className="total">
            <th scope="row">{t("recommendation.breakdownTotal")}</th>
            <td>{breakdown.score}</td>
            <td>{t("recommendation.breakdownTotalDetail", { raw: Number(breakdown.unclampedScore.toFixed(1)) })}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </>;
}

/**
 * Article end for an entry in Read later: the decision to save it or let it
 * go, each opening the next entry in the queue, and that entry as a preview.
 * A saved link whose tag was removed can be put back.
 */
function ReadLaterTicket({
  story,
  tagged,
  next,
  onSave,
  onRemove,
  onOpenNext,
  onPutBack,
  t,
}: {
  story: Story;
  tagged: boolean;
  /** The Read later entry that follows this one, or null when it is the last. */
  next: Story | null;
  onSave: () => void;
  onRemove: () => void;
  onOpenNext: () => void;
  onPutBack: () => void;
  t: TFunction;
}) {
  const savedFrom = readLaterSourceFromTags(story.tags);
  return <section
    className={`readLaterTicket ${tagged ? "" : "untagged"}`}
    aria-labelledby="read-later-ticket-title"
    onKeyDown={keepButtonKeysFromReader}
  >
    <div className="readLaterStub">
      <h3 id="read-later-ticket-title"><i className="bi bi-ticket-perforated" aria-hidden="true" />{t("sidebar.later")}</h3>
      {savedFrom && <p className="readLaterFrom">{t("readLater.fromLink", { source: savedFrom })}</p>}
      {!tagged
        ? <p className="readLaterNote">{t(story.starred ? "readLater.nextStarred" : "readLater.nextRemoved")}</p>
        : next
          ? <button type="button" className="readLaterNext" onClick={onOpenNext}>
            <i className="bi bi-arrow-return-right" aria-hidden="true" />
            <span><small>{t("readLater.nextUp")}</small><b>{next.title}</b></span>
            <em>{t("feed.minutes", { count: next.reading_time || 1 })}</em>
          </button>
          : <div className="readLaterNext readLaterLast">
            <i className="bi bi-flag" aria-hidden="true" />
            <span><small>{t("readLater.nextUp")}</small><b>{t("readLater.queueEnd")}</b></span>
          </div>}
    </div>
    <div className="readLaterTear">
      {!tagged
        ? <button type="button" onClick={onPutBack}><i className="bi bi-bookmark-plus" aria-hidden="true" />{t("readLater.putBack")}</button>
        : <>
          {story.starred
            ? <span className="readLaterStarred"><i className="bi bi-star-fill" aria-hidden="true" />{t("reader.saved")}</span>
            : <button type="button" className="keep" onClick={onSave}>
              <span><i className="bi bi-star-fill" aria-hidden="true" />{t("readLater.saveShort")}</span>
              <small>{t(next ? "readLater.thenNext" : "readLater.thenFinish")}</small>
            </button>}
          <button type="button" onClick={onRemove}>
            <span><i className="bi bi-x-lg" aria-hidden="true" />{t("readLater.removeShort")}</span>
            <small>{t(next ? "readLater.thenNext" : "readLater.thenFinish")}</small>
          </button>
        </>}
    </div>
  </section>;
}
type AiSettingsStatus = { tone: "pending" | "success" | "error"; message: string } | null;

const AI_EFFORT_LABELS: Record<AiEffort, string> = { low: "ai.effortLow", medium: "ai.effortMedium", high: "ai.effortHigh" };

const AI_STATUS_ICONS ={ pending: "bi-arrow-repeat", success: "bi-check-circle", error: "bi-exclamation-triangle" } as const;

/** Inline, persistent feedback for the AI settings tab. */
function AiStatusLine({ status }: { status: AiSettingsStatus }) {
  const line = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (status) line.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [status]);
  return <p ref={line} className={`webDavStatus aiStatus ${status ? status.tone : "empty"}`} role="status" aria-live="polite">
    {status && <><i className={`bi ${AI_STATUS_ICONS[status.tone]}`} aria-hidden="true" /> {status.message}</>}
  </p>;
}


/**
 * Sidebar metadata is re-read on every load. Keeping the previous array when it
 * is unchanged stops dependent effects and memos from recomputing for nothing.
 */
function sameCatalogList<T>(current: T[], next: T[]) {
  return current === next || sameJsonValue(current, next);
}

type EventDraft = Omit<ReadingEvent, "id" | "updatedAt"> & { id?: string };
type WebDavSyncStatus = {
  state: "idle" | "syncing" | "success" | "error";
  syncedAt?: string;
  message?: string;
};

function defaultWebDavClientName() {
  const browser = navigator.userAgent.includes("Safari") && !navigator.userAgent.includes("Chrome") ? "Safari" : "Browser";
  const platform = navigator.userAgent.includes("Mac") ? "macOS" : navigator.platform || "Device";
  return `${browser} · ${platform}`;
}

function SettingsDialog({
  config,
  feeds,
  referrerScope,
  imageProxyAvailable,
  events,
  settings,
  timeZone,
  timeZoneSource,
  sourceAffinities,
  sourceBaseline,
  topicAffinities,
  exposures,
  starredCount,
  onClose,
  onSettingsChange,
  onImageModeChange,
  onEventsChange,
  onExportRecommendationData,
  webDavConfig,
  webDavStatus,
  onSaveWebDav,
  onSyncWebDav,
  onDisconnectWebDav,
  aiConfig,
  aiLanguage,
  onSaveAi,
  onDisconnectAi,
  onAiResultsCleared,
  onDisconnect,
  onSyncEntries,
  onResetSync,
  syncBusy,
  notify,
}: {
  config: ConnectionConfig;
  feeds: Feed[];
  referrerScope: string;
  imageProxyAvailable: boolean;
  events: ReadingEvent[];
  settings: ProfileSettings;
  timeZone: string;
  timeZoneSource: "miniflux" | "browser";
  sourceAffinities: Map<number, SourceAffinity>;
  sourceBaseline: SourceBaseline | null;
  topicAffinities: Map<string, TopicAffinity>;
  exposures: RankingExposure[];
  starredCount: number;
  onClose: () => void;
  onSettingsChange: (settings: ProfileSettings) => void;
  onImageModeChange: (feedId?: number) => void;
  onEventsChange: (events: ReadingEvent[]) => void;
  onExportRecommendationData: () => void;
  webDavConfig: WebDavConfig | null;
  webDavStatus: WebDavSyncStatus;
  onSaveWebDav: (config: WebDavConfig) => Promise<boolean>;
  onSyncWebDav: () => Promise<boolean>;
  onDisconnectWebDav: () => Promise<void>;
  aiConfig: AiConfig | null;
  aiLanguage: AiTargetLanguage;
  onSaveAi: (config: AiConfig) => void;
  onDisconnectAi: () => Promise<void>;
  onAiResultsCleared: () => void;
  onDisconnect: () => void;
  onSyncEntries: () => Promise<void>;
  onResetSync: () => Promise<void>;
  syncBusy: boolean;
  notify: (message: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<"general" | "sync" | "feeds" | "recommendation" | "ai">("general");
  const [aiDraft, setAiDraft] = useState<AiConfig>(() => aiConfig ?? {
    provider: "openai",
    ...AI_PROVIDER_DEFAULTS.openai,
    apiKey: "",
  });
  const [aiTesting, setAiTesting] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiSettingsStatus>(null);
  const [aiLanguageStatus, setAiLanguageStatus] = useState<AiSettingsStatus>(null);
  const [aiResultsStatus, setAiResultsStatus] = useState<AiSettingsStatus>(null);
  const [aiModels, setAiModels] = useState<AiModelOption[]>([]);
  const [aiModelsLoading, setAiModelsLoading] = useState(false);
  const [aiStats, setAiStats] = useState<{ count: number; bytes: number } | null>(null);
  const [selectedFeedId, setSelectedFeedId] = useState<number | null>(null);
  const [resetting, setResetting] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [eventQuery, setEventQuery] = useState("");
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [webDavDraft, setWebDavDraft] = useState<WebDavConfig>(() => webDavConfig ?? {
    url: "",
    username: "",
    password: "",
    clientName: defaultWebDavClientName(),
    intervalMinutes: 15,
  });
  const [webDavSaving, setWebDavSaving] = useState(false);
  const profileWriteInFlight = useRef(false);
  const currentSettings = useRef(settings);

  useEffect(() => { currentSettings.current = settings; }, [settings]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  const saveProfileChange = async (
    change: (current: ProfileSettings) => ProfileSettings,
    failure: string,
    report: (message: string) => void = notify,
  ) => {
    try {
      const result = await runExclusive(profileWriteInFlight, async () => {
        setProfileSaving(true);
        try {
          const next = change(currentSettings.current);
          await saveProfileSettings(next);
          currentSettings.current = next;
          onSettingsChange(next);
        } finally {
          setProfileSaving(false);
        }
      });
      if (!result.started) report(t("settings.saving"));
      return result.started;
    } catch {
      report(failure);
      return false;
    }
  };

  const setTheme = async (theme: ThemeName) => {
    await saveProfileChange(
      (current) => ({ ...current, theme, updatedAt: new Date().toISOString() }),
      t("settings.themeSaveFailed"),
    );
  };

  const setLanguage = async (language: SupportedLanguage) => {
    const saved = await saveProfileChange(
      (current) => ({ ...current, language, updatedAt: new Date().toISOString() }),
      t("settings.languageSaveFailed"),
    );
    if (saved) await i18n.changeLanguage(language);
  };

  const setShowFeedArticleCount = async (showFeedArticleCount: boolean) => {
    await saveProfileChange(
      (current) => ({ ...current, showFeedArticleCount, updatedAt: new Date().toISOString() }),
      t("settings.feedArticleCountSaveFailed"),
    );
  };

  const setMarkReadOnScroll = async (markReadOnScroll: boolean) => {
    await saveProfileChange(
      (current) => ({ ...current, markReadOnScroll, updatedAt: new Date().toISOString() }),
      t("settings.markReadOnScrollSaveFailed"),
    );
  };

  const setTodayWindowDays = async (todayWindowDays: TodayWindowDays) => {
    await saveProfileChange(
      (current) => ({ ...current, todayWindowDays, updatedAt: new Date().toISOString() }),
      t("settings.todayWindowSaveFailed"),
    );
  };

  const setShowTodayTimeTiers = async (showTodayTimeTiers: boolean) => {
    await saveProfileChange(
      (current) => ({ ...current, showTodayTimeTiers, updatedAt: new Date().toISOString() }),
      t("settings.todayTimeTiersSaveFailed"),
    );
  };

  const setMinifluxSyncInterval = async (
    field: "incrementalSyncIntervalMinutes" | "fullSyncIntervalMinutes",
    interval: MinifluxSyncInterval,
  ) => {
    await saveProfileChange(
      (current) => ({ ...current, [field]: interval, updatedAt: new Date().toISOString() }),
      t("sync.intervalSaveFailed"),
    );
  };

  const setDefaultImageMode = async (mode: ImageLoadingMode) => {
    if (!referrerScope) return;
    const saved = await saveProfileChange((current) => ({
      ...current,
      imageLoadingPreferences: updateDefaultImageLoadingMode(
        current.imageLoadingPreferences,
        referrerScope,
        mode,
      ),
      updatedAt: new Date().toISOString(),
    }), t("settings.imageSaveFailed"));
    if (saved) onImageModeChange();
  };

  const setFeedImageMode = async (feedId: number, value: string) => {
    if (!referrerScope) return;
    const mode = value === "inherit" ? null : value as ImageLoadingMode;
    const saved = await saveProfileChange((current) => ({
      ...current,
      imageLoadingPreferences: updateFeedImageLoadingMode(
        current.imageLoadingPreferences,
        referrerScope,
        feedId,
        mode,
      ),
      updatedAt: new Date().toISOString(),
    }), t("settings.imageSaveFailed"));
    if (saved) onImageModeChange(feedId);
  };

  const resetSync = async () => {
    if (!window.confirm(t("sync.resetConfirm"))) return;
    setResetting(true);
    try {
      await onResetSync();
    } finally {
      setResetting(false);
    }
  };

  const saveWebDav = async () => {
    if (!webDavDraft.url.trim() || !webDavDraft.clientName.trim()) {
      notify(t("webdav.missingFields"));
      return;
    }
    setWebDavSaving(true);
    try {
      await onSaveWebDav({
        ...webDavDraft,
        url: webDavDraft.url.trim(),
        clientName: webDavDraft.clientName.trim(),
      });
    } finally {
      setWebDavSaving(false);
    }
  };

  const disconnectWebDav = async () => {
    await onDisconnectWebDav();
    setWebDavDraft({
      url: "",
      username: "",
      password: "",
      clientName: defaultWebDavClientName(),
      intervalMinutes: 15,
    });
  };

  useEffect(() => {
    if (tab !== "ai") return;
    let cancelled = false;
    void getAiResultStats().then((stats) => {
      if (!cancelled) setAiStats(stats);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [tab]);

  /** Draft edits make an earlier test or save result stale. */
  const updateAiDraft = (patch: Partial<AiConfig>) => {
    setAiDraft((current) => ({ ...current, ...patch }));
    setAiStatus(null);
  };

  const changeAiProvider = (provider: AiProvider) => {
    const previous = AI_PROVIDER_DEFAULTS[aiDraft.provider];
    setAiModels([]);
    updateAiDraft({
      provider,
      baseURL: !aiDraft.baseURL.trim() || aiDraft.baseURL === previous.baseURL ? AI_PROVIDER_DEFAULTS[provider].baseURL : aiDraft.baseURL,
      model: !aiDraft.model.trim() || aiDraft.model === previous.model ? AI_PROVIDER_DEFAULTS[provider].model : aiDraft.model,
    });
  };

  const validAiDraft = (requireModel = true) => {
    const next = { ...aiDraft, baseURL: aiDraft.baseURL.trim(), apiKey: aiDraft.apiKey.trim(), model: aiDraft.model.trim() };
    if (!next.baseURL || (requireModel && !next.model) || (next.provider === "anthropic" && !next.apiKey)) {
      setAiStatus({ tone: "error", message: t("ai.missingFields") });
      return null;
    }
    return next;
  };

  /** Fills the model suggestions; `quiet` keeps failures silent for background refreshes. */
  const loadAiModels = async (draftConfig: AiConfig, quiet = false) => {
    setAiModelsLoading(true);
    if (!quiet) setAiStatus({ tone: "pending", message: t("ai.loadingModels") });
    try {
      const models = await listAiModels(draftConfig, AbortSignal.timeout(30_000));
      setAiModels(models);
      if (!quiet) {
        setAiStatus(models.length
          ? { tone: "success", message: t("ai.modelsLoaded", { count: models.length }) }
          : { tone: "error", message: t("ai.modelsEmpty") });
      }
    } catch (cause) {
      if (quiet) return;
      setAiStatus({
        tone: "error",
        message: cause instanceof AiRequestError && (cause.status === 404 || cause.status === 405)
          ? t("ai.modelsUnavailable")
          : aiErrorMessage(cause, t),
      });
    } finally {
      setAiModelsLoading(false);
    }
  };

  const requestAiModels = () => {
    const next = validAiDraft(false);
    if (next) void loadAiModels(next);
  };

  const saveAi = () => {
    const next = validAiDraft();
    if (!next) return;
    onSaveAi(next);
    setAiDraft(next);
    setAiStatus({ tone: "success", message: t("ai.saved") });
  };

  const testAi = async () => {
    const next = validAiDraft();
    if (!next) return;
    setAiTesting(true);
    setAiStatus({ tone: "pending", message: t("ai.testing") });
    if (!aiModels.length) void loadAiModels(next, true);
    try {
      await streamAiCompletion(next, connectionTestPrompt(), { signal: AbortSignal.timeout(60_000) });
      setAiStatus({ tone: "success", message: t("ai.testSucceeded", { model: next.model }) });
    } catch (cause) {
      setAiStatus({ tone: "error", message: aiErrorMessage(cause, t) });
    } finally {
      setAiTesting(false);
    }
  };

  const disconnectAi = async () => {
    if (!window.confirm(t("ai.disconnectConfirm"))) return;
    await onDisconnectAi();
    setAiDraft({ provider: "openai", ...AI_PROVIDER_DEFAULTS.openai, apiKey: "" });
    setAiModels([]);
    setAiStats({ count: 0, bytes: 0 });
    setAiStatus(null);
  };

  const clearSavedAiResults = async () => {
    if (!window.confirm(t("ai.clearResultsConfirm"))) return;
    try {
      await clearAiResults();
      onAiResultsCleared();
      setAiStats({ count: 0, bytes: 0 });
      setAiResultsStatus({ tone: "success", message: t("ai.resultsCleared") });
    } catch {
      setAiResultsStatus({ tone: "error", message: t("ai.clearResultsFailed") });
    }
  };

  const setTranslationLanguage = async (value: string) => {
    setAiLanguageStatus(null);
    await saveProfileChange((current) => {
      const next: ProfileSettings = { ...current, updatedAt: new Date().toISOString() };
      if (value) next.translationLanguage = value as AiTargetLanguage;
      else delete next.translationLanguage;
      return next;
    }, t("ai.languageSaveFailed"), (message) => setAiLanguageStatus({ tone: "error", message }));
  };

  const saveEvent = async () => {
    if (!draft || !draft.title.trim() || !draft.source.trim()) {
      notify(t("recommendation.missingFields"));
      return;
    }
    const openedAt = normalizeReadingEventOpenedAt(draft.openedAt);
    if (!openedAt) {
      notify(t("recommendation.invalidOpenedAt"));
      return;
    }
    const now = new Date().toISOString();
    const event: ReadingEvent = {
      ...draft,
      id: draft.id ?? crypto.randomUUID(),
      title: draft.title.trim(),
      source: draft.source.trim(),
      terms: draft.terms.map((term) => term.trim().toLowerCase()).filter(Boolean),
      openedAt,
      activeSeconds: Math.max(0, Number(draft.activeSeconds) || 0),
      scrollDepth: Math.max(0, Math.min(1, Number(draft.scrollDepth) || 0)),
      updatedAt: now,
    };
    await putReadingEvent(event);
    onEventsChange(draft.id
      ? events.map((item) => item.id === event.id ? event : item)
      : [...events, event]);
    setDraft(null);
    notify(draft.id ? t("recommendation.eventUpdated") : t("recommendation.eventAdded"));
  };

  const removeEvent = async (event: ReadingEvent) => {
    if (!window.confirm(t("recommendation.deleteConfirm", { title: event.title }))) return;
    await deleteReadingEvent(event.id);
    onEventsChange(events.filter((item) => item.id !== event.id));
    if (draft?.id === event.id) setDraft(null);
    notify(t("recommendation.eventDeleted"));
  };

  const validEvents = events.filter(isEngagedReadingEvent);
  const averageSeconds = events.length
    ? Math.round(events.reduce((sum, event) => sum + event.activeSeconds, 0) / events.length)
    : 0;
  const averageDepth = events.length
    ? Math.round(events.reduce((sum, event) => sum + event.scrollDepth, 0) / events.length * 100)
    : 0;
  const sourceName = new Map<number, string>();
  events.forEach((event) => sourceName.set(event.feedId, event.source));
  feeds.forEach((feed) => sourceName.set(feed.id, feed.title));
  const topSources = [...sourceAffinities.values()]
    .sort((a, b) => b.relativeAffinity - a.relativeAffinity || a.feedId - b.feedId)
    .slice(0, 12);
  const topTopics = [...topicAffinities.values()].sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term)).slice(0, 20);
  const diagnostics = recommendationDiagnostics(exposures, events);
  const selectedTermsByEntry = useMemo(() => selectedTopicTermsByEntry(events), [events]);
  const normalizedEventQuery = eventQuery.trim().toLowerCase();
  const matchingEvents = [...events]
    .filter((event) => !normalizedEventQuery || `${event.title} ${event.source} ${event.terms.join(" ")}`.toLowerCase().includes(normalizedEventQuery))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const shownEvents = normalizedEventQuery ? matchingEvents : matchingEvents.slice(0, 30);
  const sortedFeeds = [...feeds]
    .sort((a, b) => `${a.category?.title ?? ""}\n${a.title}`.localeCompare(`${b.category?.title ?? ""}\n${b.title}`, i18n.resolvedLanguage ?? "en"));
  const selectedFeed = sortedFeeds.find((feed) => feed.id === selectedFeedId) ?? sortedFeeds[0] ?? null;

  return (
    <div className="settingsBackdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="settingsDialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header>
          <div><small>{t("settings.eyebrow")}</small><h2 id="settings-title">{t("settings.title")}</h2></div>
          <button onClick={onClose} aria-label={t("settings.close")}>×</button>
        </header>
        <nav className="settingsTabs" aria-label={t("settings.categories")}>
          <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}>{t("settings.general")}</button>
          <button className={tab === "sync" ? "active" : ""} onClick={() => setTab("sync")}>{t("settings.sync")}</button>
          <button className={tab === "feeds" ? "active" : ""} onClick={() => setTab("feeds")}>{t("settings.feeds")}</button>
          <button className={tab === "recommendation" ? "active" : ""} onClick={() => setTab("recommendation")}>{t("settings.recommendation")} <span>{events.length}</span></button>
          <button className={tab === "ai" ? "active" : ""} onClick={() => setTab("ai")}>{t("settings.ai")}</button>
        </nav>

        <div className="settingsDialogBody">
          {tab === "general" && <>
            <section>
              <div className="settingTitle"><div><h3>{t("theme.appearance")}</h3><p>{t("theme.description")}</p></div></div>
              <div className="themeGrid">
                {(["day", "night"] as ThemeName[]).map((theme) => (
                  <button key={theme} disabled={profileSaving} className={settings.theme === theme ? "themeCard selected" : "themeCard"} onClick={() => void setTheme(theme)}>
                    <i className={`themeSwatch ${theme}`}><b /><b /><b /></i>
                    <strong>{t(`theme.${theme}`)}</strong>
                    <small>{t(`theme.${theme}Hint`)}</small>
                  </button>
                ))}
              </div>
            </section>
            <section>
              <div className="settingTitle"><div><h3>{t("language.label")}</h3><p>{t("language.description")}</p></div></div>
              <div className="settingsForm">
                <label>
                  <span>{t("language.label")}</span>
                  <select disabled={profileSaving} value={settings.language ?? i18n.resolvedLanguage ?? "en"} onChange={(event) => void setLanguage(event.target.value as SupportedLanguage)}>
                    {SUPPORTED_LANGUAGES.map((language) => <option key={language} value={language}>{t(`language.${language}`)}</option>)}
                  </select>
                </label>
              </div>
            </section>
            <section>
              <label className="settingToggle">
                <span><strong>{t("settings.feedArticleCount")}</strong><small>{t("settings.feedArticleCountHint")}</small></span>
                <input
                  type="checkbox"
                  checked={settings.showFeedArticleCount}
                  disabled={profileSaving}
                  onChange={(event) => void setShowFeedArticleCount(event.target.checked)}
                />
                <i aria-hidden="true" />
              </label>
            </section>
            <section>
              <label className="settingToggle">
                <span><strong>{t("settings.markReadOnScroll")}</strong><small>{t("settings.markReadOnScrollHint")}</small></span>
                <input
                  type="checkbox"
                  checked={settings.markReadOnScroll}
                  disabled={profileSaving}
                  onChange={(event) => void setMarkReadOnScroll(event.target.checked)}
                />
                <i aria-hidden="true" />
              </label>
            </section>
            <section>
              <div className="settingTitle"><div><h3>{t("settings.todayWindow")}</h3><p>{t("settings.todayWindowHint")}</p></div></div>
              <div className="settingsForm">
                <label>
                  <span>{t("settings.todayWindow")}</span>
                  <select disabled={profileSaving} value={settings.todayWindowDays} onChange={(event) => void setTodayWindowDays(Number(event.target.value) as TodayWindowDays)}>
                    {TODAY_WINDOW_DAY_OPTIONS.map((days) => <option key={days} value={days}>{days ? t("settings.todayWindowDays", { count: days }) : t("settings.todayWindowAll")}</option>)}
                  </select>
                </label>
              </div>
            </section>
            <section>
              <label className="settingToggle">
                <span><strong>{t("settings.todayTimeTiers")}</strong><small>{t("settings.todayTimeTiersHint")}</small></span>
                <input
                  type="checkbox"
                  checked={settings.showTodayTimeTiers}
                  disabled={profileSaving}
                  onChange={(event) => void setShowTodayTimeTiers(event.target.checked)}
                />
                <i aria-hidden="true" />
              </label>
            </section>
            <section className="privacyBox">
              <strong>{t("settings.localBoundary")}</strong>
              <p>{t("settings.localBoundaryHint")}</p>
            </section>
          </>}

          {tab === "sync" && <>
            <section>
              <div className="settingTitle">
                <div><h3>{t("sync.title")}</h3><p>{t("sync.description")}</p></div>
                <span>{t("sync.connected")}</span>
              </div>
              <div className="settingsForm minifluxSettings">
                <label><span>{t("sync.server")}</span><input value={config.url} readOnly /></label>
                <label className="timeZoneSetting"><span>{t("sync.timeZone")}</span><input value={timeZone} readOnly /><small>{t(timeZoneSource === "miniflux" ? "sync.timeZoneMinifluxHint" : "sync.timeZoneBrowserHint")}</small></label>
                <div>
                  {(["incrementalSyncIntervalMinutes", "fullSyncIntervalMinutes"] as const).map((field) => (
                    <label key={field}>
                      <span>{t(field === "incrementalSyncIntervalMinutes" ? "sync.incrementalInterval" : "sync.fullInterval")}</span>
                      <select
                        disabled={profileSaving}
                        value={settings[field]}
                        onChange={(event) => void setMinifluxSyncInterval(field, Number(event.target.value) as MinifluxSyncInterval)}
                      >
                        <option value={0}>{t("sync.intervalManual")}</option>
                        <option value={30}>{t("sync.intervalMinutes", { count: 30 })}</option>
                        <option value={60}>{t("sync.intervalOneHour")}</option>
                        <option value={120}>{t("sync.intervalHours", { count: 2 })}</option>
                        <option value={240}>{t("sync.intervalHours", { count: 4 })}</option>
                        <option value={480}>{t("sync.intervalHours", { count: 8 })}</option>
                      </select>
                    </label>
                  ))}
                </div>
                <div className="settingsActions">
                  <button className="primary" disabled={syncBusy} onClick={() => void onSyncEntries()}>{t("sync.fullNow")}</button>
                </div>
                <label className="syncSelectSetting imageDefaultMode">
                  <span>{t("settings.imageDefault")}</span>
                  <select
                    disabled={profileSaving || !referrerScope}
                    value={settings.imageLoadingPreferences[referrerScope]?.defaultMode === "proxy" && !imageProxyAvailable
                      ? "direct-no-referrer"
                      : settings.imageLoadingPreferences[referrerScope]?.defaultMode ?? "direct-no-referrer"}
                    onChange={(event) => void setDefaultImageMode(event.target.value as ImageLoadingMode)}
                  >
                    <option value="direct-no-referrer">{t("settings.imageModeDirectNoReferrer")}</option>
                    <option value="direct-origin">{t("settings.imageModeDirectOrigin")}</option>
                    {imageProxyAvailable && <option value="proxy">{t("settings.imageModeProxy")}</option>}
                  </select>
                  <small>{imageProxyAvailable ? t("settings.imageDefaultHint") : t("settings.imageProxyUnavailable")}</small>
                </label>
                <div className="syncDataActions">
                  <div><strong>{t("sync.resetTitle")}</strong><p>{t("sync.resetHint")}</p></div>
                  <button className="dangerAction" disabled={syncBusy || resetting} onClick={() => void resetSync()}>{resetting ? t("sync.resetting") : t("sync.resetData")}</button>
                </div>
                <button className="disconnect" disabled={profileSaving} onClick={onDisconnect}>{t("sync.disconnect")}</button>
              </div>
            </section>
            <section className="webDavSettings">
              <div className="settingTitle">
                <div><h3>{t("webdav.title")}</h3><p>{t("webdav.description")}</p></div>
                <span>{webDavConfig ? t("webdav.connected") : t("webdav.notConfigured")}</span>
              </div>
              <div className="settingsForm">
                <label><span>{t("webdav.url")}</span><input type="url" value={webDavDraft.url} placeholder="https://dav.example.com/readflux/" onChange={(event) => setWebDavDraft({ ...webDavDraft, url: event.target.value })} /></label>
                <div>
                  <label><span>{t("webdav.username")}</span><input autoComplete="username" value={webDavDraft.username} onChange={(event) => setWebDavDraft({ ...webDavDraft, username: event.target.value })} /></label>
                  <label><span>{t("webdav.password")}</span><input type="password" autoComplete="current-password" value={webDavDraft.password} onChange={(event) => setWebDavDraft({ ...webDavDraft, password: event.target.value })} /></label>
                </div>
                <div>
                  <label><span>{t("webdav.clientName")}</span><input value={webDavDraft.clientName} onChange={(event) => setWebDavDraft({ ...webDavDraft, clientName: event.target.value })} /></label>
                  <label><span>{t("webdav.interval")}</span><select value={webDavDraft.intervalMinutes} onChange={(event) => setWebDavDraft({ ...webDavDraft, intervalMinutes: Number(event.target.value) as WebDavSyncInterval })}>
                    <option value={0}>{t("webdav.intervalOff")}</option>
                    <option value={5}>{t("webdav.intervalMinutes", { count: 5 })}</option>
                    <option value={15}>{t("webdav.intervalMinutes", { count: 15 })}</option>
                    <option value={30}>{t("webdav.intervalMinutes", { count: 30 })}</option>
                    <option value={60}>{t("webdav.intervalHour")}</option>
                  </select></label>
                </div>
                <p className={`webDavStatus ${webDavStatus.state}`}>
                  {webDavStatus.state === "syncing" ? t("webdav.syncing")
                    : webDavStatus.state === "error" ? webDavStatus.message ?? t("webdav.failed")
                      : webDavStatus.syncedAt ? t("webdav.lastSynced", { time: formatZonedDateTime(webDavStatus.syncedAt, timeZone) })
                        : t("webdav.neverSynced")}
                </p>
                <div className="settingsActions webDavActions">
                  {webDavConfig && <button disabled={webDavStatus.state === "syncing" || webDavSaving} onClick={() => void onSyncWebDav()}>{t("webdav.syncNow")}</button>}
                  <button className="primary" disabled={webDavStatus.state === "syncing" || webDavSaving} onClick={() => void saveWebDav()}>{webDavSaving ? t("webdav.testing") : t("webdav.save")}</button>
                </div>
                {webDavConfig && <button className="disconnect" disabled={webDavStatus.state === "syncing" || webDavSaving} onClick={() => void disconnectWebDav()}>{t("webdav.disconnect")}</button>}
              </div>
            </section>
          </>}

          {tab === "ai" && <div className="aiSettings">
            <section>
              <div className="settingTitle">
                <div><h3>{t("ai.providerTitle")}</h3><p>{t("ai.providerDescription")}</p></div>
                <span>{aiConfig ? t("ai.connected") : t("ai.notConfigured")}</span>
              </div>
              <div className="settingsForm">
                <label><span>{t("ai.provider")}</span><select value={aiDraft.provider} onChange={(event) => changeAiProvider(event.target.value as AiProvider)}>
                  <option value="openai">{t("ai.providerOpenAI")}</option>
                  <option value="anthropic">{t("ai.providerAnthropic")}</option>
                </select></label>
                <label><span>{t("ai.baseURL")}</span><input type="url" value={aiDraft.baseURL} placeholder={AI_PROVIDER_DEFAULTS[aiDraft.provider].baseURL} onChange={(event) => { setAiModels([]); updateAiDraft({ baseURL: event.target.value }); }} /><small>{t(aiDraft.provider === "anthropic" ? "ai.baseURLHintAnthropic" : "ai.baseURLHintOpenAI")}</small></label>
                <label><span>{t("ai.apiKey")}</span><input type="password" value={aiDraft.apiKey} autoComplete="off" placeholder={aiDraft.provider === "openai" ? t("ai.apiKeyOptional") : undefined} onChange={(event) => updateAiDraft({ apiKey: event.target.value })} /><small>{t("ai.apiKeyHint")}</small></label>
                <div className="aiModelField">
                  <label htmlFor="ai-model"><span>{t("ai.model")}</span></label>
                  <div>
                    <input
                      id="ai-model"
                      value={aiDraft.model}
                      list={aiModels.length ? "ai-model-options" : undefined}
                      placeholder={aiDraft.provider === "anthropic" ? AI_PROVIDER_DEFAULTS.anthropic.model : "gpt-4.1-mini"}
                      autoComplete="off"
                      aria-describedby="ai-model-hint"
                      onChange={(event) => updateAiDraft({ model: event.target.value })}
                    />
                    <button type="button" disabled={aiModelsLoading} onClick={requestAiModels}>
                      <i className={`bi ${aiModelsLoading ? "bi-arrow-repeat" : "bi-list-ul"}`} aria-hidden="true" /> {aiModelsLoading ? t("ai.loadingModels") : t("ai.loadModels")}
                    </button>
                  </div>
                  <small id="ai-model-hint">{aiModels.length ? t("ai.modelsAvailable", { count: aiModels.length }) : t("ai.modelHint")}</small>
                  {aiModels.length > 0 && <datalist id="ai-model-options">
                    {aiModels.map((model) => <option key={model.id} value={model.id} label={model.label === model.id ? undefined : model.label} />)}
                  </datalist>}
                </div>
                <label>
                  <span>{t("ai.effort")}</span>
                  <select value={aiDraft.effort ?? ""} onChange={(event) => updateAiDraft({ effort: isAiEffort(event.target.value) ? event.target.value : undefined })}>
                    <option value="">{t("ai.effortDefault")}</option>
                    {AI_EFFORTS.map((effort) => <option key={effort} value={effort}>{t(AI_EFFORT_LABELS[effort])}</option>)}
                  </select>
                  <small>{t(aiDraft.provider === "anthropic" ? "ai.effortHintAnthropic" : "ai.effortHintOpenAI")}</small>
                </label>
                <div className="settingsActions">
                  <button disabled={aiTesting} onClick={() => void testAi()}><i className="bi bi-plug" aria-hidden="true" /> {aiTesting ? t("ai.testing") : t("ai.test")}</button>
                  <button className="primary" disabled={aiTesting} onClick={saveAi}>{t("ai.save")}</button>
                </div>
                <AiStatusLine status={aiStatus} />
                {aiConfig && <button className="disconnect" disabled={aiTesting} onClick={() => void disconnectAi()}>{t("ai.disconnect")}</button>}
              </div>
            </section>
            <section className="aiSettingsSection">
              <div className="settingTitle"><div><h3>{t("ai.translationTitle")}</h3><p>{t("ai.translationDescription")}</p></div></div>
              <div className="settingsForm">
                <label>
                  <span>{t("ai.targetLanguage")}</span>
                  <select disabled={profileSaving} value={settings.translationLanguage ?? ""} onChange={(event) => void setTranslationLanguage(event.target.value)}>
                    <option value="">{t("ai.interfaceLanguage", { language: aiLanguageLabel(aiLanguage, i18n.resolvedLanguage ?? "en") })}</option>
                    {AI_TARGET_LANGUAGES.map((language) => <option key={language} value={language}>{aiLanguageLabel(language, i18n.resolvedLanguage ?? "en")}</option>)}
                  </select>
                  <small>{t("ai.targetLanguageHint")}</small>
                </label>
                <AiStatusLine status={aiLanguageStatus} />
              </div>
            </section>
            <section className="aiSettingsSection">
              <div className="settingTitle">
                <div><h3>{t("ai.savedTitle")}</h3><p>{t("ai.savedDescription", { modifier: AI_FORCE_MODIFIER })}</p></div>
                {aiStats && <span>{t("ai.savedStats", {
                  count: aiStats.count,
                  size: new Intl.NumberFormat(i18n.resolvedLanguage ?? "en", { style: "unit", unit: "kilobyte", maximumFractionDigits: 1 }).format(aiStats.bytes / 1024),
                })}</span>}
              </div>
              <div className="settingsActions"><button disabled={!aiStats?.count} onClick={() => void clearSavedAiResults()}>{t("ai.clearResults")}</button></div>
              <AiStatusLine status={aiResultsStatus} />
            </section>
            <section className="privacyBox">
              <strong>{t("ai.privacyTitle")}</strong>
              <p>{t("ai.privacyContent", { host: aiHost(aiConfig?.baseURL ?? aiDraft.baseURL) })}</p>
              <p>{t("ai.privacyKey")}</p>
              <p>{t("ai.privacyNever")}</p>
            </section>
          </div>}

          {tab === "feeds" && <section className="feedSettingsSection">
            <div className="settingTitle"><div><h3>{t("settings.feedSettingsTitle")}</h3><p>{t("settings.feedSettingsHint")}</p></div></div>
            {selectedFeed && referrerScope ? <div className="feedSettingsLayout">
              <nav className="feedSettingsNav" aria-label={t("settings.feedList")}>
                {sortedFeeds.map((feed) => <button
                  key={feed.id}
                  type="button"
                  className={feed.id === selectedFeed.id ? "selected" : ""}
                  aria-current={feed.id === selectedFeed.id ? "true" : undefined}
                  onClick={() => setSelectedFeedId(feed.id)}
                >
                  <SourceIcon>{feed.title.slice(0, 1).toUpperCase()}</SourceIcon>
                  <span><strong>{feed.title}</strong><small>{feed.category?.title ?? t("settings.uncategorized")}</small></span>
                </button>)}
              </nav>
              <div className="feedSettingsInspector">
                <header>
                  <SourceIcon>{selectedFeed.title.slice(0, 1).toUpperCase()}</SourceIcon>
                  <div><h3>{selectedFeed.title}</h3><p>{selectedFeed.category?.title ?? t("settings.uncategorized")}</p></div>
                </header>
                <section>
                  <div className="settingTitle"><div><h3>{t("settings.imageCompatibility")}</h3><p>{t("settings.imageCompatibilityHint")}</p></div></div>
                  <label className="feedSettingRow">
                    <span>{t("settings.imageLoading")}</span>
                    <select
                      disabled={profileSaving}
                      value={settings.imageLoadingPreferences[referrerScope]?.feedModes[String(selectedFeed.id)] === "proxy" && !imageProxyAvailable
                        ? "inherit"
                        : settings.imageLoadingPreferences[referrerScope]?.feedModes[String(selectedFeed.id)] ?? "inherit"}
                      onChange={(event) => void setFeedImageMode(selectedFeed.id, event.target.value)}
                    >
                      <option value="inherit">{t("settings.imageModeInherit")}</option>
                      <option value="direct-no-referrer">{t("settings.imageModeDirectNoReferrer")}</option>
                      <option value="direct-origin">{t("settings.imageModeDirectOrigin")}</option>
                      {imageProxyAvailable && <option value="proxy">{t("settings.imageModeProxy")}</option>}
                    </select>
                  </label>
                </section>
              </div>
            </div> : <p className="feedSettingsEmpty">{feeds.length ? t("settings.preparingFeeds") : t("settings.noFeeds")}</p>}
          </section>}

          {tab === "recommendation" && <div className="recommendationData">
            <section className="dataIntro">
              <div><h3>{t("recommendation.title")}</h3><p>{t("recommendation.description")}</p><p>{t("recommendation.exportHint")}</p></div>
              <div className="settingsActions"><button disabled={webDavStatus.state === "syncing"} aria-describedby={webDavConfig ? "recommendation-webdav-status" : undefined} onClick={onExportRecommendationData}><i className="bi bi-download" aria-hidden="true" /> {t("recommendation.export")}</button></div>
            </section>
            {webDavConfig && <p id="recommendation-webdav-status" className={`webDavStatus ${webDavStatus.state}`} aria-live="polite">
              {webDavStatus.state === "syncing" ? t("recommendation.webDavSyncing")
                : webDavStatus.state === "error" ? `${webDavStatus.message ?? t("webdav.failed")} ${t("recommendation.webDavExportStale")}`
                  : webDavStatus.syncedAt ? t("recommendation.webDavLastSynced", { time: formatZonedDateTime(webDavStatus.syncedAt, timeZone) })
                    : t("recommendation.webDavNeverSynced")}
            </p>}
            <section className="metricGrid">
              <div><strong>{events.length}</strong><span>{t("recommendation.readingEvents")}</span></div>
              <div><strong>{validEvents.length}</strong><span>{t("recommendation.validEvents")}</span></div>
              <div><strong>{t("common.secondsShort", { count: averageSeconds })}</strong><span>{t("recommendation.averageForeground")}</span></div>
              <div><strong>{t("common.percent", { count: averageDepth })}</strong><span>{t("recommendation.averageDepth")}</span></div>
              <div><strong>{starredCount}</strong><span>{t("recommendation.saved")}</span></div>
              <div><strong>{diagnostics.exposureCount}</strong><span>{t("recommendation.exposures")}</span></div>
              <div><strong>{diagnostics.displayedCount}</strong><span>{t("recommendation.impressions")}</span></div>
              <div><strong>{diagnostics.attributedOpenCount}</strong><span>{t("recommendation.attributedOpens")}</span></div>
              <div><strong>{diagnostics.engagedOpenCount}</strong><span>{t("recommendation.engagedOpens")}</span></div>
              <div><strong>{diagnostics.clampedPercent.toFixed(1)}%</strong><span>{t("recommendation.saturation")}</span></div>
              <div><strong>{diagnostics.tiePercent.toFixed(1)}%</strong><span>{t("recommendation.tieRate")}</span></div>
              <div><strong>{diagnostics.seen.impressions}</strong><span>{t("recommendation.seenImpressions")}</span></div>
              <div><strong>{diagnostics.seen.openPercent.toFixed(1)}%</strong><span>{t("recommendation.seenOpenRate")}</span></div>
            </section>
            <section className="derivedData twoColumns">
              <div>
                <header><h3>{t("recommendation.sourceWeights")}</h3><small>{t("recommendation.sourceWeightsHint")}</small>{sourceBaseline && <small>{t("recommendation.sourceBaseline", {
                  engagement: Math.round(sourceBaseline.engagement * 100),
                })}</small>}</header>
                <div className="weightList">{topSources.length ? topSources.map((source) => <span key={source.feedId}>
                  <b>{sourceName.get(source.feedId) ?? `${t("common.feed")} ${source.feedId}`}</b>
                  <em>{t("recommendation.sourceAffinityValue", {
                    affinity: source.relativeAffinity.toFixed(2),
                    score: sourceScoreForAffinity(source.relativeAffinity).toFixed(1),
                    max: MAX_SOURCE_SCORE,
                  })}</em>
                  <small>{t("recommendation.sourceAffinityDetail", {
                    engagement: Math.round(source.engagement * 100),
                    reads: source.readingWeight.toFixed(1),
                    opens: source.opens.toFixed(1),
                    impressions: source.impressions.toFixed(1),
                    openRate: (sourceBaseline?.openRate ? source.openRate / sourceBaseline.openRate : 1).toFixed(2),
                    stars: source.stars.toFixed(1),
                    starWeight: source.starWeight.toFixed(2),
                  })}</small>
                </span>) : <p>{t("recommendation.noWeights")}</p>}</div>
              </div>
              <div>
                <header><h3>{t("recommendation.positiveTerms")}</h3><small>{t("recommendation.positiveTermsHint")}</small></header>
                <div className="weightList">{topTopics.length ? topTopics.map((topic) => <span key={topic.term}>
                  <b>{topic.term}</b>
                  <em>{t("recommendation.topicAffinityValue", { weight: topic.weight.toFixed(2), affinity: topic.relativeAffinity.toFixed(2) })}</em>
                  <small>{t("recommendation.topicAffinityDetail", {
                    engagement: Math.round(topic.engagement * 100),
                    reads: topic.readingWeight.toFixed(1),
                    opens: topic.opens.toFixed(1),
                    impressions: topic.impressions.toFixed(1),
                  })}</small>
                </span>) : <p>{t("recommendation.noKeywords")}</p>}</div>
              </div>
            </section>

            {draft && <section className="eventEditor">
              <header><div><h3>{draft.id ? t("recommendation.editEvent") : t("recommendation.addEvent")}</h3><small>{t("recommendation.editorHint")}</small></div><button onClick={() => setDraft(null)} aria-label={t("common.close")}>×</button></header>
              <div className="eventForm">
                <label className="wide"><span>{t("recommendation.articleTitle")}</span><input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
                <label><span>{t("recommendation.source")}</span><input value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value })} /></label>
                <label><span>{t("recommendation.openedAt")}</span><input type="datetime-local" value={draft.openedAt ? toZonedDateTimeInput(draft.openedAt, timeZone) : ""} onChange={(event) => setDraft({ ...draft, openedAt: event.target.value ? zonedDateTimeInputToIso(event.target.value, timeZone, draft.openedAt) : "" })} /></label>
                <label><span>{t("recommendation.entryId")}</span><input type="number" value={draft.entryId} onChange={(event) => setDraft({ ...draft, entryId: Number(event.target.value) })} /></label>
                <label><span>{t("recommendation.feedId")}</span><input type="number" value={draft.feedId} onChange={(event) => setDraft({ ...draft, feedId: Number(event.target.value) })} /></label>
                <label><span>{t("recommendation.foregroundSeconds")}</span><input type="number" min="0" value={draft.activeSeconds} onChange={(event) => setDraft({ ...draft, activeSeconds: Number(event.target.value) })} /></label>
                <label><span>{t("recommendation.scrollDepth")}</span><input type="number" min="0" max="1" step=".01" value={draft.scrollDepth} onChange={(event) => setDraft({ ...draft, scrollDepth: Number(event.target.value) })} /></label>
                <label><span>{t("recommendation.origin")}</span><select value={draft.origin} onChange={(event) => setDraft({ ...draft, origin: event.target.value as ReadingEvent["origin"] })}><option value="recommendation">{t("recommendation.originRecommendation")}</option><option value="feed">{t("recommendation.originFeed")}</option><option value="search">{t("recommendation.originSearch")}</option><option value="saved">{t("recommendation.originSaved")}</option></select></label>
                <label className="wide"><span>{t("recommendation.keywords")}</span><input value={draft.terms.join(", ")} onChange={(event) => setDraft({ ...draft, terms: event.target.value.split(",") })} /></label>
              </div>
              <footer><button onClick={() => setDraft(null)}>{t("common.cancel")}</button><button className="primaryAction" onClick={() => void saveEvent()}>{t("recommendation.saveRecord")}</button></footer>
            </section>}

            <section className="eventRecords">
              <header><div><h3>{t("recommendation.rawEvents")}</h3><small>{t("recommendation.rawEventsSummary", { shown: shownEvents.length, total: events.length })}</small></div><input value={eventQuery} onChange={(event) => setEventQuery(event.target.value)} placeholder={t("recommendation.searchPlaceholder")} /></header>
              <div className="eventTable">
                <div className="eventTableHead"><span>{t("recommendation.articleSource")}</span><span>{t("recommendation.behavior")}</span><span>{t("recommendation.signal")}</span><span /></div>
                {shownEvents.length ? shownEvents.map((event) => <div className="eventRow" key={`${event.remoteClientId ?? "local"}:${event.id}`}>
                  <span><strong>{event.title}</strong><small>{event.source} · {formatZonedDateTime(event.openedAt, timeZone)}{event.remoteClientName ? ` · ${event.remoteClientName}` : ""}</small></span>
                  <span><b>{t("common.secondsShort", { count: Math.round(event.activeSeconds) })}</b><small>{t("recommendation.scrollSummary", { depth: Math.round(event.scrollDepth * 100), origin: t(`recommendation.origin${event.origin[0].toUpperCase()}${event.origin.slice(1)}`) })}</small></span>
                  <span><b>{t(isEngagedReadingEvent(event) ? "recommendation.engagedRead" : "recommendation.briefRead")}</b><small>{[...(selectedTermsByEntry.get(event.entryId) ?? [])].join(" · ") || t("recommendation.noSelectedTopics")}</small><small>{t("recommendation.candidateSummary", { terms: event.terms.slice(0, 5).join(" · ") || t("recommendation.noTerms") })}</small></span>
                  <span>{event.remoteClientId
                    ? <small>{t("webdav.remoteReadOnly")}</small>
                    : <><button onClick={() => setDraft({ ...event })}>{t("common.edit")}</button><button className="danger" onClick={() => void removeEvent(event)}>{t("common.delete")}</button></>}</span>
                </div>) : <p className="noEvents">{t("recommendation.noMatchingEvents")}</p>}
              </div>
            </section>
          </div>}
        </div>
      </section>
    </div>
  );
}

function ConnectScreen({ onConnected }: { onConnected: (config: ConnectionConfig, settings: ProfileSettings) => void }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<LocalizedError | null>(null);

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const config = { url: url.trim().replace(/\/+$/, ""), apiKey: apiKey.trim() };
    setTesting(true);
    setError(null);
    try {
      await minifluxFetch(config, "/v1/me");
      saveConnection(config);
      const settings = await getProfileSettings();
      onConnected(config, settings);
    } catch (cause) {
      setError(cause instanceof TypeError
        ? { key: "connect.directFailed" }
        : errorDetails(cause, "connect.failed"));
    } finally {
      setTesting(false);
    }
  };

  return (
    <main className="onboarding" data-theme="day">
      <div className="onboardGlow" />
      <section className="connectCard">
        <div className="connectBrand"><span className="wave">▁▅█▃▇▂</span><strong>READFLUX</strong><small>{t("connect.tagline")}</small></div>
        <p className="eyebrow">{t("connect.eyebrow")}</p>
        <h1>{t("connect.headline").split("\n").map((line, index) => <span key={line}>{index > 0 && <br />}{line}</span>)}</h1>
        <p className="connectLead">{t("connect.lead")}</p>
        <form onSubmit={connect}>
          <label><span>{t("connect.url")}</span><input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://rss.example.com" autoComplete="url" /></label>
          <label><span>{t("connect.apiKey")}</span><input type="password" required value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={t("connect.apiKeyPlaceholder")} autoComplete="off" /></label>
          {error && <p className="formError">{t(error.key, { status: error.status })}</p>}
          <button className="connectButton" disabled={testing}>{testing ? t("connect.testing") : t("connect.submit")}</button>
        </form>
        <footer><span>{t("connect.noServer")}</span><span>{t("connect.keyBoundary")}</span></footer>
      </section>
      <aside className="connectAside">
        <div className="miniSignal"><i /><span>{t("connect.signalBasis")}</span><strong>{t("connect.realReading")}</strong></div>
        <div className="miniSignal"><i /><span>{t("connect.localProfile")}</span><strong>IndexedDB</strong></div>
        <div className="miniSignal"><i /><span>{t("connect.dataBoundary")}</span><strong>{t("connect.thisDevice")}</strong></div>
      </aside>
    </main>
  );
}

export default function App() {
  const { t, i18n } = useTranslation();
  const [config, setConfig] = useState<ConnectionConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [events, setEvents] = useState<ReadingEvent[]>([]);
  const [remoteEvents, setRemoteEvents] = useState<ReadingEvent[]>([]);
  const [exposures, setExposures] = useState<RankingExposure[]>([]);
  const [remoteExposures, setRemoteExposures] = useState<RankingExposure[]>([]);
  const [webDavConfig, setWebDavConfig] = useState<WebDavConfig | null>(null);
  const [webDavStatus, setWebDavStatus] = useState<WebDavSyncStatus>({ state: "idle" });
  const [aiConfig, setAiConfig] = useState<AiConfig | null>(() => getAiConfig());
  const [aiResultsEpoch, setAiResultsEpoch] = useState(0);
  const [settings, setSettings] = useState<ProfileSettings>({
    theme: "day",
    showFeedArticleCount: false,
    markReadOnScroll: true,
    todayWindowDays: DEFAULT_TODAY_WINDOW_DAYS,
    showTodayTimeTiers: true,
    imageLoadingPreferences: {},
    incrementalSyncIntervalMinutes: DEFAULT_INCREMENTAL_SYNC_INTERVAL,
    fullSyncIntervalMinutes: DEFAULT_FULL_SYNC_INTERVAL,
    updatedAt: new Date(0).toISOString(),
  });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [route, setRoute] = useState<AppRoute>(() => parseAppRoute(window.location.hash));
  const [mode, setMode] = useState<ListMode>("today");
  const [minifluxTimeZone, setMinifluxTimeZone] = useState<string>();
  const [todayClock, setTodayClock] = useState(() => Date.now());
  const timeZoneSelection = useMemo(
    () => selectTimeZone(minifluxTimeZone),
    [minifluxTimeZone],
  );
  const activeTimeZone = timeZoneSelection.timeZone;
  // Counts and new-article hints follow the clock, while the captured list keeps the window it was built with.
  const todayWindow = useMemo(
    () => ({ days: settings.todayWindowDays, now: todayClock, timeZone: activeTimeZone }),
    [activeTimeZone, settings.todayWindowDays, todayClock],
  );
  const todayWindowRef = useRef(todayWindow);
  useEffect(() => { todayWindowRef.current = todayWindow; }, [todayWindow]);
  const [topic, setTopic] = useState<Topic>(null);
  const [query] = useState("");
  const [hideReadByMode, setHideReadByMode] = useState<Record<ListMode, boolean>>({
    today: false,
    all: false,
    updated: false,
    saved: false,
    later: false,
  });
  const hideRead = unreadOnlyApplies(mode) && hideReadByMode[mode];
  const [listReadSnapshot, setListReadSnapshot] = useState<Map<number, Entry["status"]>>(new Map());
  const [sourceSnapshot, setSourceSnapshot] = useState<{
    statuses: Map<number, Entry["status"]>;
    labels: EntryLabels;
  }>(() => ({ statuses: new Map(), labels: new Map() }));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [markAllReadOpen, setMarkAllReadOpen] = useState(false);
  const [markAllReadPosition, setMarkAllReadPosition] = useState({ top: 0, left: 0, arrowLeft: 0 });
  const [topicSelection, setTopicSelection] = useState<TopicSelection | null>(null);
  const [linkMenu, setLinkMenu] = useState<LinkMenu | null>(null);
  const [readLaterSaving, setReadLaterSaving] = useState<Set<string>>(() => new Set());
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [listWidth, setListWidth] = useState(430);
  const [subscriptionsCollapsed, setSubscriptionsCollapsed] = useState(
    () => readStoredBoolean("readflux.sidebar.subscriptions-collapsed"),
  );
  const [collapsedCategories, setCollapsedCategories] = useState<Set<number>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const saved = JSON.parse(localStorage.getItem("readflux.sidebar.collapsed-categories") ?? "[]") as number[];
      return new Set(saved.filter(Number.isFinite));
    } catch {
      localStorage.removeItem("readflux.sidebar.collapsed-categories");
      return new Set();
    }
  });
  const [feedIcons, setFeedIcons] = useState<Map<number, string>>(new Map());
  const [mobileView, setMobileView] = useState<"sources" | "list" | "reader">("list");
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [contentLoadingId, setContentLoadingId] = useState<number | null>(null);
  const [contentError, setContentError] = useState<{ id: number; error: LocalizedError } | null>(null);
  const [error, setError] = useState<LocalizedError | null>(null);
  const [pendingNew, setPendingNew] = useState(0);
  const [activeCandidates, setActiveCandidates] = useState<{ entryId: number; terms: string[]; loading: boolean } | null>(null);
  const [entryLabels, setEntryLabels] = useState<EntryLabels>(() => new Map());
  // The version last read of the open article, while it shows what changed.
  const [changeBase, setChangeBase] = useState<EntryRevision | null>(null);
  // Counts opened articles, so a revision loads only into the reading that asked for it.
  const changeBaseRequest = useRef(0);
  const [listOrderVersion, setListOrderVersion] = useState(0);
  const [renderedStoryCount, setRenderedStoryCount] = useState(STORY_RENDER_BATCH_SIZE);
  const [referrerScopeState, setReferrerScopeState] = useState({ url: "", scope: "" });
  // Bumped whenever a catalog refresh starts or the connection changes, so a
  // late-resolving timezone request from a superseded load is discarded.
  const catalogRevision = useRef(0);
  const entriesRef = useRef<Entry[]>([]);
  const activeEvent = useRef<ReadingEvent | null>(null);
  const readingClock = useRef<ReadingClock>(null);
  const readerAttention = useRef(true);
  const attentionTracker = useRef<ReadingAttentionTracker>(null);
  const lastReadingPersist = useRef(0);
  const latestExposure = useRef<RankingExposure | null>(null);
  const storyListRef = useRef<HTMLDivElement | null>(null);
  const readerRef = useRef<HTMLDivElement | null>(null);
  const markAllReadButtonRef = useRef<HTMLButtonElement | null>(null);
  const markAllReadConfirmRef = useRef<HTMLButtonElement | null>(null);
  const topicSelectionConfirmRef = useRef<HTMLButtonElement | null>(null);
  const linkMenuRef = useRef<HTMLDivElement | null>(null);
  const autoReadFrame = useRef<number | undefined>(undefined);
  const pendingSeenIds = useRef(new Set<number>());
  const seenFlushTimer = useRef<number | undefined>(undefined);
  const autoReadPendingIds = useRef<Set<number>>(new Set());
  const previousStoryListScrollTop = useRef(0);
  const sourceSnapshotInitialized = useRef(false);
  const refreshInFlight = useRef(false);
  const syncInFlight = useRef(false);
  const syncQueued = useRef<EntrySyncMode | null>(null);
  const syncStateRef = useRef<EntrySyncState | null>(null);
  const hydratedConnectionRef = useRef<ConnectionConfig | null>(null);
  const pendingEntryMutationsRef = useRef<Map<number, EntryMutationPatch>>(new Map());
  const pendingEntryMutationGeneration = useRef(0);
  const syncResetInProgress = useRef(false);
  const listSnapshotIds = useRef<Set<number>>(new Set());
  const visibleEmptyRef = useRef(true);
  const modeRef = useRef(mode);
  const topicRef = useRef(topic);
  const feedsRef = useRef(feeds);
  const hideReadRef = useRef(hideRead);
  const queryRef = useRef(query);
  const loadRef = useRef<(options?: EntrySyncOptions) => Promise<boolean>>(async () => false);
  const proxyRefreshKey = useRef("");
  const routeRef = useRef(route);
  const webDavUploadTimer = useRef<number | undefined>(undefined);
  const termExtractorRequested = useRef(false);
  const capturedVisibleOrder = useRef<number[] | null>(null);
  const recommendationEvents = useMemo(() => [...events, ...remoteEvents], [events, remoteEvents]);
  const recommendationExposures = useMemo(() => [...exposures, ...remoteExposures], [exposures, remoteExposures]);
  const readLaterFeedIds = useMemo(() => findReadLaterFeedIds(feeds), [feeds]);
  const readLaterFeedIdsRef = useRef(readLaterFeedIds);
  const entryLabelsRef = useRef(entryLabels);

  const notify = useCallback((message: string, action?: Toast["action"]) => {
    window.clearTimeout(toastTimer.current);
    setToast({ message, action });
    // An action such as undo stays long enough to reach.
    toastTimer.current = window.setTimeout(() => setToast(null), action ? 6000 : 2200);
  }, []);

  const trackQueuedEntryMutations = useCallback((mutations: StoredEntryMutation[]) => {
    const queuedPatches = entryMutationPatches(mutations);
    const next = new Map(pendingEntryMutationsRef.current);
    queuedPatches.forEach((patch, entryId) => {
      next.set(entryId, { ...next.get(entryId), ...patch });
    });
    pendingEntryMutationsRef.current = next;
    pendingEntryMutationGeneration.current += 1;
  }, []);

  const flushPendingEntryMutations = useCallback(async () => {
    if (!config) return 0;
    try {
      return await flushEntryMutationOutbox(config);
    } finally {
      try {
        const generation = pendingEntryMutationGeneration.current;
        const persistedPatches = await loadEntryMutationPatches();
        if (syncInFlight.current || pendingEntryMutationGeneration.current !== generation) {
          const protectedPatches = new Map(pendingEntryMutationsRef.current);
          persistedPatches.forEach((patch, entryId) => {
            protectedPatches.set(entryId, { ...protectedPatches.get(entryId), ...patch });
          });
          pendingEntryMutationsRef.current = protectedPatches;
        } else {
          pendingEntryMutationsRef.current = persistedPatches;
        }
      } catch { /* keep the in-memory protection until the outbox can be read again */ }
    }
  }, [config]);

  const runWebDavSync = useCallback(async (override?: WebDavConfig, pull = true) => {
    const activeConfig = override ?? webDavConfig;
    if (!activeConfig) return false;
    setWebDavStatus((current) => ({ ...current, state: "syncing", message: undefined }));
    try {
      const result: WebDavSyncResult = await synchronizeWebDav(activeConfig, { pull });
      setRemoteEvents(result.events);
      setRemoteExposures(result.exposures);
      setWebDavStatus({ state: "success", syncedAt: result.syncedAt });
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t("webdav.failed");
      setWebDavStatus((current) => ({ ...current, state: "error", message }));
      return false;
    }
  }, [t, webDavConfig]);

  const handleSaveWebDav = useCallback(async (next: WebDavConfig) => {
    setWebDavStatus((current) => ({ ...current, state: "syncing", message: undefined }));
    try {
      await testWebDavConnection(next);
      const connectionChanged = webDavConfig !== null
        && webDavConnectionIdentity(webDavConfig) !== webDavConnectionIdentity(next);
      if (webDavConfig && connectionChanged) {
        clearWebDavEtagCache();
        await Promise.all([clearRemoteReadingEvents(), clearRemoteRankingExposures()]);
        setRemoteEvents([]);
        setRemoteExposures([]);
      }
      saveWebDavConfig(next);
      setWebDavConfig(next);
      if (!webDavConfig || connectionChanged || webDavConfig.clientName !== next.clientName) {
        await Promise.all([markAllReadingEventMonthsDirty(), markAllRankingExposureMonthsDirty()]);
      }
      const synced = await runWebDavSync(next);
      if (synced) notify(t("webdav.saved"));
      return synced;
    } catch (cause) {
      setWebDavStatus({ state: "error", message: cause instanceof Error ? cause.message : t("webdav.failed") });
      return false;
    }
  }, [notify, runWebDavSync, t, webDavConfig]);

  const handleDisconnectWebDav = useCallback(async () => {
    clearWebDavConfig();
    clearWebDavEtagCache();
    await Promise.all([clearRemoteReadingEvents(), clearRemoteRankingExposures()]);
    setRemoteEvents([]);
    setRemoteExposures([]);
    setWebDavConfig(null);
    setWebDavStatus({ state: "idle" });
    notify(t("webdav.disconnected"));
  }, [notify, t]);

  const scheduleWebDavUpload = useCallback(() => {
    if (!webDavConfig) return;
    if (webDavUploadTimer.current !== undefined) window.clearTimeout(webDavUploadTimer.current);
    webDavUploadTimer.current = window.setTimeout(() => {
      webDavUploadTimer.current = undefined;
      void runWebDavSync(undefined, false);
    }, 30_000);
  }, [runWebDavSync, webDavConfig]);

  const replaceEntries = useCallback((update: Entry[] | ((current: Entry[]) => Entry[])) => {
    const next = typeof update === "function" ? update(entriesRef.current) : update;
    entriesRef.current = next;
    setEntries(next);
    return next;
  }, []);

  const captureSourceSnapshot = useCallback((snapshotEntries: Entry[], labels: EntryLabels) => {
    sourceSnapshotInitialized.current = true;
    setSourceSnapshot({
      statuses: new Map(snapshotEntries.map((entry) => [entry.id, entry.status])),
      labels: new Map(labels),
    });
  }, []);

  useEffect(() => {
    if (loading || sourceSnapshotInitialized.current || !entries.length) return;
    captureSourceSnapshot(entries, entryLabels);
  }, [captureSourceSnapshot, entries, entryLabels, loading]);

  const navigateToArticle = useCallback((entryId: number) => {
    const hash = articleHash(entryId);
    if (window.location.hash === hash) return;
    window.history.pushState(null, "", hash);
    setRoute({ kind: "article", entryId });
  }, []);

  const navigateToList = useCallback(() => {
    if (window.location.hash === "#/") return;
    window.history.pushState(null, "", "#/");
    setRoute({ kind: "list" });
  }, []);

  useEffect(() => { listSnapshotIds.current = new Set(listReadSnapshot.keys()); }, [listReadSnapshot]);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { topicRef.current = topic; }, [topic]);
  useEffect(() => { feedsRef.current = feeds; }, [feeds]);
  useEffect(() => { readLaterFeedIdsRef.current = readLaterFeedIds; }, [readLaterFeedIds]);
  useEffect(() => { entryLabelsRef.current = entryLabels; }, [entryLabels]);
  useEffect(() => { hideReadRef.current = hideRead; }, [hideRead]);
  useEffect(() => { queryRef.current = query; }, [query]);
  useEffect(() => { routeRef.current = route; }, [route]);

  useEffect(() => {
    const readRoute = () => setRoute(parseAppRoute(window.location.hash));
    window.addEventListener("hashchange", readRoute);
    window.addEventListener("popstate", readRoute);
    return () => {
      window.removeEventListener("hashchange", readRoute);
      window.removeEventListener("popstate", readRoute);
    };
  }, []);

  useEffect(() => {
    const now = new Date();
    const nextMidnight = nextDayBoundary(now, activeTimeZone);
    const timer = window.setTimeout(() => {
      setTodayClock(Date.now());
    }, Math.max(1_000, nextMidnight.getTime() - now.getTime() + 100));
    return () => window.clearTimeout(timer);
  }, [todayClock, activeTimeZone]);

  useEffect(() => {
    let cancelled = false;
    if (!config) return () => { cancelled = true; };
    void minifluxReferrerScope(config.url).then((scope) => {
      if (!cancelled) setReferrerScopeState({ url: config.url, scope });
    }).catch(() => {
      if (!cancelled) setReferrerScopeState({ url: config.url, scope: "" });
    });
    return () => { cancelled = true; };
  }, [config]);

  const referrerScope = config && referrerScopeState.url === config.url
    ? referrerScopeState.scope
    : "";
  const imageProxyAvailable = true;

  useEffect(() => {
    Promise.all([getReadingEvents(), getRemoteReadingEvents(), getProfileSettings(), getRankingExposures(), getRemoteRankingExposures()]).then(async ([history, remoteHistory, profile, storedExposures, storedRemoteExposures]) => {
      if (profile.language) await i18n.changeLanguage(profile.language);
      setEvents(history);
      setRemoteEvents(remoteHistory);
      setExposures(storedExposures);
      setRemoteExposures(storedRemoteExposures);
      setWebDavConfig(getWebDavConfig());
      setSettings(profile);
      setConfig(getConnection());
      setReady(true);
    });
  }, [i18n]);

  useEffect(() => {
    if (termExtractorRequested.current || !entries.some((entry) => /\p{Script=Han}/u.test(entry.title))) return;
    termExtractorRequested.current = true;
    void initializeChineseRecommendationTerms();
  }, [entries]);

  useEffect(() => {
    if (!ready || !webDavConfig) return;
    queueMicrotask(() => void runWebDavSync());
    if (!webDavConfig.intervalMinutes) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void runWebDavSync();
    }, webDavConfig.intervalMinutes * 60_000);
    return () => window.clearInterval(timer);
  }, [ready, runWebDavSync, webDavConfig]);

  useEffect(() => {
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible" && webDavConfig) void runWebDavSync();
    };
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => document.removeEventListener("visibilitychange", syncWhenVisible);
  }, [runWebDavSync, webDavConfig]);

  useEffect(() => () => {
    if (webDavUploadTimer.current !== undefined) window.clearTimeout(webDavUploadTimer.current);
  }, []);

  useEffect(() => {
    if (ready && webDavConfig) scheduleWebDavUpload();
  }, [events, ready, scheduleWebDavUpload, webDavConfig]);

  useEffect(() => {
    localStorage.setItem("readflux.sidebar.subscriptions-collapsed", String(subscriptionsCollapsed));
  }, [subscriptionsCollapsed]);

  useEffect(() => {
    localStorage.setItem("readflux.sidebar.collapsed-categories", JSON.stringify([...collapsedCategories]));
  }, [collapsedCategories]);

  useEffect(() => {
    const refreshSettings = () => { void getProfileSettings().then((profile) => {
      setSettings(profile);
      if (profile.language) void i18n.changeLanguage(profile.language);
    }); };
    const receiveSettings = (event: MessageEvent<{ type?: string }>) => {
      if (event.origin === window.location.origin && event.data?.type === "readflux:settings-updated") refreshSettings();
      if (event.origin === window.location.origin && event.data?.type === "readflux:disconnected") window.location.reload();
    };
    window.addEventListener("focus", refreshSettings);
    window.addEventListener("message", receiveSettings);
    return () => {
      window.removeEventListener("focus", refreshSettings);
      window.removeEventListener("message", receiveSettings);
    };
  }, [i18n]);

  const mergeEntryBatch = useCallback(async (batch: Entry[]) => {
    if (!config || !batch.length) return;
    const protectedBatch = protectPendingEntryMutations(batch, pendingEntryMutationsRef.current);
    const cachedEntries = entriesRef.current;
    const { entries: mergedEntries, mergedBatch, updatedIds } = mergeSyncedEntries(cachedEntries, protectedBatch);
    replaceEntries(mergedEntries);
    if (updatedIds.size) {
      const detectedAt = new Date().toISOString();
      const changes = [...updatedIds].map((id) => [id, detectedAt] as const);
      const readVersions = cachedEntries
        .filter((entry) => updatedIds.has(entry.id))
        .map((entry) => ({ entryId: entry.id, title: entry.title, content: entry.content }));
      try {
        await labelUpdatedEntries(detectedAt, readVersions);
      } catch { /* update-state persistence is best-effort */ }
      setEntryLabels((current) => withEntryLabel(current, "updated", changes));
    }
    if (!queryRef.current.trim()) {
      const currentMode = modeRef.current;
      const currentTopic = topicRef.current;
      const currentHideRead = hideReadRef.current && currentMode !== "updated";
      const matchesCurrentMode = (entry: Entry) => (
        currentMode === "updated" && entry.status === "read" && updatedIds.has(entry.id)
        && !readLaterFeedIdsRef.current.has(entry.feed_id)
      ) || isEntryInSmartFeed(entry, currentMode, entryLabels, readLaterFeedIdsRef.current, todayWindowRef.current);
      const relevant = protectedBatch.filter((entry) => {
        if (listSnapshotIds.current.has(entry.id)) return false;
        if (!matchesCurrentMode(entry)) return false;
        if (currentHideRead && entry.status === "read") return false;
        if (currentTopic?.kind === "category") {
          const feed = feedsRef.current.find((f) => f.id === entry.feed_id);
          if (feed?.category?.id !== currentTopic.id) return false;
        }
        if (currentTopic?.kind === "feed" && entry.feed_id !== currentTopic.id) return false;
        return true;
      });
      const updatedInList = protectedBatch.filter((entry) => {
        if (!updatedIds.has(entry.id)) return false;
        if (!listSnapshotIds.current.has(entry.id)) return false;
        if (!matchesCurrentMode(entry)) return false;
        if (currentHideRead && entry.status === "read") return false;
        if (currentTopic?.kind === "category") {
          const feed = feedsRef.current.find((f) => f.id === entry.feed_id);
          if (feed?.category?.id !== currentTopic.id) return false;
        }
        if (currentTopic?.kind === "feed" && entry.feed_id !== currentTopic.id) return false;
        return true;
      });
      const pending = relevant.length + updatedInList.length;
      if (pending) {
        if (visibleEmptyRef.current) {
          setListReadSnapshot((current) => {
            const next = new Map(current);
            relevant.forEach((entry) => next.set(entry.id, entry.status));
            return next;
          });
        } else {
          setPendingNew((n) => n + pending);
        }
      }
    }
    await putCachedEntries(mergedBatch);
  }, [config, entryLabels, replaceEntries]);

  const refreshFeedCatalog = useCallback(async (activeConfig: ConnectionConfig) => {
    const [feedData, categoryData] = await Promise.all([
      minifluxFetch<Feed[]>(activeConfig, "/v1/feeds"),
      minifluxFetch<Category[]>(activeConfig, "/v1/categories"),
    ]);
    const nextFeeds = feedData ?? [];
    const nextCategories = categoryData ?? [];
    setFeeds((current) => sameCatalogList(current, nextFeeds) ? current : nextFeeds);
    setCategories((current) => sameCatalogList(current, nextCategories) ? current : nextCategories);
    // Entries merged before the next render must already see a new Read later feed.
    readLaterFeedIdsRef.current = findReadLaterFeedIds(nextFeeds);
    // Persist before continuing so a following load reads the catalog
    // instead of racing this write and refetching the same metadata.
    await saveCachedFeedCatalog<Feed, Category>({
      feeds: nextFeeds,
      categories: nextCategories,
    }).catch(() => undefined);
  }, []);

  const load = useCallback(async (options?: EntrySyncOptions) => {
    if (!config) return false;
    if (syncResetInProgress.current || syncInFlight.current) {
      const requestedMode = options?.mode ?? "auto";
      if (requestedMode === "full" || !syncQueued.current) syncQueued.current = requestedMode;
      return false;
    }
    const background = options?.background ?? false;
    syncInFlight.current = true;
    setLoading(true);
    setError(null);
    try {
      try {
        await flushPendingEntryMutations();
      } catch { /* pending local state remains protected while article refresh continues */ }
      const [cached, storedState, cachedCatalog, labels] = await Promise.all([
        getCachedEntries<Entry>(),
        getEntrySyncState(),
        getCachedFeedCatalog<Feed, Category>().catch(() => null),
        getEntryLabels(),
      ]);
      setEntryLabels((current) => sameEntryLabels(current, labels) ? current : labels);
      replaceEntries(cached);
      syncStateRef.current = storedState;
      const initialCacheHydration = hydratedConnectionRef.current !== config;
      hydratedConnectionRef.current = config;
      const snapshotMissesCache = !listSnapshotIds.current.size
        || !cached.some((entry) => listSnapshotIds.current.has(entry.id));
      if (initialCacheHydration || snapshotMissesCache) {
        setListOrderVersion((version) => version + 1);
      }
      if (initialCacheHydration) {
        void pruneEntryRevisions().catch(() => undefined);
        sourceSnapshotInitialized.current = false;
        if (cached.length) captureSourceSnapshot(cached, labels);
        else setSourceSnapshot({ statuses: new Map(), labels: new Map() });
      }
      if (snapshotMissesCache) {
        setListReadSnapshot(new Map(cached.map((entry) => [entry.id, entry.status])));
      }
      if (cachedCatalog) {
        setFeeds((current) => sameCatalogList(current, cachedCatalog.feeds) ? current : cachedCatalog.feeds);
        setCategories((current) => (
          sameCatalogList(current, cachedCatalog.categories) ? current : cachedCatalog.categories
        ));
      }
      if (config.timeZone) setMinifluxTimeZone(config.timeZone);
      setSelectedId((current) => current && cached.some((entry) => entry.id === current) ? current : null);

      const requestedMode = options?.mode ?? "auto";
      const initialSyncRequired = storedState?.initialSyncComplete !== true;
      const lastFullSyncAt = storedState?.lastFullSyncAt ?? storedState?.updatedAt;
      const fullSyncDue = syncIntervalElapsed(lastFullSyncAt, settings.fullSyncIntervalMinutes);
      const incrementalSyncDue = syncIntervalElapsed(
        storedState?.lastIncrementalSyncAt ?? lastFullSyncAt,
        settings.incrementalSyncIntervalMinutes,
      );
      const syncMode: Exclude<EntrySyncMode, "auto"> | null = initialSyncRequired || requestedMode === "full"
        ? "full"
        : requestedMode === "incremental"
          ? "incremental"
          : fullSyncDue
            ? "full"
            : incrementalSyncDue
              ? "incremental"
              : null;

      // Account, feed, and category metadata follows the entry sync cadence.
      // Without a local catalog there is nothing to render the sidebar from, so
      // that first fetch still happens regardless of what is due.
      if (syncMode || !cachedCatalog) {
        await refreshFeedCatalog(config);
        // The timezone request never blocks the sync. The revision guard drops
        // stale responses before they update the connection record.
        const revision = ++catalogRevision.current;
        void loadOptionalMinifluxTimeZone(() => minifluxFetch<MinifluxUser>(config, "/v1/me"))
          .then((timeZone) => {
            if (!timeZone || revision !== catalogRevision.current) return;
            setMinifluxTimeZone(timeZone);
            saveConnection({ ...config, timeZone });
          })
          .catch(() => undefined);
      }

      if (!syncMode) {
        const lastSyncAt = storedState?.lastIncrementalSyncAt ?? lastFullSyncAt;
        if (lastSyncAt) setSyncedAt(new Date(lastSyncAt));
        return true;
      }

      if (syncMode === "full") {
        const phases: { id: EntrySyncPhase; filters: Record<string, string> }[] = [
          { id: "unread", filters: { status: "unread" } },
          { id: "starred", filters: { status: "read", starred: "true" } },
          { id: "read", filters: { status: "read", starred: "false" } },
        ];
        const canResume = storedState?.initialSyncComplete === false;
        const resumeIndex = canResume && storedState.phase
          ? Math.max(0, phases.findIndex((phase) => phase.id === storedState.phase))
          : 0;
        for (let index = resumeIndex; index < phases.length; index += 1) {
          const phase = phases[index];
          const startOffset = index === resumeIndex
            && canResume
            && storedState?.phase === phase.id
            ? storedState.offset ?? 0
            : 0;
          await loadEntryPages(config, phase.filters, async (batch, loaded, total, nextOffset) => {
            setSyncProgress({ kind: "full", phase: phase.id, loaded, total });
            await mergeEntryBatch(batch);
            const nextState: EntrySyncState = {
              ...storedState,
              initialSyncComplete: false,
              phase: phase.id,
              offset: nextOffset,
            };
            await saveEntrySyncState(nextState);
            syncStateRef.current = nextState;
          }, startOffset);
          const nextPhase = phases[index + 1]?.id;
          if (nextPhase) {
            const nextState: EntrySyncState = {
              ...storedState,
              initialSyncComplete: false,
              phase: nextPhase,
              offset: 0,
            };
            await saveEntrySyncState(nextState);
            syncStateRef.current = nextState;
          }
        }

        const completedAt = new Date().toISOString();
        const completedState: EntrySyncState = {
          initialSyncComplete: true,
          incrementalCursor: newestChangedAt(entriesRef.current, storedState?.incrementalCursor),
          lastIncrementalSyncAt: completedAt,
          lastFullSyncAt: completedAt,
          updatedAt: completedAt,
        };
        await saveEntrySyncState(completedState);
        syncStateRef.current = completedState;
      } else {
        let incrementalCursor = storedState?.incrementalCursor ?? newestChangedAt(cached);
        const changedAfter = incrementalChangedAfter(incrementalCursor);
        await loadEntryPages(config, {
          order: "changed_at",
          direction: "asc",
          ...(changedAfter ? { changed_after: changedAfter } : {}),
        }, async (batch, loaded, total) => {
          setSyncProgress({ kind: "incremental", loaded, total });
          await mergeEntryBatch(batch);
          incrementalCursor = newestChangedAt(batch, incrementalCursor);
        });
        const completedAt = new Date().toISOString();
        const completedState: EntrySyncState = {
          ...storedState,
          initialSyncComplete: true,
          incrementalCursor,
          lastIncrementalSyncAt: completedAt,
          phase: undefined,
          offset: undefined,
        };
        await saveEntrySyncState(completedState);
        syncStateRef.current = completedState;
      }
      setSyncedAt(new Date());
      if (!background && !listSnapshotIds.current.size) {
        setListReadSnapshot(new Map(entriesRef.current.map((entry) => [entry.id, entry.status])));
        setPendingNew(0);
      }
      return true;
    } catch (cause) {
      setError(cause instanceof TypeError
        ? { key: "connect.directFailed" }
        : errorDetails(cause, "errors.connect"));
      return false;
    } finally {
      setLoading(false);
      setSyncProgress(null);
      syncInFlight.current = false;
      const mutationGeneration = pendingEntryMutationGeneration.current;
      void loadEntryMutationPatches().then((patches) => {
        if (pendingEntryMutationGeneration.current === mutationGeneration) {
          pendingEntryMutationsRef.current = patches;
          return;
        }
        const protectedPatches = new Map(pendingEntryMutationsRef.current);
        patches.forEach((patch, entryId) => {
          protectedPatches.set(entryId, { ...protectedPatches.get(entryId), ...patch });
        });
        pendingEntryMutationsRef.current = protectedPatches;
      }).catch(() => undefined);
      if (syncQueued.current) {
        const queuedMode = syncQueued.current;
        syncQueued.current = null;
        queueMicrotask(() => void loadRef.current({ background: true, mode: queuedMode }));
      }
    }
  }, [captureSourceSnapshot, config, flushPendingEntryMutations, mergeEntryBatch, refreshFeedCatalog, replaceEntries, settings.fullSyncIntervalMinutes, settings.incrementalSyncIntervalMinutes]);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // Loads when a connection appears. This deliberately does not depend on the
  // `load` identity: legitimate state changes recreate that callback, and
  // depending on it would turn every one of them into another sync.
  useEffect(() => {
    catalogRevision.current += 1;
    if (config) queueMicrotask(() => void loadRef.current());
  }, [config]);

  useEffect(() => {
    if (!config || !query.trim() || loading) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        limit: "250",
        order: "published_at",
        direction: "desc",
        search: query.trim(),
      });
      setSyncProgress({ kind: "search", loaded: 0, total: 0 });
      void minifluxFetch<EntryPage>(config, `/v1/entries?${params}`)
        .then(async (page) => {
          if (cancelled) return;
          const batch = page.entries ?? [];
          await mergeEntryBatch(batch);
          if (!cancelled) setSyncProgress({ kind: "search", loaded: batch.length, total: page.total ?? batch.length });
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setSyncProgress((current) => current?.kind === "search" ? null : current);
        });
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, config, mergeEntryBatch, loading]);

  useEffect(() => {
    if (!config) return;
    const runScheduledSync = () => {
      if (document.visibilityState !== "visible" || refreshInFlight.current) return;
      const syncState = syncStateRef.current;
      const mode = syncState?.initialSyncComplete !== true
        ? "full"
        : syncIntervalElapsed(syncState.lastFullSyncAt ?? syncState.updatedAt, settings.fullSyncIntervalMinutes)
          ? "full"
          : syncIntervalElapsed(
              syncState.lastIncrementalSyncAt ?? syncState.lastFullSyncAt ?? syncState.updatedAt,
              settings.incrementalSyncIntervalMinutes,
            )
            ? "incremental"
            : null;
      if (mode) void loadRef.current({ background: true, mode });
    };
    const timer = window.setInterval(runScheduledSync, 60_000);
    document.addEventListener("visibilitychange", runScheduledSync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", runScheduledSync);
    };
  }, [config, settings.fullSyncIntervalMinutes, settings.incrementalSyncIntervalMinutes]);

  useEffect(() => {
    if (!config) return;
    const retryPendingMutations = () => {
      if (document.visibilityState === "visible") void flushPendingEntryMutations().catch(() => undefined);
    };
    const timer = window.setInterval(retryPendingMutations, 2 * 60_000);
    document.addEventListener("visibilitychange", retryPendingMutations);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", retryPendingMutations);
    };
  }, [config, flushPendingEntryMutations]);

  useEffect(() => {
    if (!config || !feeds.length) return;
    let cancelled = false;
    const withIcons = feeds.filter((feed) => feed.icon);
    void (async () => {
      let cachedIcons: CachedFeedIcon[] = [];
      try {
        cachedIcons = await getCachedFeedIcons();
      } catch { /* icon cache is best-effort */ }
      if (cancelled) return;

      const currentIconIds = new Map(withIcons.map((feed) => [feed.id, feed.icon!.icon_id]));
      const validCachedIcons = cachedIcons.filter((icon) =>
        currentIconIds.get(icon.feedId) === icon.iconId);
      const cachedSources = new Map(validCachedIcons.map((icon) => [icon.feedId, icon.src]));
      setFeedIcons(cachedSources);

      const cachedFeedIds = new Set(validCachedIcons.map((icon) => icon.feedId));
      const uncachedFeeds = withIcons.filter((feed) => !cachedFeedIds.has(feed.id));
      const loadedIcons = (await Promise.all(uncachedFeeds.map(async (feed) => {
        try {
          const icon = await minifluxFetch<FeedIcon>(config, `/v1/feeds/${feed.id}/icon`);
          const src = icon.data.startsWith("data:") ? icon.data : `data:${icon.data}`;
          return { feedId: feed.id, iconId: feed.icon!.icon_id, src };
        } catch {
          return null;
        }
      }))).filter((icon): icon is CachedFeedIcon => icon !== null);

      try {
        await putCachedFeedIcons(loadedIcons);
      } catch { /* icon cache is best-effort */ }
      if (!cancelled && loadedIcons.length) {
        setFeedIcons(new Map([
          ...cachedSources,
          ...loadedIcons.map((icon) => [icon.feedId, icon.src] as const),
        ]));
      }
    })();
    return () => { cancelled = true; };
  }, [config, feeds]);

  const feedMap = useMemo(() => new Map(feeds.map((feed) => [feed.id, feed])), [feeds]);
  // Match the list-order refresh boundary. Reading and background event updates
  // must not derive a new interest profile or rescore the current list.
  const recommendationSnapshot = useMemo(() => ({
    entries,
    events: recommendationEvents,
    exposures: recommendationExposures,
    now: syncedAt?.getTime() ?? todayClock,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [activeTimeZone, hideRead, listOrderVersion, listReadSnapshot, mode, query, topic]);
  // Keyed on the snapshot's inputs rather than the snapshot itself: switching
  // lists with nothing read or synced in between keeps the profile and every
  // score, instead of rescoring the whole history.
  const { entries: snapshotEntries, events: snapshotEvents, exposures: snapshotExposures, now: snapshotNow } = recommendationSnapshot;
  const interest = useMemo(() => deriveInterestProfile(
    snapshotEvents,
    snapshotEntries.filter((entry) => entry.starred).map((entry) => ({ feedId: entry.feed_id, entryId: entry.id })),
    snapshotNow,
    {
      exposures: snapshotExposures,
      entryFeedIds: new Map(snapshotEntries.map((entry) => [entry.id, entry.feed_id])),
      entryTexts: new Map(snapshotEntries.map((entry) => [entry.id, storyTextForEntry(entry).recommendationText])),
    },
  ), [snapshotEntries, snapshotEvents, snapshotExposures, snapshotNow]);

  const projectStories = useMemo(() => createStoryProjector<Entry, Story>((entry) => {
    const feed = entry.feed ?? feedMap.get(entry.feed_id);
    // Saved links share one feed, so their source is the site they came from.
    const readLater = readLaterFeedIds.has(entry.feed_id);
    const source = (readLater ? linkHost(entry.url) : feed?.title) || t("feed.unknownSource");
    const category = readLater ? t("sidebar.later") : feed?.category?.title ?? t("settings.uncategorized");
    const text = storyTextForEntry(entry);
    const story: BaseStory = {
      ...entry,
      source,
      category,
      categoryId: feed?.category?.id,
      mark: source.trim().slice(0, 1).toUpperCase() || "·",
      summary: text.summary ? `${text.summary}${text.summary.length >= 160 ? "…" : ""}` : t("feed.noSummary"),
      recommendationText: text.recommendationText,
    };
    const scoreBreakdown = scoreRecommendation({
      feedId: story.feed_id,
      text: story.recommendationText,
      publishedAt: story.published_at,
      starred: story.starred,
      now: snapshotNow,
      profile: interest,
    });
    return {
      ...story,
      score: scoreBreakdown.score,
      scoreBreakdown,
    };
  }), [feedMap, interest, readLaterFeedIds, snapshotNow, t]);
  const stories = useMemo<Story[]>(() => projectStories(entries), [entries, projectStories]);
  // The Read later feed's icon would label every saved link with one site.
  const storyIcon = (feedId: number) => readLaterFeedIds.has(feedId) ? undefined : feedIcons.get(feedId);

  const exportRecommendationData = () => {
    const exportedAt = new Date().toISOString();
    const data = buildRecommendationExport({
      exportedAt,
      timeZone: activeTimeZone,
      markReadOnScroll: settings.markReadOnScroll,
      entries: entries.map((entry) => ({ ...entry, updated: hasEntryLabel(entryLabels, entry.id, "updated") })),
      feeds,
      events: withActiveReadingEvent(recommendationEvents, activeEvent.current),
      exposures: recommendationExposures,
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = recommendationExportFileName(exportedAt, activeTimeZone);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const persistActive = useCallback(async () => {
    if (!activeEvent.current) return;
    activeEvent.current.updatedAt = new Date().toISOString();
    await putReadingEvent(activeEvent.current);
    scheduleWebDavUpload();
  }, [scheduleWebDavUpload]);

  const syncReadingClock = useCallback(() => {
    const current = activeEvent.current;
    const { clock, elapsedSeconds } = advanceReadingClock(
      readingClock.current,
      current?.id ?? null,
      !!current && readerAttention.current && readingForegroundActive(document),
      performance.now(),
    );
    readingClock.current = clock;
    if (current && elapsedSeconds > 0) {
      current.activeSeconds = Math.round((current.activeSeconds + elapsedSeconds) * 1000) / 1000;
    }
    return elapsedSeconds;
  }, []);

  /** The open article's clock runs only while the reader has the user's attention. */
  const setReaderAttention = useCallback((attending: boolean) => {
    if (readerAttention.current === attending) return;
    const elapsedSeconds = syncReadingClock();
    readerAttention.current = attending;
    syncReadingClock();
    if (!attending && elapsedSeconds > 0) void persistActive();
  }, [persistActive, syncReadingClock]);

  // The open article's list card counts so that short articles read in full
  // without moving into the reader still count.
  useEffect(() => {
    const tracker = createReadingAttentionTracker({
      attention: () => readerAttention.current,
      setAttention: setReaderAttention,
      fullscreenElement: () => document.fullscreenElement,
      elementFromPoint: (x, y) => document.elementFromPoint(x, y),
      isFrame: (target) => target instanceof HTMLIFrameElement,
    });
    attentionTracker.current = tracker;
    document.addEventListener("pointermove", tracker.pointer, { passive: true });
    document.addEventListener("pointerover", tracker.pointer, { passive: true });
    document.addEventListener("pointerdown", tracker.pointer, { passive: true });
    document.addEventListener("wheel", tracker.pointer, { passive: true });
    document.addEventListener("pointerout", tracker.out);
    // Scroll does not bubble; capture sees every scrolling panel.
    document.addEventListener("scroll", tracker.scroll, { capture: true, passive: true });
    document.addEventListener("fullscreenchange", tracker.fullscreenChange);
    return () => {
      attentionTracker.current = null;
      document.removeEventListener("pointermove", tracker.pointer);
      document.removeEventListener("pointerover", tracker.pointer);
      document.removeEventListener("pointerdown", tracker.pointer);
      document.removeEventListener("wheel", tracker.pointer);
      document.removeEventListener("pointerout", tracker.out);
      document.removeEventListener("scroll", tracker.scroll, true);
      document.removeEventListener("fullscreenchange", tracker.fullscreenChange);
    };
  }, [setReaderAttention]);

  const resumeReaderAttention = useCallback(() => {
    if (attentionTracker.current) attentionTracker.current.resume();
    else setReaderAttention(true);
  }, [setReaderAttention]);

  const commitActiveEvent = useCallback(() => {
    syncReadingClock();
    if (!activeEvent.current) return;
    const snapshot = { ...activeEvent.current };
    startTransition(() => {
      setEvents((all) => {
        const index = all.findIndex((event) => event.id === snapshot.id);
        return index < 0 ? [...all, snapshot] : all.map((event, i) => i === index ? snapshot : event);
      });
    });
  }, [syncReadingClock]);

  const resetRenderedStories = useCallback(() => {
    setRenderedStoryCount(STORY_RENDER_BATCH_SIZE);
    previousStoryListScrollTop.current = 0;
    if (storyListRef.current) storyListRef.current.scrollTop = 0;
  }, []);

  const refreshList = useCallback(() => {
    commitActiveEvent();
    resetRenderedStories();
    setListReadSnapshot(new Map(entriesRef.current.map((entry) => [entry.id, entry.status])));
    captureSourceSnapshot(entriesRef.current, entryLabels);
    setPendingNew(0);
  }, [captureSourceSnapshot, commitActiveEvent, entryLabels, resetRenderedStories]);

  const switchListContext = useCallback((nextMode: ListMode, nextTopic: Topic) => {
    const currentTopic = topicRef.current;
    const changingSmartFeed = modeRef.current !== nextMode;
    const returningToSmartFeed = !changingSmartFeed && currentTopic !== null && nextTopic === null;
    const sameTopic = (
      currentTopic?.kind === nextTopic?.kind && currentTopic?.id === nextTopic?.id
    ) || (currentTopic === null && nextTopic === null);
    if (modeRef.current === nextMode && sameTopic && routeRef.current.kind === "list") return;
    commitActiveEvent();
    void persistActive();
    activeEvent.current = null;
    setSelectedId(null);
    navigateToList();
    setMobileView("list");
    setMarkAllReadOpen(false);
    resetRenderedStories();
    setListReadSnapshot(new Map(entriesRef.current.map((entry) => [entry.id, entry.status])));
    if (changingSmartFeed || returningToSmartFeed) {
      captureSourceSnapshot(entriesRef.current, entryLabels);
    }
    setPendingNew(0);
    modeRef.current = nextMode;
    topicRef.current = nextTopic;
    hideReadRef.current = unreadOnlyApplies(nextMode) && hideReadByMode[nextMode];
    setMode(nextMode);
    setTopic(nextTopic);
  }, [captureSourceSnapshot, commitActiveEvent, entryLabels, hideReadByMode, navigateToList, persistActive, resetRenderedStories]);

  const frozenVisibleOrder = useMemo(() => {
    const hasQuery = !!query.trim();
    const needle = hasQuery ? query.trim().toLowerCase() : "";
    // The window applies when the list is captured; midnight does not rebuild it.
    const todayWindow = { days: settings.todayWindowDays, now: todayClock, timeZone: activeTimeZone };
    const filtered = stories.filter((story) => {
      if (!hasQuery && !listReadSnapshot.has(story.id)) return false;
      const statusWhenListed = listReadSnapshot.get(story.id) ?? story.status;
      if (!isEntryInSmartFeed(
        { ...story, status: statusWhenListed },
        mode,
        entryLabels,
        readLaterFeedIds,
        todayWindow,
      )) return false;
      if (mode !== "updated" && hideRead && statusWhenListed === "read") return false;
      if (topic?.kind === "category" && story.categoryId !== topic.id) return false;
      if (topic?.kind === "feed" && story.feed_id !== topic.id) return false;
      if (!hasQuery) return true;
      return `${story.title} ${story.summary} ${story.source} ${story.author ?? ""}`.toLowerCase().includes(needle);
    });
    const timeBuckets = mode === "today"
      ? new Map(filtered.map((story) => [
        story.id,
        smartFeedTimeBucket(story.published_at, todayClock, activeTimeZone),
      ]))
      : undefined;
    filtered.sort((a, b) => compareSmartFeedEntries(a, b, mode, entryLabels, {
      now: todayClock,
      timeZone: activeTimeZone,
      timeBuckets,
    }));
    return {
      ids: filtered.map((story) => story.id),
      initialEntries: stories,
      initialLabels: entryLabels,
      initialVisible: filtered,
      // Kept so the article explanation shows the tiers that produced this order.
      timeBuckets,
    };
  // The snapshot and context deliberately define when list order is rebuilt.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTimeZone, hideRead, listOrderVersion, listReadSnapshot, mode, query, topic, settings.todayWindowDays]);

  const visible = useMemo(() => {
    if (
      frozenVisibleOrder.initialEntries === stories
      && frozenVisibleOrder.initialLabels === entryLabels
    ) return frozenVisibleOrder.initialVisible;

    const hasQuery = !!query.trim();
    const needle = hasQuery ? query.trim().toLowerCase() : "";
    const storyById = new Map(stories.map((story) => [story.id, story]));
    return frozenVisibleOrder.ids.flatMap((id) => {
      const story = storyById.get(id);
      if (!story) return [];
      if (!hasQuery && !listReadSnapshot.has(story.id)) return [];
      const statusWhenListed = listReadSnapshot.get(story.id) ?? story.status;
      const wasUpdatedWhenListed = (mode === "today" || mode === "updated")
        && hasEntryLabel(frozenVisibleOrder.initialLabels, story.id, "updated");
      if (!wasUpdatedWhenListed && !isEntryInSmartFeed(
        { ...story, status: statusWhenListed },
        mode,
        entryLabels,
        readLaterFeedIds,
      )) return [];
      if (mode !== "updated" && hideRead && statusWhenListed === "read") return [];
      if (topic?.kind === "category" && story.categoryId !== topic.id) return [];
      if (topic?.kind === "feed" && story.feed_id !== topic.id) return [];
      if (hasQuery && !`${story.title} ${story.summary} ${story.source} ${story.author ?? ""}`.toLowerCase().includes(needle)) return [];
      return [story];
    });
  }, [stories, mode, topic, query, hideRead, listReadSnapshot, frozenVisibleOrder, entryLabels, readLaterFeedIds]);
  const visibleMarkReadCount = useMemo(
    () => visible.reduce((count, story) => count + (
      story.status === "unread" || hasEntryLabel(entryLabels, story.id, "updated") ? 1 : 0
    ), 0),
    [entryLabels, visible],
  );
  // Bundles the user opened or closed; a rebuilt list starts with every bundle closed.
  const [bundleChoices, setBundleChoices] = useState<{ order: number[]; open: ReadonlySet<string>; closed: ReadonlySet<string> }>({ order: [], open: NO_BUNDLES, closed: NO_BUNDLES });
  const currentBundleChoices = bundleChoices.order === frozenVisibleOrder.ids ? bundleChoices : null;
  const expandedBundles = currentBundleChoices?.open ?? NO_BUNDLES;
  const collapsedBundles = currentBundleChoices?.closed ?? NO_BUNDLES;
  const setBundleOpen = useCallback((key: string, open: boolean) => {
    setBundleChoices((current) => {
      const same = current.order === frozenVisibleOrder.ids;
      const opened = new Set(same ? current.open : []);
      const closed = new Set(same ? current.closed : []);
      // Closing wins over the selection that would otherwise keep a bundle open.
      if (open) {
        opened.add(key);
        closed.delete(key);
      } else {
        opened.delete(key);
        closed.add(key);
      }
      return { order: frozenVisibleOrder.ids, open: opened, closed };
    });
  }, [frozenVisibleOrder.ids]);
  const expandBundle = useCallback((key: string) => setBundleOpen(key, true), [setBundleOpen]);
  const listLayout = useMemo(() => {
    const today = mode === "today" && !query.trim();
    return layoutTodayList(visible, {
      bucketOf: (story) => frozenVisibleOrder.timeBuckets?.get(story.id) ?? 0,
      // A single feed is the user's own choice of source, so it is not capped.
      feedCap: today && topic?.kind !== "feed" ? TODAY_FEED_CAP : null,
      showTiers: today && settings.showTodayTimeTiers,
      expanded: expandedBundles,
      collapsed: collapsedBundles,
      reveal: selectedId,
    });
  }, [collapsedBundles, expandedBundles, frozenVisibleOrder.timeBuckets, mode, query, selectedId, settings.showTodayTimeTiers, topic, visible]);
  // Always render through the selected entry, which a revealed bundle can place far down the list.
  const selectedRow = selectedId === null ? undefined : listLayout.rowOf.get(selectedId);
  const renderedRowCount = Math.max(renderedStoryCount, selectedRow === undefined ? 0 : selectedRow + 1);
  const renderedRows = useMemo(
    () => listLayout.rows.slice(0, renderedRowCount),
    [listLayout.rows, renderedRowCount],
  );
  const revealMoreStories = useCallback(() => {
    setRenderedStoryCount((current) => nextStoryRenderCount(Math.max(current, renderedRowCount), listLayout.rows.length));
  }, [listLayout.rows.length, renderedRowCount]);

  const markEntriesReadFromScroll = useCallback(async (candidateIds: number[]) => {
    if (!config) return;
    const candidateIdSet = new Set(candidateIds);
    const unreadIds = entriesRef.current.flatMap((entry) => (
      candidateIdSet.has(entry.id)
      && entry.status === "unread"
      && !autoReadPendingIds.current.has(entry.id)
        ? [entry.id]
        : []
    ));
    const updatedIds = candidateIds.filter((id) => (
      hasEntryLabel(entryLabels, id, "updated")
      && !autoReadPendingIds.current.has(id)
    ));
    const affectedIds = [...new Set([...unreadIds, ...updatedIds])];
    if (!affectedIds.length) return;

    affectedIds.forEach((id) => autoReadPendingIds.current.add(id));
    const idSet = new Set(unreadIds);
    const restoreUpdated = entryLabelRestore(entryLabels, "updated", updatedIds);
    const clearUpdated = updatedIds.map((id) => [id, null] as const);
    const after = replaceEntries((current) => current.map((entry) => (
      idSet.has(entry.id) && entry.status === "unread" ? { ...entry, status: "read" as const } : entry
    )));
    if (updatedIds.length) setEntryLabels((current) => withEntryLabel(current, "updated", clearUpdated));
    try {
      await putEntryLabels("updated", clearUpdated);
      if (unreadIds.length) {
        const queued = await queueEntryMutations(
          after.filter((entry) => idSet.has(entry.id)),
          unreadIds.map((entryId) => ({ entryId, field: "status", value: "read" })),
        );
        trackQueuedEntryMutations(queued);
        void flushPendingEntryMutations().catch(() => undefined);
      }
    } catch (cause) {
      await putEntryLabels("updated", restoreUpdated).catch(() => undefined);
      replaceEntries((current) => current.map((entry) => (
        idSet.has(entry.id) && entry.status === "read" ? { ...entry, status: "unread" as const } : entry
      )));
      if (updatedIds.length) setEntryLabels((current) => withEntryLabel(current, "updated", restoreUpdated));
      notify(errorMessage(cause, t, "errors.sync"));
    } finally {
      affectedIds.forEach((id) => autoReadPendingIds.current.delete(id));
    }
  }, [config, entryLabels, flushPendingEntryMutations, notify, trackQueuedEntryMutations, replaceEntries, t]);

  const handleStoryListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const list = event.currentTarget;
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 800) revealMoreStories();
    const previousScrollTop = previousStoryListScrollTop.current;
    previousStoryListScrollTop.current = list.scrollTop;
    if (!settings.markReadOnScroll || list.scrollTop <= previousScrollTop) return;

    if (autoReadFrame.current !== undefined) window.cancelAnimationFrame(autoReadFrame.current);
    autoReadFrame.current = window.requestAnimationFrame(() => {
      autoReadFrame.current = undefined;
      if (!list.isConnected) return;
      const passedIds = storyIdsPassedByScroll(
        [...list.querySelectorAll<HTMLElement>(".story[data-entry-id]")].map((story) => ({
          id: Number(story.dataset.entryId),
          offsetTop: story.offsetTop,
          offsetHeight: story.offsetHeight,
        })).filter((story) => Number.isSafeInteger(story.id)),
        list.scrollTop,
      );
      void markEntriesReadFromScroll(passedIds);
    });
  }, [markEntriesReadFromScroll, revealMoreStories, settings.markReadOnScroll]);

  useEffect(() => () => {
    if (autoReadFrame.current !== undefined) window.cancelAnimationFrame(autoReadFrame.current);
  }, []);

  const flushSeenEntries = useCallback(() => {
    if (seenFlushTimer.current !== undefined) window.clearTimeout(seenFlushTimer.current);
    seenFlushTimer.current = undefined;
    const ids = pendingSeenIds.current;
    pendingSeenIds.current = new Set();
    const exposure = latestExposure.current;
    if (!exposure || !ids.size) return;
    const updatedExposure = recordSeenEntries(exposure, ids);
    if (updatedExposure === exposure) return;
    latestExposure.current = updatedExposure;
    void putRankingExposure(updatedExposure).then(() => {
      setExposures((current) => current.map((item) => item.id === updatedExposure.id ? updatedExposure : item));
      scheduleWebDavUpload();
    }).catch(() => undefined);
  }, [scheduleWebDavUpload]);

  useEffect(() => {
    const list = storyListRef.current;
    if (!list || typeof IntersectionObserver === "undefined") return;
    const qualifying = new Set<number>();
    const dwellTimers = new Map<number, number>();
    const stopDwell = (id: number) => {
      window.clearTimeout(dwellTimers.get(id));
      dwellTimers.delete(id);
    };
    const startDwell = (id: number) => {
      if (dwellTimers.has(id) || document.visibilityState !== "visible") return;
      dwellTimers.set(id, window.setTimeout(() => {
        dwellTimers.delete(id);
        pendingSeenIds.current.add(id);
        if (seenFlushTimer.current === undefined) {
          seenFlushTimer.current = window.setTimeout(flushSeenEntries, SEEN_FLUSH_MS);
        }
      }, SEEN_DWELL_MS));
    };
    const observer = new IntersectionObserver((records) => {
      records.forEach((record) => {
        const id = Number((record.target as HTMLElement).dataset.seenEntryId);
        if (!Number.isSafeInteger(id)) return;
        // isIntersecting stays true below the threshold; only the ratio says the row is half visible.
        if (record.isIntersecting && record.intersectionRatio >= SEEN_VISIBLE_RATIO) {
          qualifying.add(id);
          startDwell(id);
        } else {
          qualifying.delete(id);
          stopDwell(id);
        }
      });
    }, { root: list, threshold: SEEN_VISIBLE_RATIO });
    const visibilityChange = () => {
      if (document.visibilityState === "visible") qualifying.forEach(startDwell);
      else [...dwellTimers.keys()].forEach(stopDwell);
    };
    // Cards and bundle titles; titles left in a closed bundle are not on screen.
    list.querySelectorAll<HTMLElement>("[data-seen-entry-id]").forEach((row) => observer.observe(row));
    document.addEventListener("visibilitychange", visibilityChange);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibilityChange);
      [...dwellTimers.keys()].forEach(stopDwell);
    };
  }, [flushSeenEntries, renderedRows]);

  useEffect(() => {
    const flushWhenHidden = () => {
      if (document.visibilityState !== "visible") flushSeenEntries();
    };
    window.addEventListener("pagehide", flushSeenEntries);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      window.removeEventListener("pagehide", flushSeenEntries);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      flushSeenEntries();
    };
  }, [flushSeenEntries]);

  useEffect(() => {
    if (capturedVisibleOrder.current === frozenVisibleOrder.ids) return;
    capturedVisibleOrder.current = frozenVisibleOrder.ids;
    flushSeenEntries();
    if (mode === "today" && !query.trim() && visible.length) {
      const exposure = createRankingExposure({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        candidateCount: visible.length,
        scope: topic,
        candidates: visible.slice(0, RANKING_EXPOSURE_LIMIT).map((story) => ({
          entryId: story.id,
          feedId: story.feed_id,
          publishedAt: story.published_at,
          breakdown: story.scoreBreakdown,
          statusPriority: smartFeedStatusPriority(story, entryLabels),
        })),
      });
      latestExposure.current = exposure;
      void putRankingExposure(exposure).then(() => {
        setExposures((current) => [...current, exposure]);
        scheduleWebDavUpload();
      }).catch(() => undefined);
    } else {
      latestExposure.current = null;
    }
  }, [visible, frozenVisibleOrder, mode, query, topic, entryLabels, flushSeenEntries, scheduleWebDavUpload]);

  useEffect(() => { visibleEmptyRef.current = !visible.length; }, [visible]);

  const selected = stories.find((story) => story.id === selectedId) ?? null;
  const selectedReadLater = selected !== null && hasEntryLabel(entryLabels, selected.id, "later");
  // The Read later ticket appears only in its smart feed, whose queue is the list on screen.
  const showReadLaterTicket = mode === "later" && selected !== null
    && (selectedReadLater || readLaterFeedIds.has(selected.feed_id));
  const nextReadLater = useMemo(() => {
    if (!selected || !selectedReadLater || mode !== "later") return null;
    // Only entries below the open one; the last entry closes rather than wrapping to the top.
    const index = visible.findIndex((story) => story.id === selected.id);
    return visible.slice(index + 1)
      .find((story) => story.id !== selected.id && hasEntryLabel(entryLabels, story.id, "later")) ?? null;
  }, [entryLabels, mode, selected, selectedReadLater, visible]);
  const deferredSelectedId = useDeferredValue(selectedId);
  const readerSelected = deferredSelectedId === selectedId ? selected : null;
  const selectedReadingEvent = readerSelected
    ? events.reduce<ReadingEvent | undefined>((latest, event) => event.entryId === readerSelected.id
      && (!latest || event.openedAt > latest.openedAt) ? event : latest, undefined)
    : undefined;
  const selectedTopicTerms = useMemo(
    () => deferredSelectedId !== null
      ? selectedTopicTermsForEntry(recommendationEvents, deferredSelectedId)
      : new Set<string>(),
    [recommendationEvents, deferredSelectedId],
  );
  const followedTopics = useMemo(() => followedTopicTerms(recommendationEvents), [recommendationEvents]);
  const extractedCandidateTerms = readerSelected && activeCandidates?.entryId === readerSelected.id
    ? activeCandidates.terms
    : selectedReadingEvent?.termExtractionVersion ? selectedReadingEvent.terms : [];
  const selectedCandidateTerms = articleTopicTerms({
    matched: readerSelected?.scoreBreakdown.matchedTerms ?? [],
    selected: selectedTopicTerms,
    followed: followedTopics,
    candidates: extractedCandidateTerms,
  });
  const selectedImageMode = readerSelected
    ? resolveImageLoadingMode(
        settings.imageLoadingPreferences,
        referrerScope,
        readerSelected.feed_id,
        imageProxyAvailable,
      )
    : "direct-no-referrer";
  const aiLanguage = settings.translationLanguage ?? aiLanguageForInterface(i18n.resolvedLanguage);
  const aiArticle = readerSelected && contentLoadingId !== readerSelected.id && contentError?.id !== readerSelected.id
    ? readerSelected
    : null;
  const articleAi = useArticleAi(aiConfig, aiArticle, aiLanguage, aiResultsEpoch, (cause) => notify(aiErrorMessage(cause, t)));
  const aiSummary = articleAi.summary;
  const aiTranslation = articleAi.translation;
  const aiSummaryBusy = aiSummary?.status === "loading" || aiSummary?.status === "streaming";
  const aiTranslating = aiTranslation !== null && aiTranslation.status !== "done";
  const translatedContent = aiTranslation?.showing && aiTranslation.html ? aiTranslation.html : null;
  // What changed since the version last read. A translation shows no marks.
  const readerChangeBase = changeBase && readerSelected?.id === changeBase.entryId ? changeBase : null;
  const readerContent = readerSelected?.content ?? "";
  const readerTitle = readerSelected?.title ?? "";
  const minifluxURL = config?.url ?? "";
  const articleChanges = useMemo(() => readerChangeBase && readerContent
    ? markArticleChanges(
        safeHtml(readerContent, minifluxURL, selectedImageMode),
        safeHtml(readerChangeBase.content, minifluxURL, selectedImageMode),
      )
    : null, [readerChangeBase, readerContent, minifluxURL, selectedImageMode]);
  const titleChangeParts = useMemo(
    () => readerChangeBase ? titleChanges(readerChangeBase.title, readerTitle) : null,
    [readerChangeBase, readerTitle],
  );
  // A translation shows no marks. A rewritten body shows none, but a changed title still does.
  const bodyChanges = translatedContent ? null : articleChanges;
  const shownTitleChanges = translatedContent ? null : titleChangeParts;
  const changeCount = (bodyChanges?.count ?? 0) + (shownTitleChanges?.filter((part) => part.change).length ?? 0);

  const copyAiSummary = async () => {
    if (!aiSummary) return;
    await navigator.clipboard.writeText(summaryLines(aiSummary.text).map((line) => `- ${line}`).join("\n"));
    notify(t("ai.summaryCopied"));
  };

  const recordReadingTick = useCallback(() => {
    const elapsedSeconds = syncReadingClock();
    const now = performance.now();
    if (elapsedSeconds > 0 && now - lastReadingPersist.current >= READING_PERSIST_MS) {
      lastReadingPersist.current = now;
      void persistActive();
    }
    return elapsedSeconds;
  }, [persistActive, syncReadingClock]);

  useEffect(() => {
    const flush = () => { commitActiveEvent(); void persistActive(); };
    const pause = () => {
      if (syncReadingClock() > 0) void persistActive();
    };
    const resume = () => { syncReadingClock(); };
    const visibilityChange = () => {
      if (document.visibilityState === "visible") resume();
      else pause();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", visibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", visibilityChange);
      commitActiveEvent();
      void persistActive();
    };
  }, [persistActive, commitActiveEvent, syncReadingClock]);

  const updateEntry = async (id: number, patch: EntryMutationPatch, success: string) => {
    if (!config) return false;
    let mutation: EntryMutation;
    if (patch.status !== undefined) mutation = { entryId: id, field: "status", value: patch.status };
    else if (patch.starred !== undefined) mutation = { entryId: id, field: "starred", value: patch.starred };
    else return false;
    const before = entriesRef.current.find((entry) => entry.id === id);
    if (!before) return false;
    const updated = { ...before, ...patch };
    replaceEntries((all) => all.map((entry) => entry.id === id ? { ...entry, ...patch } : entry));
    try {
      const queued = await queueEntryMutations([updated], [mutation]);
      trackQueuedEntryMutations(queued);
      void flushPendingEntryMutations().catch(() => undefined);
      notify(success);
      return true;
    } catch (cause) {
      replaceEntries((all) => all.map((entry) => {
        if (entry.id !== id) return entry;
        return {
          ...entry,
          ...(patch.status !== undefined && entry.status === patch.status ? { status: before.status } : {}),
          ...(patch.starred !== undefined && entry.starred === patch.starred ? { starred: before.starred } : {}),
        };
      }));
      notify(errorMessage(cause, t, "errors.sync"));
      return false;
    }
  };

  const toggleStarred = async (story: Story) => {
    if (!config) return false;
    const starred = !story.starred;
    const readingEvent = activeEvent.current?.entryId === story.id ? activeEvent.current : null;
    const saved = await updateEntry(
      story.id,
      { starred },
      starred ? t("reader.saved") : t("reader.unsaved"),
    );
    if (!saved || !readingEvent) return saved;
    const starredAt = new Date().toISOString();
    const updatedEvent = { ...readingEvent, starred, starredAt, updatedAt: starredAt };
    if (activeEvent.current?.id === readingEvent.id) activeEvent.current = updatedEvent;
    await putReadingEvent(updatedEvent);
    setEvents((current) => current.map((event) => event.id === updatedEvent.id ? updatedEvent : event));
    scheduleWebDavUpload();
    return true;
  };

  /**
   * Adds the local Read later tag at the given time, or removes it with null,
   * rolling back if it cannot be stored.
   */
  const setReadLater = useCallback(async (entryId: number, taggedAt: string | null) => {
    const restore = entryLabelRestore(entryLabelsRef.current, "later", [entryId]);
    const change = [[entryId, taggedAt]] as const;
    setEntryLabels((current) => withEntryLabel(current, "later", change));
    try {
      await putEntryLabels("later", change);
      // An entry tagged while Read later is open joins it as newly synced entries do.
      const entry = entriesRef.current.find((item) => item.id === entryId);
      const currentTopic = topicRef.current;
      const inScope = entry !== undefined && (
        currentTopic?.kind === "feed" ? entry.feed_id === currentTopic.id
          : currentTopic?.kind === "category" ? feedsRef.current.find((feed) => feed.id === entry.feed_id)?.category?.id === currentTopic.id
            : true
      );
      if (taggedAt !== null && modeRef.current === "later" && inScope && !capturedVisibleOrder.current?.includes(entryId)) {
        if (visibleEmptyRef.current) setListReadSnapshot((current) => new Map(current).set(entryId, entry.status));
        else setPendingNew((count) => count + 1);
      }
      return true;
    } catch {
      setEntryLabels((current) => withEntryLabel(current, "later", restore));
      notify(t("readLater.tagFailed"));
      return false;
    }
  }, [notify, t]);

  const toggleReadLater = async (story: Story) => {
    const tagged = !hasEntryLabel(entryLabels, story.id, "later");
    if (await setReadLater(story.id, tagged ? new Date().toISOString() : null)) notify(t(tagged ? "readLater.added" : "readLater.removed"));
  };

  const loadEntryContent = useCallback(async (id: number) => {
    if (!config) return;
    setContentLoadingId(id);
    setContentError(null);
    try {
      const remote = await minifluxFetch<Entry>(config, `/v1/entries/${id}`);
      const local = entries.find((entry) => entry.id === id);
      const merged = local
        ? { ...local, ...remote, status: local.status, starred: local.starred }
        : remote;
      replaceEntries((all) => all.some((entry) => entry.id === id)
        ? all.map((entry) => entry.id === id ? merged : entry)
        : [...all, merged]);
      await putCachedEntries([merged]);
    } catch (cause) {
      setContentError({
        id,
        error: errorDetails(cause, "reader.contentFailed"),
      });
    } finally {
      setContentLoadingId((current) => current === id ? null : current);
    }
  }, [config, entries, replaceEntries]);

  useEffect(() => {
    if (route.kind !== "article" || !config || loading) return;
    if (entries.some((entry) => entry.id === route.entryId)) return;
    if (contentLoadingId === route.entryId || contentError?.id === route.entryId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadEntryContent(route.entryId);
    });
    return () => { cancelled = true; };
  }, [route, config, loading, entries, contentLoadingId, contentError, loadEntryContent]);

  useEffect(() => {
    if (!config || !selected || selectedImageMode !== "proxy") {
      proxyRefreshKey.current = "";
      return;
    }
    const refreshKey = `${config.url}:${selected.id}`;
    const alreadyAttempted = proxyRefreshKey.current === refreshKey;
    if (!shouldRefreshProxyContent(selected.content, config.url, selectedImageMode, alreadyAttempted)) return;
    proxyRefreshKey.current = refreshKey;
    void loadEntryContent(selected.id);
  }, [config, selected, selectedImageMode, loadEntryContent]);

  const choose = useCallback((story: Story, origin?: ReadingEvent["origin"]) => {
    setTopicSelection(null);
    window.getSelection()?.removeAllRanges();
    navigateToArticle(story.id);
    commitActiveEvent();
    void persistActive();
    setSelectedId(story.id);
    setContentError(null);
    if (!story.content.trim()) void loadEntryContent(story.id);
    readerRef.current?.scrollTo({ top: 0 });
    const eventOrigin = origin ?? (query ? "search" : mode === "today" ? "recommendation" : mode === "saved" ? "saved" : "feed");
    const attribution = eventOrigin === "recommendation" ? rankingAttribution(latestExposure.current, story.id) : {};
    const readingEvent = newReadingEvent({
      entryId: story.id,
      feedId: story.feed_id,
      title: story.title,
      source: story.source,
      terms: [],
      origin: eventOrigin,
      readingTime: story.reading_time,
      listPosition: (() => { const i = visible.findIndex((s) => s.id === story.id); return i >= 0 ? i : undefined; })(),
      ...attribution,
    });
    // Set directly so no time moves to the previous article; the tracker then
    // stops following an old mouse position, as after keyboard navigation.
    readerAttention.current = true;
    attentionTracker.current?.resume();
    activeEvent.current = readingEvent;
    syncReadingClock();
    setActiveCandidates({ entryId: story.id, terms: [], loading: true });
    const initialPersistence = putReadingEvent(readingEvent);
    void extractRecommendationCandidateTermsAsync(story.title, story.summary).then(async (extracted) => {
      await initialPersistence;
      const prioritizedTerms = prioritizeFollowedTopicTerms(
        story.title,
        story.summary,
        interest.words.keys(),
        extracted.terms,
      );
      const updatedAt = new Date().toISOString();
      let updatedEvent: ReadingEvent | null;
      if (activeEvent.current?.id === readingEvent.id) {
        const terms = [...new Set([...activeEvent.current.terms, ...prioritizedTerms])];
        updatedEvent = {
          ...activeEvent.current,
          terms,
          termExtractionVersion: extracted.version,
          updatedAt,
        };
        activeEvent.current = updatedEvent;
        setActiveCandidates({ entryId: story.id, terms, loading: false });
        await putReadingEvent(updatedEvent);
      } else {
        updatedEvent = await patchReadingEvent(readingEvent.id, {
          terms: prioritizedTerms,
          termExtractionVersion: extracted.version,
          updatedAt,
        });
      }
      if (!updatedEvent) return;
      if (activeEvent.current?.id !== updatedEvent.id) {
        startTransition(() => {
          setEvents((current) => current.some((event) => event.id === updatedEvent.id)
            ? current.map((event) => event.id === updatedEvent.id ? updatedEvent : event)
            : [...current, updatedEvent]);
        });
      }
      scheduleWebDavUpload();
    }).catch(() => {
      if (activeEvent.current?.id === readingEvent.id) {
        setActiveCandidates({ entryId: story.id, terms: [], loading: false });
      }
    });
    // Changes show for this reading only: opening the article clears its label.
    setChangeBase(null);
    const changeRequest = ++changeBaseRequest.current;
    if (config && hasEntryLabel(entryLabels, story.id, "updated")) {
      void getEntryRevision(story.id).then((revision) => {
        if (revision && changeBaseRequest.current === changeRequest) setChangeBase(revision);
      }).catch(() => undefined);
      const clearUpdated = [[story.id, null]] as const;
      void putEntryLabels("updated", clearUpdated).catch(() => undefined);
      startTransition(() => {
        setEntryLabels((current) => withEntryLabel(current, "updated", clearUpdated));
      });
    }
    if (story.status === "unread" && config) {
      startTransition(() => {
        void updateEntry(story.id, { status: "read" }, t("reader.markedRead"));
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, mode, query, visible, persistActive, commitActiveEvent, syncReadingClock, loadEntryContent, entryLabels, interest, navigateToArticle, t]);

  useEffect(() => {
    if (route.kind === "article") {
      const routedStory = stories.find((story) => story.id === route.entryId);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- route changes control the responsive pane
      setMobileView("reader");
      if (routedStory && selectedId !== routedStory.id) choose(routedStory);
      if (!routedStory && selectedId !== null) {
        commitActiveEvent();
        void persistActive();
        activeEvent.current = null;
        setSelectedId(null);
      }
      return;
    }
    if (mobileView === "reader") {
      setMobileView("list");
    }
    if (selectedId !== null) {
      commitActiveEvent();
      void persistActive();
      activeEvent.current = null;
      setSelectedId(null);
    }
  }, [route, stories, selectedId, mobileView, choose, commitActiveEvent, persistActive]);

  // List keys follow the screen: cards and bundle titles, skipping what a closed bundle hides.
  const move = useCallback((delta: number) => {
    const { order, rowOf, rows } = listLayout;
    const index = stepTodayOrder(listLayout, selectedId, delta);
    if (index < 0) return;
    const next = order[index];
    const row = rowOf.get(next.id) ?? 0;
    if (row >= renderedStoryCount) {
      // Keep what list keys reached rendered once the selection moves on.
      setRenderedStoryCount((count) => Math.max(nextStoryRenderCount(count, rows.length), row + 1));
    }
    choose(next);
  }, [listLayout, selectedId, choose, renderedStoryCount]);
  const openStory = useCallback((story: Story) => {
    choose(story);
    setMobileView("reader");
  }, [choose]);

  /**
   * Saves or lets go of a Read later entry, removes its tag, and opens the
   * next entry in the queue, or closes the last one. The toast's undo
   * restores both and reopens it.
   */
  const finishReadLater = async (story: Story, save: boolean) => {
    const next = nextReadLater;
    const taggedAt = entryLabels.get(story.id)?.later ?? null;
    const starring = save && !story.starred;
    // Star before leaving, so the open reading event records it.
    const starred = starring ? toggleStarred(story) : Promise.resolve(true);
    if (next) openStory(next);
    else {
      navigateToList();
      setMobileView("list");
    }
    if (!await starred) return;
    if (!await setReadLater(story.id, null)) return;
    notify(t(starring ? "readLater.savedAndRemoved" : "readLater.removed"), {
      label: t("readLater.undo"),
      run: () => {
        void setReadLater(story.id, taggedAt);
        if (starring) void toggleStarred({ ...story, starred: true });
        openStory(story);
      },
    });
  };

  const toggleRead = useCallback((story: Story) => {
    if (!config) return;
    const status = story.status === "read" ? "unread" : "read";
    void updateEntry(story.id, { status }, status === "read" ? t("reader.markedRead") : t("reader.markedUnread"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, entries, t]);

  const markVisibleRead = useCallback(async () => {
    if (!config) return;
    const ids = visible.filter((story) => story.status === "unread").map((story) => story.id);
    const updatedIds = visible
      .filter((story) => hasEntryLabel(entryLabels, story.id, "updated"))
      .map((story) => story.id);
    const affectedIds = new Set([...ids, ...updatedIds]);
    if (!affectedIds.size) return notify(t("feed.noUnread"));
    const idSet = new Set(ids);
    const before = entries;
    const labelsBefore = entryLabels;
    const restoreUpdated = entryLabelRestore(entryLabels, "updated", updatedIds);
    const clearUpdated = updatedIds.map((id) => [id, null] as const);
    const after = entries.map((entry) => idSet.has(entry.id) ? { ...entry, status: "read" as const } : entry);
    const labelsAfter = withEntryLabel(entryLabels, "updated", clearUpdated);
    replaceEntries(after);
    setEntryLabels(labelsAfter);
    setListReadSnapshot(new Map(after.map((entry) => [entry.id, entry.status])));
    try {
      await putEntryLabels("updated", clearUpdated);
      if (ids.length) {
        const queued = await queueEntryMutations(
          after.filter((entry) => idSet.has(entry.id)),
          ids.map((entryId) => ({ entryId, field: "status", value: "read" })),
        );
        trackQueuedEntryMutations(queued);
        void flushPendingEntryMutations().catch(() => undefined);
      }
      const currentExposure = latestExposure.current;
      if (currentExposure && ids.length) {
        const updatedExposure = recordBulkDismissal(currentExposure, ids, new Date().toISOString());
        if (updatedExposure !== currentExposure) {
          latestExposure.current = updatedExposure;
          void putRankingExposure(updatedExposure).then(() => {
            setExposures((current) => current.map((exposure) => exposure.id === updatedExposure.id ? updatedExposure : exposure));
            scheduleWebDavUpload();
          }).catch(() => undefined);
        }
      }
      notify(t("feed.markedRead", { count: affectedIds.size }));
    } catch (cause) {
      await putEntryLabels("updated", restoreUpdated).catch(() => undefined);
      replaceEntries(before);
      setEntryLabels(labelsBefore);
      setListReadSnapshot(new Map(before.map((entry) => [entry.id, entry.status])));
      notify(errorMessage(cause, t, "errors.sync"));
    }
  }, [config, entries, entryLabels, flushPendingEntryMutations, notify, trackQueuedEntryMutations, replaceEntries, scheduleWebDavUpload, t, visible]);

  const positionMarkAllRead = useCallback(() => {
    const trigger = markAllReadButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(273, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width));
    const top = rect.bottom + 10;
    setMarkAllReadPosition({
      top,
      left,
      arrowLeft: Math.max(18, Math.min(width - 18, rect.left + rect.width / 2 - left)),
    });
  }, []);

  const requestMarkVisibleRead = useCallback(() => {
    if (!visibleMarkReadCount) return notify(t("feed.noUnread"));
    positionMarkAllRead();
    setMarkAllReadOpen(true);
  }, [notify, positionMarkAllRead, t, visibleMarkReadCount]);

  const dismissMarkAllRead = useCallback(() => {
    setMarkAllReadOpen(false);
    window.requestAnimationFrame(() => markAllReadButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!markAllReadOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      dismissMarkAllRead();
    };
    const handleResize = () => positionMarkAllRead();
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    window.requestAnimationFrame(() => markAllReadConfirmRef.current?.focus());
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [dismissMarkAllRead, markAllReadOpen, positionMarkAllRead]);

  const dismissTopicSelection = useCallback((clearSelection = true) => {
    setTopicSelection(null);
    if (clearSelection) window.getSelection()?.removeAllRanges();
  }, []);

  const requestTopicSelection = useCallback((value: string, rect: DOMRect) => {
    const term = normalizeSelectedTopic(value);
    if (!term || followedTopics.has(term)) {
      setTopicSelection(null);
      return;
    }
    const width = Math.min(112, window.innerWidth - 24);
    const height = 44;
    const left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2));
    const top = Math.max(12, rect.top - height - 10);
    setTopicSelection({
      term,
      top,
      left,
      arrowLeft: Math.max(18, Math.min(width - 18, rect.left + rect.width / 2 - left)),
    });
  }, [followedTopics]);

  useEffect(() => {
    if (!topicSelection) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        event.preventDefault();
        topicSelectionConfirmRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        dismissTopicSelection();
      }
    };
    const dismiss = () => dismissTopicSelection();
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    window.requestAnimationFrame(() => topicSelectionConfirmRef.current?.focus());
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [dismissTopicSelection, topicSelection]);

  const closeLinkMenu = useCallback((menu: LinkMenu, restoreFocus: boolean) => {
    setLinkMenu(null);
    if (restoreFocus && menu.anchor.isConnected) {
      window.requestAnimationFrame(() => menu.anchor.focus({ preventScroll: true }));
    }
  }, []);

  /** Stable, so the memoized article body does not re-render with the menu. */
  const openLinkMenu = useCallback((link: ArticleLink) => {
    setTopicSelection(null);
    let match: LinkMenu["match"] = null;
    let matchRank = -1;
    for (const entry of entriesRef.current) {
      if (entry.status === "removed" || readLaterLinkURL(entry.url) !== link.matchURL) continue;
      const readLater = hasEntryLabel(entryLabelsRef.current, entry.id, "later");
      const rank = readLater ? 2 : readLaterFeedIdsRef.current.has(entry.feed_id) ? 0 : 1;
      if (rank > matchRank) {
        match = { entryId: entry.id, readLater };
        matchRank = rank;
      }
      if (readLater) break;
    }
    const margin = 12;
    const gap = 10;
    const width = Math.min(248, window.innerWidth - margin * 2);
    // The address line plus one row per action; a short viewport scrolls the menu instead.
    const maxHeight = window.innerHeight - margin * 2;
    const height = Math.min(maxHeight, 44 + ((match && !match.readLater ? 2 : 1) + 2) * 36);
    const left = Math.max(margin, Math.min(window.innerWidth - width - margin, link.rect.left));
    const below = link.rect.bottom + gap;
    const above = link.rect.top - gap - height;
    const fitsBelow = below + height <= window.innerHeight - margin;
    const fitsAbove = above >= margin;
    // With room on neither side, keep every action on screen even if the menu covers the link.
    const top = fitsBelow ? below : fitsAbove ? above : Math.max(margin, Math.min(window.innerHeight - margin - height, below));
    setLinkMenu({
      ...link,
      match,
      top,
      left,
      arrow: fitsBelow ? "above" : fitsAbove ? "below" : null,
      maxHeight,
      arrowLeft: Math.max(16, Math.min(width - 16, link.rect.left + Math.min(link.rect.width, width) / 2 - left)),
    });
  }, []);

  useEffect(() => {
    if (!linkMenu) return;
    const items = () => [...linkMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []];
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        closeLinkMenu(linkMenu, true);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = items();
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : event.key === "ArrowDown"
            ? (index + 1) % buttons.length
            : index <= 0 ? buttons.length - 1 : index - 1;
      buttons[next].focus();
    };
    const dismiss = (event: Event) => {
      // A menu that scrolls on a short viewport must not close itself.
      if (event.target instanceof Node && linkMenuRef.current?.contains(event.target)) return;
      closeLinkMenu(linkMenu, false);
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    window.requestAnimationFrame(() => items()[0]?.focus());
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [closeLinkMenu, linkMenu]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the menu belongs to the open article's links
    setLinkMenu(null);
  }, [selectedId]);

  /** A translated body has translated link text; the title comes from the original link. */
  const linkTitleSource = (menu: LinkMenu) => {
    if (!translatedContent || !readerSelected) return menu;
    const original = [...new DOMParser().parseFromString(readerSelected.content, "text/html").querySelectorAll("a[href]")]
      .find((anchor) => readLaterLinkURL(anchor.getAttribute("href"), readerSelected.url) === menu.matchURL);
    return original
      ? { text: original.textContent, title: original.getAttribute("title"), imageAlt: original.querySelector("img")?.getAttribute("alt") }
      : menu;
  };

  const saveLinkForLater = async (menu: LinkMenu) => {
    closeLinkMenu(menu, true);
    if (!config || readLaterSaving.has(menu.url)) return;
    const title = readLaterLinkTitle(linkTitleSource(menu), menu.url);
    // A link to an entry that is already synced tags that entry instead of importing a copy.
    if (menu.match) {
      const matched = entriesRef.current.find((entry) => entry.id === menu.match?.entryId);
      if (await setReadLater(menu.match.entryId, new Date().toISOString())) notify(t("readLater.saved", { title: matched?.title || title }));
      return;
    }
    setReadLaterSaving((current) => new Set(current).add(menu.url));
    notify(t("readLater.saving"));
    try {
      const fetchJson = <T,>(path: string, init?: RequestInit) => minifluxFetch<T>(config, path, init);
      const saved = await saveReadLaterLink(fetchJson, {
        feedId: [...readLaterFeedIdsRef.current][0],
        feedURL: readLaterFeedFileURL(window.location.href),
        link: { url: menu.url, title, tags: readerSelected ? [readLaterSourceTag(readerSelected.source)] : [] },
      });
      if (saved.feedResolved) await refreshFeedCatalog(config);
      const entry = await minifluxFetch<Entry>(config, `/v1/entries/${saved.entryId}`);
      await mergeEntryBatch([entry]);
      if (await setReadLater(entry.id, new Date().toISOString())) notify(t("readLater.saved", { title: entry.title || title }));
    } catch (cause) {
      notify(readLaterErrorMessage(cause, t));
    } finally {
      setReadLaterSaving((current) => {
        const next = new Set(current);
        next.delete(menu.url);
        return next;
      });
    }
  };

  const openLinkMatch = (menu: LinkMenu) => {
    closeLinkMenu(menu, false);
    const story = stories.find((item) => item.id === menu.match?.entryId);
    if (story) choose(story);
  };

  const openLinkInBrowser = (menu: LinkMenu) => {
    closeLinkMenu(menu, true);
    window.open(menu.url, "_blank", "noopener,noreferrer");
  };

  const copyArticleLink = async (menu: LinkMenu) => {
    closeLinkMenu(menu, true);
    await navigator.clipboard.writeText(menu.url);
    notify(t("readLater.linkCopied"));
  };

  const startResize = (kind: "sidebar" | "list", event: React.PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startValue = kind === "sidebar" ? sidebarWidth : listWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const next = startValue + moveEvent.clientX - startX;
      if (kind === "sidebar") setSidebarWidth(Math.max(190, Math.min(360, next)));
      else setListWidth(Math.max(330, Math.min(620, next)));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (settingsOpen || markAllReadOpen || topicSelection || linkMenu) return;
      if (["INPUT", "TEXTAREA"].includes((event.target as HTMLElement).tagName)) return;
      if (event.key.toLowerCase() === "j" || event.key === "ArrowDown") move(1);
      if (event.key.toLowerCase() === "k" || event.key === "ArrowUp") move(-1);
      if (event.key.toLowerCase() === "n") {
        const nextUnread = todayOrderAfter(listLayout, selectedId).find((story) => story.status === "unread");
        if (nextUnread) choose(nextUnread);
      }
      if (!selected || !config) return;
      if (event.key.toLowerCase() === "s") void toggleStarred(selected);
      if (["m", "u", "r"].includes(event.key.toLowerCase())) toggleRead(selected);
      if (event.key === "Enter") window.open(selected.url, "_blank", "noopener,noreferrer");
      if (event.key === " ") {
        event.preventDefault();
        const reader = readerRef.current;
        if (reader && reader.scrollTop + reader.clientHeight < reader.scrollHeight - 12) {
          resumeReaderAttention();
          reader.scrollBy({ top: reader.clientHeight * .8, behavior: "smooth" });
        } else move(1);
      }
      if (event.shiftKey && event.key.toLowerCase() === "a") requestMarkVisibleRead();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, move, selected, entries, listLayout, selectedId, choose, toggleRead, markAllReadOpen, requestMarkVisibleRead, settingsOpen, topicSelection, linkMenu, resumeReaderAttention]);

  /**
   * Hashtag clicks toggle the topic's global follow state. `addToCandidates` is
   * the explicit "Follow topic" action on selected text: it always follows, so
   * confirming it for an already followed topic never unfollows it.
   */
  const toggleTopicInterest = async (term: string, addToCandidates = false) => {
    if (!selected) return;
    if (!activeEvent.current || activeEvent.current.entryId !== selected.id) choose(selected);
    if (!activeEvent.current) return;
    const normalizedTerm = normalizeRecommendationTerm(term);
    if (!normalizedTerm) return;
    const currentEvent = activeEvent.current;
    const currentlySelected = followedTopicTerms([
      ...recommendationEvents.filter((event) => event.id !== currentEvent.id),
      currentEvent,
    ]).has(normalizedTerm);
    const updatedAt = new Date().toISOString();
    const operation = {
      id: crypto.randomUUID(),
      term: normalizedTerm,
      interested: addToCandidates || !currentlySelected,
      updatedAt,
    };
    const terms = addToCandidates && !currentEvent.terms.includes(normalizedTerm)
      ? [normalizedTerm, ...currentEvent.terms]
      : currentEvent.terms;
    const updatedEvent: ReadingEvent = {
      ...currentEvent,
      terms,
      topicFeedback: [...(currentEvent.topicFeedback ?? []), operation],
      updatedAt,
    };
    activeEvent.current = updatedEvent;
    if (addToCandidates) {
      setActiveCandidates((current) => current?.entryId === selected.id
        ? { ...current, terms: [...new Set([normalizedTerm, ...current.terms])], loading: false }
        : { entryId: selected.id, terms: [normalizedTerm], loading: false });
    }
    await putReadingEvent(updatedEvent);
    setEvents((current) => {
      const index = current.findIndex((event) => event.id === updatedEvent.id);
      return index < 0 ? [...current, updatedEvent] : current.map((event, i) => i === index ? updatedEvent : event);
    });
    scheduleWebDavUpload();
    notify(t(operation.interested ? "recommendation.topicSelected" : "recommendation.topicRemoved", { term }));
  };

  const followSelectedTopic = async () => {
    const selection = topicSelection;
    if (!selection) return;
    dismissTopicSelection();
    await toggleTopicInterest(selection.term, true);
  };

  const categorySources = useMemo(() => categories.flatMap((category) => {
    const categoryFeeds = feeds.filter((feed) => feed.category?.id === category.id);
    const sourceFeeds = categoryFeeds.filter((feed) => !readLaterFeedIds.has(feed.id));
    // The Read later feed is reached through its smart feed, and so is a category holding only it.
    return categoryFeeds.length && !sourceFeeds.length ? [] : [{ ...category, feeds: sourceFeeds }];
  }), [categories, feeds, readLaterFeedIds]);
  const countByFeed = useMemo(() => {
    const counts = new Map<number, number>();
    entries.forEach((entry) => {
      if (!sourceSnapshot.statuses.has(entry.id)) return;
      const statusWhenCaptured = sourceSnapshot.statuses.get(entry.id) ?? entry.status;
      if (!isEntryInSmartFeed(
        { ...entry, status: statusWhenCaptured },
        mode,
        sourceSnapshot.labels,
        readLaterFeedIds,
        todayWindow,
      )) return;
      if (mode !== "updated" && hideRead && statusWhenCaptured !== "unread") return;
      counts.set(entry.feed_id, (counts.get(entry.feed_id) ?? 0) + 1);
    });
    return counts;
  }, [entries, hideRead, mode, readLaterFeedIds, sourceSnapshot, todayWindow]);
  const visibleCategorySources = useMemo(() => categorySources.flatMap((category) => {
    const visibleFeeds = category.feeds.filter((feed) =>
      (countByFeed.get(feed.id) ?? 0) > 0
      || topic?.kind === "feed" && topic.id === feed.id,
    );
    const selected = topic?.kind === "category" && topic.id === category.id;
    return visibleFeeds.length || selected || syncProgress
      ? [{ ...category, feeds: syncProgress ? category.feeds : visibleFeeds }]
      : [];
  }), [categorySources, countByFeed, topic, syncProgress]);
  const topicTitle = topic?.kind === "category"
    ? categories.find((category) => category.id === topic.id)?.title
    : topic?.kind === "feed"
      ? feeds.find((feed) => feed.id === topic.id)?.title
      : null;
  const toggleCategory = (categoryId: number, force?: boolean) => {
    setCollapsedCategories((current) => {
      const next = new Set(current);
      const collapse = force ?? !next.has(categoryId);
      if (collapse) next.add(categoryId);
      else next.delete(categoryId);
      return next;
    });
  };
  const handleSidebarKey = (event: React.KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (!target.matches("[data-sidebar-row]")) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-sidebar-row]:not([hidden])")];
    const index = rows.indexOf(target);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      rows[Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))]?.focus();
    }
  };
  const { unreadCount, todayCount, todayUnreadCount, allCount, updatedCount, savedCount, laterCount } = useMemo(
    () => countSmartFeedEntries(entries, entryLabels, readLaterFeedIds, todayWindow),
    [entries, entryLabels, readLaterFeedIds, todayWindow],
  );
  const navCounts = useMemo(() => ({
    today: hideReadByMode.today ? todayUnreadCount : todayCount,
    all: hideReadByMode.all ? unreadCount : allCount,
    updated: updatedCount,
    saved: hideReadByMode.saved
      ? entries.reduce((count, entry) => count + (
        entry.status === "unread" && entry.starred ? 1 : 0
      ), 0)
      : savedCount,
    later: laterCount,
  }), [allCount, entries, hideReadByMode, laterCount, savedCount, todayCount, todayUnreadCount, unreadCount, updatedCount]);
  const syncProgressLabel = syncProgress
    ? `${syncProgress.kind === "search"
      ? t("sync.searching")
      : syncProgress.kind === "incremental"
        ? t("sync.incrementalSyncing")
        : t(syncProgress.phase === "unread" ? "sync.initialUnread" : syncProgress.phase === "starred" ? "sync.initialSaved" : "sync.initialRead")}${syncProgress.total ? ` ${syncProgress.loaded} / ${syncProgress.total}` : ""}`
    : "";
  if (!ready) return <main className="boot" data-theme="day"><span className="wave">▁▅█▃▇▂</span><p>{t("connect.booting")}</p></main>;
  if (!config) return <ConnectScreen onConnected={(nextConfig, nextSettings) => {
    setSettings(nextSettings);
    setConfig(nextConfig);
  }} />;

  const refreshBusy = refreshing || loading;
  const refreshStatus = refreshFailed || error
    ? t("sync.failed")
    : syncProgress
      ? syncProgressLabel
      : refreshing
        ? t("sync.fullSyncing")
        : syncedAt
          ? t("feed.syncedAt", { time: formatZonedTime(syncedAt, activeTimeZone) })
          : t("sync.refresh");
  const refreshFeeds = async () => {
    if (refreshInFlight.current || loading) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    setRefreshFailed(false);
    try {
      const syncSucceeded = await load({ mode: "full" });
      if (!syncSucceeded) {
        setRefreshFailed(true);
        return;
      }
      refreshList();
      notify(t("sync.refreshDone"));
    } catch (cause) {
      setRefreshFailed(true);
      notify(errorMessage(cause, t, "sync.refreshFailed"));
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  };

  const nav = [
    ["today", "bi-brightness-high-fill", t("sidebar.today"), navCounts.today],
    ["all", "bi-inbox", t("sidebar.all"), navCounts.all],
    ["updated", "bi-bell", t("sidebar.updated"), navCounts.updated],
    ["saved", "bi-star-fill", t("sidebar.saved"), navCounts.saved],
    ["later", "bi-bookmark-fill", t("sidebar.later"), navCounts.later],
  ] as const;

  return (
    <main className="shell" data-theme={settings.theme}>
      <div className={`workspace mobile-${mobileView}`} style={{ "--sidebar-width": `${sidebarWidth}px`, "--list-width": `${listWidth}px` } as CSSProperties}>
        <aside className="sidebar" aria-label={t("sidebar.feeds")}>
          <header className="sidebarHeader">
            <div className="sidebarBrand">
              <strong>ReadFlux</strong>
            </div>
            <div className="sidebarHeaderActions">
              <button className={`toolbarButton ${refreshBusy ? "spinning" : ""} ${refreshFailed || error ? "failed" : ""}`} aria-disabled={refreshBusy} onClick={() => void refreshFeeds()} aria-label={refreshStatus} title={refreshStatus}><i className={`bi ${refreshFailed || error ? "bi-exclamation-triangle-fill" : "bi-arrow-clockwise"}`} aria-hidden="true" /></button>
              <button className="settingsButton" onClick={() => setSettingsOpen(true)} aria-label={t("settings.title")} title={t("settings.title")}><i className="bi bi-gear" aria-hidden="true" /></button>
            </div>
            {syncProgress && <div className="sidebarProgress" aria-hidden="true"><i style={{ width: `${syncProgress.total ? Math.min(100, syncProgress.loaded / syncProgress.total * 100) : 8}%` }} /></div>}
            <span className="sr-only" role="status">{refreshStatus}</span>
          </header>
          <div className="sidebarScroll" onKeyDown={handleSidebarKey}>
            <nav>{nav.map(([key, icon, label, count]) => {
              const resetsSource = mode === key && topic !== null;
              const nextTopic = mode === key ? null : topic;
              return <button data-sidebar-row key={key} className={mode === key ? "active" : ""} onClick={() => switchListContext(key, nextTopic)} aria-label={resetsSource ? t("sidebar.resetSource", { title: label }) : undefined} title={resetsSource ? t("sidebar.resetSource", { title: label }) : undefined}><i className={`bi ${icon}`} aria-hidden="true" /><span>{label}</span><em>{resetsSource ? "↩" : settings.showFeedArticleCount ? count : ""}</em></button>;
            })}</nav>
            <div className="sideLabel"><span>{t("sidebar.subscriptions")}</span><button type="button" onClick={() => setSubscriptionsCollapsed((current) => !current)} title={t(subscriptionsCollapsed ? "sidebar.expand" : "sidebar.collapse")} aria-label={t(subscriptionsCollapsed ? "sidebar.expand" : "sidebar.collapse")} aria-expanded={!subscriptionsCollapsed}><i className={`bi ${subscriptionsCollapsed ? "bi-chevron-right" : "bi-chevron-down"}`} aria-hidden="true" /></button></div>
            {!subscriptionsCollapsed && visibleCategorySources.map((category) => {
              const collapsed = collapsedCategories.has(category.id);
              const categorySelected = topic?.kind === "category" && topic.id === category.id;
              const categoryCount = category.feeds.reduce((sum, feed) => sum + (countByFeed.get(feed.id) ?? 0), 0);
              return <section className="sourceGroup" key={category.id}>
                <div className={`groupRow ${categorySelected ? "selected" : ""}`}>
                  <button className="disclosure" onClick={() => toggleCategory(category.id)} aria-label={t(collapsed ? "sidebar.expandCategory" : "sidebar.collapseCategory", { title: category.title })} aria-expanded={!collapsed}><i className={`bi ${collapsed ? "bi-folder-fill" : "bi-folder2-open"}`} aria-hidden="true" /></button>
                  <button
                    data-sidebar-row
                    className="groupHead"
                    aria-current={categorySelected ? "page" : undefined}
                    onClick={() => switchListContext(mode, { kind: "category", id: category.id })}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); toggleCategory(category.id, true); }
                      if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); toggleCategory(category.id, false); }
                      if (event.key === " ") { event.preventDefault(); event.stopPropagation(); toggleCategory(category.id); }
                    }}
                  ><span>{category.title}</span><em>{settings.showFeedArticleCount ? categoryCount || "" : ""}</em></button>
                </div>
                {!collapsed && <div className="groupFeeds">
                  {category.feeds.map((feed) => <button data-sidebar-row className={topic?.kind === "feed" && topic.id === feed.id ? "sourceRow selected" : "sourceRow"} key={feed.id} onClick={() => switchListContext(mode, { kind: "feed", id: feed.id })}><SourceIcon src={feedIcons.get(feed.id)}>{feed.title.slice(0, 1)}</SourceIcon><span>{feed.title}</span><em>{settings.showFeedArticleCount ? countByFeed.get(feed.id) || "" : ""}</em></button>)}
                </div>}
              </section>;
            })}
          </div>
        </aside>
        <div className="resizeHandle sidebarHandle" onPointerDown={(event) => startResize("sidebar", event)} onDoubleClick={() => setSidebarWidth(250)} />

        <section className="feed">
          <header className="feedTitle">
            <button className="mobileBack" onClick={() => setMobileView("sources")}><i className="bi bi-chevron-left" aria-hidden="true" />{t("sidebar.feeds")}</button>
            <div className="feedTitleText">
              <h1>{topicTitle ? `${t(`sidebar.${mode}`)} · ${topicTitle}` : t(`sidebar.${mode}`)}</h1>
              {(settings.showFeedArticleCount || error && entries.length > 0) && <small>
                {settings.showFeedArticleCount
                  ? t(mode === "today" ? "feed.recommendedCount" : mode === "updated" ? "feed.updatedCount" : "feed.articleCount", { count: visible.length })
                  : ""}
                {settings.showFeedArticleCount && error && entries.length ? " · " : ""}
                {error && entries.length ? t("feed.offline") : ""}
              </small>}
            </div>
            <div className="feedTitleActions" role="group" aria-label={t("feed.listActions")}>
              <button ref={markAllReadButtonRef} type="button" className={markAllReadOpen ? "markAllReadSpotlight" : ""} onClick={requestMarkVisibleRead} disabled={!visibleMarkReadCount} aria-label={t("feed.markAllRead")} title={t("feed.markAllRead")}><i className="bi bi-check2-all" aria-hidden="true" /></button>
              <button type="button" className={hideRead ? "active" : ""} disabled={!unreadOnlyApplies(mode)} onClick={() => { if (!unreadOnlyApplies(mode)) return; resetRenderedStories(); setListReadSnapshot(new Map(entries.map((entry) => [entry.id, entry.status]))); setHideReadByMode((current) => ({ ...current, [mode]: !current[mode] })); }} aria-label={t("feed.unreadOnly")} title={t(!unreadOnlyApplies(mode) ? "feed.unreadOnly" : hideRead ? "feed.showAll" : "feed.unreadOnly")} aria-pressed={hideRead}><i className="bi bi-filter-circle" aria-hidden="true" /></button>
            </div>
          </header>
          {markAllReadOpen && <>
            <div className="markAllReadBackdrop" role="presentation" onMouseDown={dismissMarkAllRead} />
            <section
              className="markAllReadConfirm"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mark-all-read-title"
              style={{
                top: markAllReadPosition.top,
                left: markAllReadPosition.left,
                "--mark-all-arrow-left": `${markAllReadPosition.arrowLeft}px`,
              } as CSSProperties}
            >
              <h2 id="mark-all-read-title">{t("feed.markAllReadConfirm", { count: visibleMarkReadCount })}</h2>
              <button ref={markAllReadConfirmRef} type="button" onClick={() => { setMarkAllReadOpen(false); void markVisibleRead(); }}>{t("common.confirm")}</button>
            </section>
          </>}
          <div className="storyList" ref={storyListRef} onScroll={handleStoryListScroll}>
            {pendingNew > 0 && <button className="newArticlesPill" onClick={refreshList}>{t("feed.newArticles", { count: pendingNew })}</button>}
            {visible.length ? <>{renderedRows.map((row) => {
              if (row.kind === "tier") {
                return <h3 key={row.key} className="storyTier">
                  <span>{t(SMART_FEED_TIER_LABELS[row.bucket] ?? SMART_FEED_TIER_LABELS[5])}</span>
                  <span>{t("feed.tierCount", { count: row.count })}</span>
                </h3>;
              }
              if (row.kind === "bundle") {
                return <StoryBundle
                  key={row.key}
                  row={row}
                  selectedId={selected?.id ?? null}
                  feedIcon={storyIcon(row.feedId)}
                  todayClock={todayClock}
                  timeZone={activeTimeZone}
                  locale={i18n.resolvedLanguage ?? "en"}
                  onChoose={openStory}
                  onToggle={expandBundle}
                  t={t}
                />;
              }
              if (row.kind === "collapse") {
                return <button key={row.key} type="button" className="storyBundleToggle collapse" aria-expanded onKeyDown={keepButtonKeysFromReader} onClick={() => setBundleOpen(row.bundleKey, false)}>
                  <i className="bi bi-chevron-up" aria-hidden="true" />{t("feed.bundleCollapse", { count: row.total })}
                </button>;
              }
              const { story } = row;
              return <StoryRow
                key={row.key}
                story={story}
                selected={selected?.id === story.id}
                updated={story.status === "read" && hasEntryLabel(entryLabels, story.id, "updated")}
                readLater={hasEntryLabel(entryLabels, story.id, "later")}
                feedIcon={storyIcon(story.feed_id)}
                todayClock={todayClock}
                timeZone={activeTimeZone}
                locale={i18n.resolvedLanguage ?? "en"}
                onChoose={openStory}
                t={t}
              />;
            })}{renderedRows.length < listLayout.rows.length && <button className="storyListMore" type="button" onClick={revealMoreStories}>{t("feed.showMore", { count: Math.min(STORY_RENDER_BATCH_SIZE, listLayout.rows.length - renderedRows.length) })}</button>}</> : null}
          </div>
          {!visible.length && (loading && !entries.length
            ? <div className="empty storyListState"><b className="loadingMark">↻</b><h2>{t("feed.syncing")}</h2><p>{t("feed.syncingHint")}</p></div>
            : error && !entries.length
              ? <div className="empty storyListState errorState"><b>!</b><h2>{t("feed.connectionFailed")}</h2><p>{t(error.key, { status: error.status })}</p><button onClick={() => void load()}>{t("feed.reconnect")}</button></div>
              : <div className="empty storyListState"><b>✓</b><h2>{t("feed.empty")}</h2><p>{t(mode === "later" ? "feed.laterEmptyHint" : "feed.emptyHint")}</p></div>)}
        </section>
        <div className="resizeHandle listHandle" onPointerDown={(event) => startResize("list", event)} onDoubleClick={() => setListWidth(430)} />

        {/* Capture, so reader controls that stop key propagation still resume reading. */}
        <article className="reader" onKeyDownCapture={resumeReaderAttention}>
          {selected ? <>
            <div className="readerScroll" ref={readerRef} onScroll={(event) => {
              if (!activeEvent.current) return;
              const target = event.currentTarget;
              const depth = target.scrollHeight <= target.clientHeight ? 1 : target.scrollTop / (target.scrollHeight - target.clientHeight);
              activeEvent.current.scrollDepth = Math.max(activeEvent.current.scrollDepth, Math.min(1, depth));
            }}>
              <div className="readerToolbar"><button className="mobileBack" onClick={() => { navigateToList(); setMobileView("list"); }}><i className="bi bi-chevron-left" aria-hidden="true" />{t("reader.backToArticles")}</button><div onKeyDown={keepButtonKeysFromReader}>
                <button title={t(selected.status === "read" ? "reader.markUnread" : "reader.markRead")} aria-label={t(selected.status === "read" ? "reader.markUnread" : "reader.markRead")} onClick={() => toggleRead(selected)}><i className={`bi ${selected.status === "read" ? "bi-circle" : "bi-circle-fill"}`} aria-hidden="true" /></button>
                <button className={selected.starred ? "pressed" : ""} title={t(selected.starred ? "reader.unsave" : "reader.save")} aria-label={t(selected.starred ? "reader.unsave" : "reader.save")} aria-pressed={selected.starred} onClick={() => void toggleStarred(selected)}><i className={`bi ${selected.starred ? "bi-star-fill" : "bi-star"}`} aria-hidden="true" /></button>
                <button className={selectedReadLater ? "pressed" : ""} title={t(selectedReadLater ? "readLater.remove" : "readLater.save")} aria-label={t(selectedReadLater ? "readLater.remove" : "readLater.save")} aria-pressed={selectedReadLater} onClick={() => void toggleReadLater(selected)}><i className={`bi ${selectedReadLater ? "bi-bookmark-fill" : "bi-bookmark"}`} aria-hidden="true" /></button>
                <a href={selected.url} target="_blank" rel="noopener noreferrer" title={t("reader.openOriginal")} aria-label={t("reader.openOriginal")}><i className="bi bi-box-arrow-up-right" aria-hidden="true" /></a>
                <button title={t("reader.copyLink")} aria-label={t("reader.copyLink")} onClick={async () => { await navigator.clipboard.writeText(selected.url); notify(t("reader.linkCopied")); }}><i className="bi bi-copy" aria-hidden="true" /></button>
              </div></div>
              <p className="crumb">{selected.category} · {selected.source}</p>
              <ArticleMetadata
                key={selected.id}
                story={selected}
                feedIcon={storyIcon(selected.feed_id)}
                timeZone={activeTimeZone}
                onReadingTick={recordReadingTick}
                onTextSelection={requestTopicSelection}
                topics={readerSelected && <ArticleTopics
                  terms={selectedCandidateTerms}
                  followed={followedTopics}
                  loading={activeCandidates?.entryId === selected.id && activeCandidates.loading}
                  onToggle={(term) => void toggleTopicInterest(term)}
                  t={t}
                />}
                titleChanges={shownTitleChanges}
                changeCount={changeCount}
                t={t}
              />
              {aiConfig && <AiArticleControls
                summary={aiSummary}
                summaryBusy={aiSummaryBusy}
                translation={aiTranslation}
                translating={aiTranslating}
                language={aiLanguageLabel(aiLanguage, i18n.resolvedLanguage ?? "en")}
                disabled={!aiArticle || aiArticle.id !== selected.id}
                onSummary={articleAi.toggleSummary}
                onTranslation={articleAi.toggleTranslation}
                t={t}
              />}
              {readerSelected?.id !== selected.id
                ? <div className="articleLoading" role="status"><b className="loadingMark">↻</b><p>{t("reader.loadingContent")}</p></div>
                : contentLoadingId === selected.id
                ? <div className="articleLoading" role="status"><b className="loadingMark">↻</b><p>{t("reader.loadingContent")}</p></div>
                : contentError?.id === selected.id
                  ? <div className="articleLoading errorState"><b>!</b><p>{t(contentError.error.key, { status: contentError.error.status })}</p><button onClick={() => void loadEntryContent(selected.id)}>{t("common.retry")}</button></div>
                  : <>
                    {aiConfig && aiSummary?.open && <AiSummaryPanel
                      summary={aiSummary}
                      onCopy={() => void copyAiSummary()}
                      onRetry={articleAi.retrySummary}
                      t={t}
                    />}
                    <ArticleBody
                      content={translatedContent ?? readerSelected.content}
                      markedHtml={bodyChanges?.html}
                      articleURL={readerSelected.url}
                      minifluxURL={config.url}
                      imageMode={selectedImageMode}
                      onTextSelection={translatedContent ? ignoreTextSelection : requestTopicSelection}
                      onLinkClick={openLinkMenu}
                      t={t}
                    />
                  </>}
              {showReadLaterTicket && <ReadLaterTicket
                story={selected}
                tagged={selectedReadLater}
                next={nextReadLater}
                onSave={() => void finishReadLater(selected, true)}
                onRemove={() => void finishReadLater(selected, false)}
                onOpenNext={() => { if (nextReadLater) openStory(nextReadLater); }}
                onPutBack={() => void toggleReadLater(selected)}
                t={t}
              />}
              {/* A saved link is not ranked. */}
              {!readLaterFeedIds.has(selected.feed_id) && <RecommendationBreakdown
                story={selected}
                mode={mode}
                listedStatus={listReadSnapshot.get(selected.id) ?? selected.status}
                timeBucket={frozenVisibleOrder.timeBuckets?.get(selected.id) ?? smartFeedTimeBucket(selected.published_at, todayClock, activeTimeZone)}
                source={interest.sources.get(selected.feed_id)}
                sourceBaseline={interest.sourceBaseline}
                topics={interest.topics}
                now={recommendationSnapshot.now}
                locale={i18n.resolvedLanguage ?? "en"}
                t={t}
              />}
            </div>
            {changeCount > 0 && <ArticleChangeTip container={readerRef} t={t} />}
            {topicSelection && <>
              <div className="topicSelectionBackdrop" role="presentation" onMouseDown={() => dismissTopicSelection()} />
              <section
                className="topicSelectionConfirm"
                role="dialog"
                aria-modal="true"
                aria-label={t("recommendation.followSelectedTopic")}
                style={{
                  top: topicSelection.top,
                  left: topicSelection.left,
                  "--topic-selection-arrow-left": `${topicSelection.arrowLeft}px`,
                } as CSSProperties}
              >
                <button ref={topicSelectionConfirmRef} type="button" onClick={() => void followSelectedTopic()}>{t("recommendation.followSelectedTopic")}</button>
              </section>
            </>}
            {linkMenu && <>
              <div className="linkMenuBackdrop" role="presentation" onMouseDown={() => closeLinkMenu(linkMenu, true)} />
              <div
                ref={linkMenuRef}
                className={`linkMenu ${linkMenu.arrow === "below" ? "above" : ""} ${linkMenu.arrow ? "" : "detached"}`}
                role="menu"
                aria-label={t("readLater.menuLabel", { host: linkHost(linkMenu.url) })}
                style={{
                  top: linkMenu.top,
                  left: linkMenu.left,
                  maxHeight: linkMenu.maxHeight,
                  "--link-menu-arrow-left": `${linkMenu.arrowLeft}px`,
                } as CSSProperties}
              >
                <p className="linkMenuAddress" aria-hidden="true" title={linkMenu.url}>{linkMenu.url.replace(/^https?:\/\/(www\.)?/, "")}</p>
                {linkMenu.match?.readLater
                  ? <button type="button" role="menuitem" onClick={() => openLinkMatch(linkMenu)}><i className="bi bi-bookmark-check-fill" aria-hidden="true" />{t("readLater.openSaved")}</button>
                  : <button type="button" role="menuitem" disabled={readLaterSaving.has(linkMenu.url)} onClick={() => void saveLinkForLater(linkMenu)}><i className="bi bi-bookmark-plus" aria-hidden="true" />{t(readLaterSaving.has(linkMenu.url) ? "readLater.saving" : "readLater.save")}</button>}
                {linkMenu.match && !linkMenu.match.readLater && <button type="button" role="menuitem" onClick={() => openLinkMatch(linkMenu)}><i className="bi bi-journal-text" aria-hidden="true" />{t("readLater.openInReader")}</button>}
                <button type="button" role="menuitem" onClick={() => openLinkInBrowser(linkMenu)}><i className="bi bi-box-arrow-up-right" aria-hidden="true" />{t("readLater.openLink")}</button>
                <button type="button" role="menuitem" onClick={() => void copyArticleLink(linkMenu)}><i className="bi bi-copy" aria-hidden="true" />{t("readLater.copyLink")}</button>
              </div>
            </>}
          </> : route.kind === "article" ? <div className={`empty readerEmpty ${contentError?.id === route.entryId ? "errorState" : ""}`}>
            <b className={contentError?.id === route.entryId ? "" : "loadingMark"}>{contentError?.id === route.entryId ? "!" : "↻"}</b>
            <h2>{t(contentError?.id === route.entryId ? "reader.contentFailed" : "reader.loadingContent")}</h2>
            {contentError?.id === route.entryId && <p>{t(contentError.error.key, { status: contentError.error.status })}</p>}
            <div>{contentError?.id === route.entryId && <button onClick={() => void loadEntryContent(route.entryId)}>{t("common.retry")}</button>}<button onClick={navigateToList}>{t("reader.backToArticles")}</button></div>
          </div> : <div className="empty readerEmpty"><b>☷</b><h2>{t("reader.select")}</h2><p>{t("reader.selectHint")}</p></div>}
        </article>
      </div>

      {settingsOpen && <SettingsDialog
        config={config}
        feeds={feeds}
        referrerScope={referrerScope}
        imageProxyAvailable={imageProxyAvailable}
        events={recommendationEvents}
        settings={settings}
        timeZone={activeTimeZone}
        timeZoneSource={timeZoneSelection.source}
        sourceAffinities={interest.sources}
        sourceBaseline={interest.sourceBaseline}
        topicAffinities={interest.topics}
        exposures={recommendationExposures}
        starredCount={savedCount}
        onClose={() => setSettingsOpen(false)}
        onSettingsChange={setSettings}
        onImageModeChange={(feedId) => {
          if (selected && (feedId === undefined || feedId === selected.feed_id)) {
            void loadEntryContent(selected.id);
          }
        }}
        onEventsChange={(next) => {
          if (activeEvent.current) {
            const updatedActiveEvent = next.find((event) => event.id === activeEvent.current?.id);
            activeEvent.current = updatedActiveEvent ? { ...updatedActiveEvent } : null;
          }
          setEvents(next.filter((event) => !event.remoteClientId));
        }}
        onExportRecommendationData={exportRecommendationData}
        webDavConfig={webDavConfig}
        webDavStatus={webDavStatus}
        onSaveWebDav={handleSaveWebDav}
        onSyncWebDav={runWebDavSync}
        onDisconnectWebDav={handleDisconnectWebDav}
        aiConfig={aiConfig}
        aiLanguage={aiLanguage}
        onSaveAi={(next) => {
          saveAiConfig(next);
          setAiConfig(next);
        }}
        onDisconnectAi={async () => {
          clearAiConfig();
          setAiConfig(null);
          await clearAiResults().catch(() => undefined);
          setAiResultsEpoch((epoch) => epoch + 1);
        }}
        onAiResultsCleared={() => setAiResultsEpoch((epoch) => epoch + 1)}
        onDisconnect={() => {
          clearConnection();
          setSettingsOpen(false);
          setConfig(null);
        }}
        onSyncEntries={async () => {
          const succeeded = await load({ mode: "full" });
          if (succeeded) {
            refreshList();
            notify(t("sync.refreshDone"));
          } else {
            notify(t("sync.refreshFailed"));
          }
        }}
        onResetSync={async () => {
          syncResetInProgress.current = true;
          resetRenderedStories();
          try {
            while (syncInFlight.current) {
              await new Promise((resolve) => window.setTimeout(resolve, 50));
            }
            await resetEntrySync();
            syncStateRef.current = null;
            sourceSnapshotInitialized.current = false;
            setSourceSnapshot({ statuses: new Map(), labels: new Map() });
            replaceEntries([]);
            setEntryLabels((current) => withEntryLabel(current, "updated", [...current.keys()].map((id) => [id, null] as const)));
            setListReadSnapshot(new Map());
            setSelectedId(null);
            setSyncedAt(null);
            setSyncProgress(null);
            setContentError(null);
            setSettingsOpen(false);
            notify(t("sync.resetDone"));
          } finally {
            syncResetInProgress.current = false;
          }
          await load({ mode: "full" });
        }}
        syncBusy={loading}
        notify={notify}
      />}
      {toast && <div className="toast" role="status">✓　{toast.message}{toast.action && <button type="button" onKeyDown={keepButtonKeysFromReader} onClick={() => {
        const { run } = toast.action!;
        window.clearTimeout(toastTimer.current);
        setToast(null);
        run();
      }}>{toast.action.label}</button>}</div>}
    </main>
  );
}
