import { NextResponse } from "next/server";
import { normalizeTrendRadarSettings } from "@/lib/trendradar-settings";
import { getTrendRadarSettings, writeTrendRadarSettings } from "@/lib/trendradar-settings.server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  return NextResponse.json(getTrendRadarSettings());
}

export async function PUT(request: Request) {
  try {
    const body = await request.json() as {
      ingestionEngine?: unknown;
      schedule?: unknown;
      sources?: unknown;
      firecrawlSources?: unknown;
    };
    const current = getTrendRadarSettings();
    const candidate = normalizeTrendRadarSettings({
      ...current,
      ingestionEngine: body.ingestionEngine ?? current.ingestionEngine,
      schedule: body.schedule ?? current.schedule,
      sources: Array.isArray(body.sources) ? body.sources : current.sources,
      firecrawlSources: Array.isArray(body.firecrawlSources) ? body.firecrawlSources : current.firecrawlSources,
    });
    if (!candidate.sources.length) return NextResponse.json({ message: "At least one TrendRadar RSS source is required." }, { status: 400 });
    if (!candidate.firecrawlSources.length) return NextResponse.json({ message: "At least one Firecrawl source is required." }, { status: 400 });
    return NextResponse.json(writeTrendRadarSettings(candidate));
  } catch (error) {
    return NextResponse.json({ message: error instanceof Error ? error.message : "Could not save TrendRadar settings." }, { status: 400 });
  }
}
