import type { FirecrawlSource } from "@/lib/trendradar-settings";
import type { ExtractionStatus } from "@/lib/trendradar";

const FIRECRAWL_API = "https://api.firecrawl.dev/v2/scrape";
const LISTING_TIMEOUT_MS = 90000;
const PDF_TIMEOUT_MS = 120000;
const MAX_PDFS_PER_ITEM = 3;
export const MAX_LISTING_ITEMS_PER_SOURCE = 8;
const MAX_EXTRACTED_TEXT_CHARS = 4000;
const LOW_QUALITY_TEXT_CHARS = 180;

export type FirecrawlListingItem = {
  title: string;
  publishedAt: string | null;
  url: string | null;
  referenceNumber: string | null;
  publicationType: string | null;
  attachmentUrls: string[];
};

export type FirecrawlDocumentIdentity = {
  documentType: string | null;
  subject: string | null;
  referenceNumber: string | null;
  effectiveDate: string | null;
  responseDeadline: string | null;
  topics: string[];
};

export type FirecrawlPdfResult = {
  url: string;
  markdown: string;
  identity: FirecrawlDocumentIdentity;
  extractionStatus: ExtractionStatus;
  warnings: string[];
};

export type FirecrawlPublication = FirecrawlListingItem & {
  detailMarkdown: string | null;
  pdfs: FirecrawlPdfResult[];
  pdfsFound: number;
  pdfsParsed: number;
  pdfsFailed: number;
  extractionStatus: ExtractionStatus;
  extractionWarnings: string[];
  identity: FirecrawlDocumentIdentity;
  extractedText: string | null;
};

type ScrapeResponse = {
  success?: boolean;
  error?: string;
  data?: {
    markdown?: string;
    links?: string[];
    json?: unknown;
    metadata?: Record<string, unknown>;
  };
};

const listingSchema = {
  type: "object",
  properties: {
    pageStatus: {
      type: "string",
      description: "ok if the page shows a real publication listing; otherwise maintenance, blocked, empty, or error",
    },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          publishedAt: { type: "string" },
          url: { type: "string" },
          referenceNumber: { type: "string" },
          publicationType: { type: "string" },
          attachmentUrls: { type: "array", items: { type: "string" } },
        },
        required: ["title"],
      },
    },
  },
  required: ["pageStatus", "items"],
};

const documentIdentitySchema = {
  type: "object",
  properties: {
    documentType: { type: "string", description: "circular, guideline, consultation, legislation, press release, or other" },
    subject: { type: "string", description: "1-2 sentence grounded summary of what the document is about" },
    referenceNumber: { type: "string" },
    effectiveDate: { type: "string", description: "Only when explicitly stated" },
    responseDeadline: { type: "string", description: "Only when explicitly stated" },
    topics: { type: "array", items: { type: "string" } },
  },
  required: ["documentType", "subject"],
};

export function getFirecrawlApiKey() {
  return process.env.FIRECRAWL_API_KEY?.trim() || "";
}

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return (result >>> 0).toString(16);
}

export function normalizeDocumentUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString();
  } catch {
    return value.trim() || null;
  }
}

export function isPdfUrl(value: string | null | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return /\.pdf($|\?)/i.test(url.pathname + url.search) || url.pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return /\.pdf($|\?)/i.test(value);
  }
}

function looksLikeFailurePage(markdown: string | null | undefined, pageStatus: string | null | undefined) {
  const status = (pageStatus ?? "").toLowerCase();
  if (["maintenance", "blocked", "empty", "error", "denied"].some((token) => status.includes(token))) return true;
  const text = (markdown ?? "").toLowerCase();
  if (!text.trim()) return true;
  return [
    "under maintenance",
    "temporarily unavailable",
    "unsupported browser",
    "access denied",
    "403 forbidden",
    "please enable javascript",
    "captcha",
  ].some((token) => text.includes(token));
}

function asString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === "string") return asString(item);
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      return asString(record.url) || asString(record.href);
    }
    return null;
  }).filter((item): item is string => Boolean(item));
}

function jsonFormat(schema: Record<string, unknown>, prompt: string) {
  return { type: "json" as const, schema, prompt };
}

