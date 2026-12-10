/**
 * Today shows at most this many full cards per feed in each time tier. The
 * rest of that feed's tier collapses into one bundle card. Offline evaluation
 * of a December 2026 export found the entries beyond a feed's first few in a
 * tier were rarely opened or read, while a smaller cap would have collapsed a
 * noticeable share of engaged reads.
 */
export const TODAY_FEED_CAP = 3;
/** Titles a collapsed bundle lists before its expand button. */
export const BUNDLE_PREVIEW_COUNT = 3;

export type TodayLayoutStory = { id: number; feed_id: number };

export type TodayListRow<S extends TodayLayoutStory> =
  | { kind: "tier"; key: string; bucket: number; count: number }
  | { kind: "story"; key: string; story: S; bundleKey?: string }
  | { kind: "bundle"; key: string; feedId: number; preview: S[]; members: S[]; total: number }
  | { kind: "collapse"; key: string; bundleKey: string; feedId: number; total: number };

export type TodayLayout<S extends TodayLayoutStory> = {
  rows: TodayListRow<S>[];
  /** Stories in the order list keys visit them: full cards and bundle titles. */
  order: S[];
  /** Row index of every story shown as a card or a bundle title. */
  rowOf: ReadonlyMap<number, number>;
  /**
   * For each entry a closed bundle hides, the `order` index of that bundle's
   * last listed title, so navigation from a hidden selection continues there.
   */
  hiddenAnchor: ReadonlyMap<number, number>;
};

/**
 * Lays out an already sorted list. With a `feedCap`, each feed shows that many
 * cards per tier, and its further entries form a bundle placed where the first
 * of them would have been. An expanded bundle, or one hiding `reveal` beyond
 * its preview, shows its entries as cards followed by a collapse row. Tier
 * headers appear with `showTiers`.
 */
/**
 * The `order` index list keys reach from `selectedId` by `delta`, clamped to
 * the list. A selection hidden in a closed bundle sits just after the bundle's
 * last listed title, so the next step lands after the bundle and the previous
 * step on that title. Without a selection, stepping starts from the top.
 */
export function stepTodayOrder<S extends TodayLayoutStory>(layout: TodayLayout<S>, selectedId: number | null, delta: number) {
  const { order, hiddenAnchor } = layout;
  if (!order.length) return -1;
  const current = order.findIndex((story) => story.id === selectedId);
  const anchor = selectedId === null ? undefined : hiddenAnchor.get(selectedId);
  const target = current >= 0
    ? current + delta
    : anchor !== undefined
      ? anchor + delta + (delta < 0 ? 1 : 0)
      : delta;
  return Math.max(0, Math.min(order.length - 1, target));
}

/**
 * Entries after the selection in screen order, then from the top, for finding
 * the next unread entry. A hidden selection continues after its bundle.
 */
export function todayOrderAfter<S extends TodayLayoutStory>(layout: TodayLayout<S>, selectedId: number | null) {
  const { order, hiddenAnchor } = layout;
  const current = order.findIndex((story) => story.id === selectedId);
  const anchor = selectedId === null ? undefined : hiddenAnchor.get(selectedId);
  const start = current >= 0 ? current + 1 : anchor !== undefined ? anchor + 1 : 0;
  return [...order.slice(start), ...order.slice(0, start)];
}

export function layoutTodayList<S extends TodayLayoutStory>(stories: readonly S[], options: {
  bucketOf: (story: S) => number;
  feedCap: number | null;
  showTiers: boolean;
  expanded: ReadonlySet<string>;
  /** Bundles the user closed; these stay closed even when they hide `reveal`. */
  collapsed?: ReadonlySet<string>;
  reveal?: number | null;
}): TodayLayout<S> {
  const rows: TodayListRow<S>[] = [];
  const tiers: { bucket: number; stories: S[] }[] = [];
  stories.forEach((story) => {
    const bucket = options.bucketOf(story);
    const last = tiers[tiers.length - 1];
    if (last && last.bucket === bucket) last.stories.push(story);
    else tiers.push({ bucket, stories: [story] });
  });

  tiers.forEach(({ bucket, stories: tierStories }) => {
    if (options.showTiers) rows.push({ kind: "tier", key: `tier:${bucket}`, bucket, count: tierStories.length });
    // One pass to find each feed's overflow, one to place it, so a large backlog stays linear.
    const overflow = new Map<number, S[]>();
    const bundledIds = new Set<number>();
    const seen = new Map<number, number>();
    tierStories.forEach((story) => {
      const count = (seen.get(story.feed_id) ?? 0) + 1;
      seen.set(story.feed_id, count);
      if (options.feedCap === null || count <= options.feedCap) return;
      const members = overflow.get(story.feed_id);
      if (members) members.push(story);
      else overflow.set(story.feed_id, [story]);
      bundledIds.add(story.id);
    });
    tierStories.forEach((story) => {
      if (!bundledIds.has(story.id)) {
        rows.push({ kind: "story", key: `story:${story.id}`, story });
        return;
      }
      const bundled = overflow.get(story.feed_id)!;
      if (bundled[0] !== story) return;
      const bundleKey = `bundle:${bucket}:${story.feed_id}`;
      // A selected entry the preview does not list opens its bundle, unless the user closed it.
      const open = !options.collapsed?.has(bundleKey) && (options.expanded.has(bundleKey)
        || (options.reveal != null && bundled.slice(BUNDLE_PREVIEW_COUNT).some((member) => member.id === options.reveal)));
      if (open) {
        bundled.forEach((member) => rows.push({ kind: "story", key: `story:${member.id}`, story: member, bundleKey }));
        rows.push({ kind: "collapse", key: `collapse:${bucket}:${story.feed_id}`, bundleKey, feedId: story.feed_id, total: bundled.length });
        return;
      }
      rows.push({ kind: "bundle", key: bundleKey, feedId: story.feed_id, preview: bundled.slice(0, BUNDLE_PREVIEW_COUNT), members: bundled, total: bundled.length });
    });
  });

  const order: S[] = [];
  const rowOf = new Map<number, number>();
  const hiddenAnchor = new Map<number, number>();
  rows.forEach((row, index) => {
    const shown = row.kind === "story" ? [row.story] : row.kind === "bundle" ? row.preview : [];
    shown.forEach((story) => {
      order.push(story);
      rowOf.set(story.id, index);
    });
    if (row.kind === "bundle") {
      row.members.slice(row.preview.length).forEach((story) => hiddenAnchor.set(story.id, order.length - 1));
    }
  });
  return { rows, order, rowOf, hiddenAnchor };
}
