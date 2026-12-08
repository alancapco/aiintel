import { normalizePublishedAt } from "@/lib/display-date";
import { enrichListingItem, getFirecrawlApiKey, publicationStableId, scrapeListingSource, type FirecrawlPublication } from "@/lib/firecrawl";
import { pruneTrendRadarFeed, type TrendRadarFeed, type TrendRadarItem } from "@/lib/trendradar";
import { getTrendRadarSettings } from "@/lib/trendradar-settings.server";

export type FirecrawlSyncSummary = {
  fetched: number;
  added: number;
  retained: number;
  purged: number;
  successful: string[];
  failed: string[];
  attempted: number;
  pdfsFound: number;
  pdfsParsed: number;
  pdfsFailed: number;
};

function buildSummary(publication: FirecrawlPublication) {
  const subject = publication.identity.subject?.trim();
  if (subject) return subject;
  if (publication.extractedText) return publication.extractedText.slice(0, 320);
  return `${publication.title} collected from the regulatory listing. PDF content was not available yet.`;
}

function toFeedItem(sourceId: string, sourceName: string, jurisdiction: string, publication: FirecrawlPublication): TrendRadarItem {
  const now = new Date().toISOString();
  const canonicalUrl = publication.attachmentUrls[0] || publication.url;
  return {
    id: publicationStableId(sourceId, publication),
    kind: "firecrawl",
    title: publication.title,
    sourceId,
    source: sourceName,
    rank: null,
    url: canonicalUrl,
    publishedAt: normalizePublishedAt(publication.publishedAt),
    summary: buildSummary(publication),
    author: null,
    firstSeenAt: now,
    lastSeenAt: now,
    crawlCount: 1,
    attachmentUrls: publication.attachmentUrls,
    extractedText: publication.extractedText,
    extractionStatus: publication.extractionStatus,
    extractionWarnings: publication.extractionWarnings,
    documentType: publication.identity.documentType || publication.publicationType,
    referenceNumber: publication.identity.referenceNumber || publication.referenceNumber,
    effectiveDate: publication.identity.effectiveDate,
    responseDeadline: publication.identity.responseDeadline,
    jurisdiction,
  };
}

export async function syncConfiguredFirecrawlSources(baseFeed: TrendRadarFeed) {
  if (!getFirecrawlApiKey()) {
    throw new Error("FIRECRAWL_API_KEY is not configured. Add it to .env.local before syncing with Firecrawl.");
  }

  baseFeed = pruneTrendRadarFeed(baseFeed);
  const sources = getTrendRadarSettings().firecrawlSources.filter((source) => source.enabled);
  const successful: string[] = [];
  const failed: string[] = [];
  const liveItems: TrendRadarItem[] = [];
  let pdfsFound = 0;
  let pdfsParsed = 0;
  let pdfsFailed = 0;

  const results = await Promise.allSettled(sources.map(async (source) => {
    const listing = await scrapeListingSource(source);
    const publications: FirecrawlPublication[] = [];
    for (const item of listing.items) {
      publications.push(await enrichListingItem(item, source));
    }
    return { source, publications };
  }));

  results.forEach((result, index) => {
    const source = sources[index];
    if (result.status !== "fulfilled") {
      failed.push(`${source.name}: ${result.reason instanceof Error ? result.reason.message : "unavailable"}`);
      return;
    }
    successful.push(source.name);
    for (const publication of result.value.publications) {
      pdfsFound += publication.pdfsFound;
      pdfsParsed += publication.pdfsParsed;
      pdfsFailed += publication.pdfsFailed;
      liveItems.push(toFeedItem(source.id, source.name, source.jurisdiction, publication));
    }
  });

  // Firecrawl runs replace prior Firecrawl and RSS rows so the queue matches
  // the selected engine only. Hotlist rows from an upstream snapshot are kept.
  const retained = baseFeed.items.filter((item) => item.kind === "hotlist");
  const existingUrls = new Set(retained.map((item) => item.url).filter(Boolean));
  const seenIds = new Set<string>();
  const seenUrls = new Set(existingUrls);
  const dedupedLive: TrendRadarItem[] = [];
  for (const item of liveItems) {
    if (item.url && seenUrls.has(item.url)) continue;
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    if (item.url) seenUrls.add(item.url);
    dedupedLive.push(item);
  }
  const items = [...retained, ...dedupedLive];
  const firecrawlItems = items.filter((item) => item.kind === "firecrawl");

  const feed: TrendRadarFeed = pruneTrendRadarFeed({
    ...baseFeed,
    source: {
      ...baseFeed.source,
      workflow: "Firecrawl regulatory sources",
      totalItems: items.length,
      rssItems: 0,
      rssFeedCount: 0,
      firecrawlItems: firecrawlItems.length,
      firecrawlSourceCount: new Set(firecrawlItems.map((item) => item.sourceId)).size,
      syncedAt: new Date().toISOString(),
    },
    items,
  });

  return {
    feed,
    summary: {
      fetched: liveItems.length,
      added: dedupedLive.length,
      retained: feed.items.length,
      purged: Math.max(0, items.length - feed.items.length),
      successful,
      failed,
      attempted: sources.length,
      pdfsFound,
      pdfsParsed,
      pdfsFailed,
    } satisfies FirecrawlSyncSummary,
  };
}