function truncateText(value: string | null | undefined, max = MAX_EXTRACTED_TEXT_CHARS) {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function firecrawlScrape(body: Record<string, unknown>, timeoutMs: number): Promise<ScrapeResponse> {
  const apiKey = getFirecrawlApiKey();
  if (!apiKey) throw new Error("FIRECRAWL_API_KEY is not configured");
  const response = await fetch(FIRECRAWL_API, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({ maxAge: 0, ...body }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({})) as ScrapeResponse & { message?: string };
  if (!response.ok) {
    throw new Error(payload.error || payload.message || `Firecrawl HTTP ${response.status}`);
  }
  if (payload.success === false) throw new Error(payload.error || "Firecrawl scrape failed");
  return payload;
}

function parseListingJson(json: unknown): { pageStatus: string; items: FirecrawlListingItem[] } {
  const root = json && typeof json === "object" ? json as Record<string, unknown> : {};
  const pageStatus = asString(root.pageStatus) || "ok";
  const rawItems = Array.isArray(root.items) ? root.items : [];
  const items = rawItems.map((entry) => {
    const item = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    return {
      title: asString(item.title) || "Untitled publication",
      publishedAt: asString(item.publishedAt),
      url: normalizeDocumentUrl(asString(item.url)),
      referenceNumber: asString(item.referenceNumber),
      publicationType: asString(item.publicationType),
      attachmentUrls: asStringArray(item.attachmentUrls).map((url) => normalizeDocumentUrl(url)).filter((url): url is string => Boolean(url)),
    };
  }).filter((item) => item.title);
  return { pageStatus, items };
}

function parseIdentity(json: unknown): FirecrawlDocumentIdentity {
  const root = json && typeof json === "object" ? json as Record<string, unknown> : {};
  return {
    documentType: asString(root.documentType),
    subject: asString(root.subject),
    referenceNumber: asString(root.referenceNumber),
    effectiveDate: asString(root.effectiveDate),
    responseDeadline: asString(root.responseDeadline),
    topics: asStringArray(root.topics),
  };
}

function collectPdfUrls(...groups: Array<string[] | null | undefined>) {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const group of groups) {
    for (const value of group ?? []) {
      const normalized = normalizeDocumentUrl(value);
      if (!normalized || !isPdfUrl(normalized) || seen.has(normalized)) continue;
      seen.add(normalized);
      urls.push(normalized);
    }
  }
  return urls;
}

function pdfLinksFromMarkdown(markdown: string | null | undefined, baseUrl: string | null) {
  if (!markdown) return [];
  const matches = markdown.matchAll(/\((https?:[^)\s]+\.pdf[^)\s]*)\)|href=["'](https?:[^"']+\.pdf[^"']*)["']|(https?:\/\/[^\s"'<>]+\.pdf[^\s"'<>]*)/gi);
  const urls: string[] = [];
  for (const match of matches) {
    const raw = match[1] || match[2] || match[3];
    if (!raw) continue;
    try {
      urls.push(new URL(raw, baseUrl ?? undefined).toString());
    } catch {
      urls.push(raw);
    }
  }
  return urls;
}

export async function scrapeListingSource(source: FirecrawlSource) {
  const payload = await firecrawlScrape({
    url: source.url,
    formats: [
      "markdown",
      "links",
      jsonFormat(listingSchema, source.extractPrompt || "Extract publication listing items with titles, dates, detail URLs, and PDF attachment URLs."),
    ],
    waitFor: source.waitFor || undefined,
    timeout: LISTING_TIMEOUT_MS,
    parsers: [],
    onlyMainContent: false,
  }, LISTING_TIMEOUT_MS);

  const markdown = payload.data?.markdown ?? "";
  const links = asStringArray(payload.data?.links);
  const parsed = parseListingJson(payload.data?.json);

  if (looksLikeFailurePage(markdown, parsed.pageStatus)) {
    throw new Error(parsed.pageStatus && parsed.pageStatus !== "ok" ? parsed.pageStatus : "listing page unavailable or blocked");
  }
  if (!parsed.items.length) throw new Error("empty listing");

  const items = parsed.items.map((item) => ({
    ...item,
    attachmentUrls: collectPdfUrls(item.attachmentUrls, links.filter(isPdfUrl), pdfLinksFromMarkdown(markdown, item.url || source.url)),
  })).slice(0, MAX_LISTING_ITEMS_PER_SOURCE);

  return { items, markdown, links };
}

async function scrapeDetailPage(url: string) {
  const payload = await firecrawlScrape({
    url,
    formats: ["markdown", "links"],
    maxAge: 0,
    timeout: LISTING_TIMEOUT_MS,
  }, LISTING_TIMEOUT_MS);
  return {
    markdown: payload.data?.markdown ?? null,
    links: asStringArray(payload.data?.links),
  };
}

export async function scrapeAndIdentifyPdf(url: string): Promise<FirecrawlPdfResult> {
  const warnings: string[] = [];
  try {
    const payload = await firecrawlScrape({
      url,
      formats: [
        "markdown",
        jsonFormat(documentIdentitySchema, "Identify this regulatory or official document. Use only facts present in the extracted text. Do not invent effective dates or deadlines."),
      ],
      maxAge: 0,
      timeout: PDF_TIMEOUT_MS,
      onlyMainContent: false,
    }, PDF_TIMEOUT_MS);

    const markdown = truncateText(payload.data?.markdown, MAX_EXTRACTED_TEXT_CHARS * 2) || "";
    const identity = parseIdentity(payload.data?.json);
    if (!markdown || markdown.length < LOW_QUALITY_TEXT_CHARS) {
      warnings.push("Extracted PDF text is thin; the file may be scanned or incomplete.");
      return { url, markdown, identity, extractionStatus: "low_quality", warnings };
    }
    return { url, markdown, identity, extractionStatus: "ok", warnings };
  } catch (error) {
    return {
      url,
      markdown: "",
      identity: { documentType: null, subject: null, referenceNumber: null, effectiveDate: null, responseDeadline: null, topics: [] },
      extractionStatus: "failed",
      warnings: [error instanceof Error ? error.message : "PDF extract failed"],
    };
  }
}

