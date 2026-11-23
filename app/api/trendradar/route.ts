import { NextResponse } from "next/server";
import { syncConfiguredFirecrawlSources } from "@/lib/firecrawl-feeds";
import { syncConfiguredRssFeeds } from "@/lib/rss-feeds";
import { getTrendRadarFeed, persistTrendRadarFeed, pruneTrendRadarFeed } from "@/lib/trendradar";
import { getTrendRadarSettings } from "@/lib/trendradar-settings.server";

export async function GET() {
  return NextResponse.json(getTrendRadarFeed());
}

export async function POST() {
  try {
    const settings = getTrendRadarSettings();
    const base = pruneTrendRadarFeed(getTrendRadarFeed());
    if (settings.ingestionEngine === "firecrawl") {
      const result = await syncConfiguredFirecrawlSources(base);
      const feed = pruneTrendRadarFeed(result.feed);
      persistTrendRadarFeed(feed);
      return NextResponse.json({ ...feed, sync: result.summary, ingestionEngine: "firecrawl" });
    }

    const result = await syncConfiguredRssFeeds(base);
    const feed = pruneTrendRadarFeed(result.feed);
    persistTrendRadarFeed(feed);
    return NextResponse.json({
      ...feed,
      sync: {
        ...result.summary,
        pdfsFound: 0,
        pdfsParsed: 0,
        pdfsFailed: 0,
      },
      ingestionEngine: "trendradar",
    });
  } catch (error) {
    return NextResponse.json({
      message: error instanceof Error ? error.message : "Sync failed",
    }, { status: 400 });
  }
}
