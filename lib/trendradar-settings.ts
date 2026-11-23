import configuredSources from "@/config/english-rss.json";
import configuredFirecrawlSources from "@/config/firecrawl-sources.json";

export type IngestionEngine = "trendradar" | "firecrawl";

export type TrendRadarSource = {
  id: string;
  name: string;
  homepage: string;
  url: string;
  enabled: boolean;
};

export type FirecrawlSource = {
  id: string;
  name: string;
  homepage: string;
  url: string;
  jurisdiction: string;
  publicationType: string;
  waitFor: number;
  extractPrompt: string;
  enabled: boolean;
};

export type TrendRadarSchedule = {
  label: string;
  cron: string;
  timezone: string;
};

export type TrendRadarSettings = {
  version: 1;
  updatedAt: string | null;
  ingestionEngine: IngestionEngine;
  schedule: TrendRadarSchedule;
  sources: TrendRadarSource[];
  firecrawlSources: FirecrawlSource[];
};

export const DEFAULT_TREND_RADAR_SCHEDULE: TrendRadarSchedule = {
  label: "Weekly · Monday",
  cron: "15 1 * * 1",
  timezone: "UTC",
};

export const DEFAULT_TREND_RADAR_SOURCES: TrendRadarSource[] = configuredSources.map((source) => ({ ...source, enabled: true }));

export const DEFAULT_FIRECRAWL_SOURCES: FirecrawlSource[] = configuredFirecrawlSources.map((source) => ({
  ...source,
  waitFor: typeof source.waitFor === "number" ? source.waitFor : 3000,
  extractPrompt: String(source.extractPrompt ?? ""),
  enabled: true,
}));

function normalizeEngine(value: unknown): IngestionEngine {
  return value === "firecrawl" ? "firecrawl" : "trendradar";
}

function normalizeRssSources(sources: unknown): TrendRadarSource[] {
  const list = Array.isArray(sources) ? sources : DEFAULT_TREND_RADAR_SOURCES;
  return list.map((source) => {
    const item = source && typeof source === "object" ? source as Partial<TrendRadarSource> : {};
    return {
      id: String(item.id ?? "source").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "source",
      name: String(item.name ?? "Unnamed source").trim() || "Unnamed source",
      homepage: String(item.homepage ?? item.url ?? "").trim(),
      url: String(item.url ?? "").trim(),
      enabled: item.enabled !== false,
    };
  }).filter((source) => source.url);
}

function normalizeFirecrawlSources(sources: unknown): FirecrawlSource[] {
  const list = Array.isArray(sources) ? sources : DEFAULT_FIRECRAWL_SOURCES;
  return list.map((source) => {
    const item = source && typeof source === "object" ? source as Partial<FirecrawlSource> : {};
    const defaults = DEFAULT_FIRECRAWL_SOURCES.find((candidate) => candidate.id === item.id);
    return {
      id: String(item.id ?? defaults?.id ?? "firecrawl-source").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "firecrawl-source",
      name: String(item.name ?? defaults?.name ?? "Unnamed Firecrawl source").trim() || "Unnamed Firecrawl source",
      homepage: String(item.homepage ?? item.url ?? defaults?.homepage ?? "").trim(),
      url: String(item.url ?? defaults?.url ?? "").trim(),
      jurisdiction: String(item.jurisdiction ?? defaults?.jurisdiction ?? "").trim(),
      publicationType: String(item.publicationType ?? defaults?.publicationType ?? "other").trim() || "other",
      waitFor: Math.max(0, Number(item.waitFor ?? defaults?.waitFor ?? 3000) || 0),
      extractPrompt: String(item.extractPrompt ?? defaults?.extractPrompt ?? "").trim(),
      enabled: item.enabled !== false,
    };
  }).filter((source) => source.url);
}

export function normalizeTrendRadarSettings(value: unknown): TrendRadarSettings {
  const input = value && typeof value === "object" ? value as Partial<TrendRadarSettings> : {};
  const scheduleInput = input.schedule && typeof input.schedule === "object" ? input.schedule as Partial<TrendRadarSchedule> : {};
  const requestedCron = String(scheduleInput.cron ?? DEFAULT_TREND_RADAR_SCHEDULE.cron).trim();
  const cron = /^[0-9*/?,\- ]+$/.test(requestedCron) ? requestedCron : DEFAULT_TREND_RADAR_SCHEDULE.cron;
  const sources = normalizeRssSources(input.sources);
  const firecrawlSources = normalizeFirecrawlSources(input.firecrawlSources);
  return {
    version: 1,
    updatedAt: typeof input.updatedAt === "string" ? input.updatedAt : null,
    ingestionEngine: normalizeEngine(input.ingestionEngine),
    schedule: {
      label: String(scheduleInput.label ?? DEFAULT_TREND_RADAR_SCHEDULE.label),
      cron: cron || DEFAULT_TREND_RADAR_SCHEDULE.cron,
      timezone: String(scheduleInput.timezone ?? DEFAULT_TREND_RADAR_SCHEDULE.timezone),
    },
    sources: sources.length ? sources : DEFAULT_TREND_RADAR_SOURCES,
    firecrawlSources: firecrawlSources.length ? firecrawlSources : DEFAULT_FIRECRAWL_SOURCES,
  };
}