function mergeIdentity(base: FirecrawlDocumentIdentity, next: FirecrawlDocumentIdentity): FirecrawlDocumentIdentity {
  return {
    documentType: next.documentType || base.documentType,
    subject: next.subject || base.subject,
    referenceNumber: next.referenceNumber || base.referenceNumber,
    effectiveDate: next.effectiveDate || base.effectiveDate,
    responseDeadline: next.responseDeadline || base.responseDeadline,
    topics: Array.from(new Set([...base.topics, ...next.topics])).slice(0, 8),
  };
}

export async function enrichListingItem(item: FirecrawlListingItem, source: FirecrawlSource): Promise<FirecrawlPublication> {
  const warnings: string[] = [];
  let detailMarkdown: string | null = null;
  let detailLinks: string[] = [];

  const detailUrl = item.url && !isPdfUrl(item.url) ? item.url : null;
  if (detailUrl) {
    try {
      const detail = await scrapeDetailPage(detailUrl);
      detailMarkdown = detail.markdown;
      detailLinks = detail.links;
    } catch (error) {
      warnings.push(`Detail page: ${error instanceof Error ? error.message : "unavailable"}`);
    }
  }

  const discoveredPdfs = collectPdfUrls(
    item.attachmentUrls,
    isPdfUrl(item.url) ? [item.url!] : [],
    detailLinks.filter(isPdfUrl),
    pdfLinksFromMarkdown(detailMarkdown, detailUrl || source.url),
  );

  const toParse = discoveredPdfs.slice(0, MAX_PDFS_PER_ITEM);
  const skipped = discoveredPdfs.slice(MAX_PDFS_PER_ITEM);
  if (skipped.length) warnings.push(`${skipped.length} additional PDF(s) skipped to cap cost.`);

  const pdfs: FirecrawlPdfResult[] = [];
  for (const pdfUrl of toParse) {
    pdfs.push(await scrapeAndIdentifyPdf(pdfUrl));
  }

  let identity: FirecrawlDocumentIdentity = {
    documentType: item.publicationType || source.publicationType || null,
    subject: null,
    referenceNumber: item.referenceNumber,
    effectiveDate: null,
    responseDeadline: null,
    topics: [],
  };

  for (const pdf of pdfs) identity = mergeIdentity(identity, pdf.identity);

  if (!identity.subject && detailMarkdown) {
    try {
      const payload = await firecrawlScrape({
        url: detailUrl || source.url,
        formats: [
          jsonFormat(documentIdentitySchema, `Identify this publication titled "${item.title}". Use only facts on the page.`),
        ],
        maxAge: 0,
        timeout: LISTING_TIMEOUT_MS,
        onlyMainContent: false,
      }, LISTING_TIMEOUT_MS);
      identity = mergeIdentity(identity, parseIdentity(payload.data?.json));
    } catch {
      // Listing title remains usable without HTML identity.
    }
  }

  const bestPdf = pdfs.find((pdf) => pdf.extractionStatus === "ok") || pdfs.find((pdf) => pdf.extractionStatus === "low_quality");
  const extractedText = truncateText(bestPdf?.markdown || detailMarkdown);
  const pdfWarnings = pdfs.flatMap((pdf) => pdf.warnings.map((warning) => `${pdf.url}: ${warning}`));
  const extractionWarnings = [...warnings, ...pdfWarnings];
  const pdfsParsed = pdfs.filter((pdf) => pdf.extractionStatus === "ok" || pdf.extractionStatus === "low_quality").length;
  const pdfsFailed = pdfs.filter((pdf) => pdf.extractionStatus === "failed").length;

  let extractionStatus: ExtractionStatus = "none";
  if (bestPdf?.extractionStatus === "ok") extractionStatus = "ok";
  else if (bestPdf?.extractionStatus === "low_quality" || (extractedText && extractedText.length < LOW_QUALITY_TEXT_CHARS)) extractionStatus = "low_quality";
  else if (pdfsFailed && !extractedText) extractionStatus = "failed";
  else if (skipped.length && !pdfs.length) extractionStatus = "skipped";
  else if (extractedText) extractionStatus = "ok";

  return {
    ...item,
    attachmentUrls: discoveredPdfs,
    detailMarkdown,
    pdfs,
    pdfsFound: discoveredPdfs.length,
    pdfsParsed,
    pdfsFailed,
    extractionStatus,
    extractionWarnings,
    identity,
    extractedText,
  };
}

export function publicationStableId(sourceId: string, publication: FirecrawlPublication) {
  // Never key only on a short shared label like "CIR" — many HKMA/SFC items share it.
  const reference = (publication.referenceNumber || "").trim();
  const uniqueReference = reference.length >= 6 ? reference : "";
  const key = [
    publication.url || "",
    publication.attachmentUrls[0] || "",
    uniqueReference,
    publication.title || "",
  ].filter(Boolean).join("|") || publication.title || "publication";
  return `firecrawl-${sourceId}-${hash(key.toLowerCase())}`;
}
