"use client";

import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/app-shell/AppShell";
import { Icon } from "@/components/ui/Icon";
import { apiUrl } from "@/lib/base-path";
import type { WeeklyBriefResult, WeeklyStory } from "@/lib/weekly-intelligence";

const checks = [
  ["Checksum validation", "Story bundle and visual decision are linked"],
  ["Legal disclaimer", "Capco advisory disclaimer is present"],
  ["Recipient list", "Configured distribution channels verified"],
  ["Non-public data scan", "No restricted client data detected"],
] as const;
type Channel = "Mobile" | "Email" | "HTML / Web";
type Overlay = { id: string; label: string; value: string; x: number; y: number; width: number; kind: string };
type Stage01Source = { id: string; title?: string; source?: string; url?: string | null };
type DispatchHandoff = { version: number; savedAt: string; brief: WeeklyBriefResult | null; selectedStory: (WeeklyStory & { id: string }) | null; stories?: Array<WeeklyStory & { id: string }>; stage02?: { approvedStoryIds?: string[]; stories?: Array<WeeklyStory & { id: string }>; stage01?: { selectedStoryIds?: string[]; selectedStories?: Stage01Source[] } | null } | null; visualStyle: { id: string; name: string }; layout: { id: string; name: string }; infographic: WeeklyBriefResult["brief"]["infographic"] | null; metrics: string[]; overlays?: Overlay[]; artworkUrl: string | null; referenceImage?: string | null; watermark: boolean; legalScrim: boolean; status?: string };

function readLocalHandoff() { try { const raw = window.localStorage.getItem("capco-stage03-handoff"); return raw ? JSON.parse(raw) as DispatchHandoff : null; } catch { return null; } }

function chooseLatestHandoff(local: DispatchHandoff | null, remote: DispatchHandoff | null) {
  if (!local) return remote;
  if (!remote) return local;
  const localTime = Date.parse(local.savedAt ?? "") || 0;
  const remoteTime = Date.parse(remote.savedAt ?? "") || 0;
  return remoteTime >= localTime ? remote : local;
}

function lockedStoriesForDispatch(handoff: DispatchHandoff) {
  if (handoff.stories?.length) return handoff.stories;
  const approvedIds = new Set(handoff.stage02?.approvedStoryIds ?? []);
  const reviewStories = handoff.stage02?.stories ?? [];
  if (approvedIds.size) return reviewStories.filter((story) => approvedIds.has(story.id));
  return reviewStories;
}

function derivePerspectiveHeadline(perspective: string) {
  const normalized = perspective.replace(/\s+/g, " ").trim();
  const interpretation = normalized.match(/(?:advisory interpretation|capco (?:point of view|pov))\s*:\s*([^.!?]+)/i)?.[1]?.trim() ?? normalized.split(/[.!?]/)[0]?.trim() ?? "Capco perspective for this edition";
  if (/cost|econom/i.test(normalized) && /pilot|control|baseline|govern/i.test(normalized)) return "Falling AI costs widen the case for controlled pilots";
  if (/voice|spoken|speech/i.test(normalized) && /privacy|risk|workflow|human/i.test(normalized)) return "Voice-native AI needs workflow and risk controls before scale";
  if (/govern|oversight|control|risk/i.test(normalized)) return "AI value depends on governance as much as capability";
  const compact = interpretation.replace(/^(the|a|an)\s+/i, "");
  return `${compact.charAt(0).toUpperCase()}${compact.slice(1)}`.slice(0, 110).replace(/[,:;\s]+$/, "");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

export default function DispatchPage() {
  const [channel, setChannel] = useState<Channel>("Email");
  const [checked, setChecked] = useState<string[]>([]);
  const [scheduled, setScheduled] = useState(false);
  const [dispatched, setDispatched] = useState(false);
  const [handoff, setHandoff] = useState<DispatchHandoff | null>(null);
  const [artworkUrl, setArtworkUrl] = useState<string | null>(null);
  const [artworkState, setArtworkState] = useState<"loading" | "ready" | "missing">("loading");
  const [message, setMessage] = useState<string | null>(null);
  const allChecked = checked.length === checks.length;

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      let local = readLocalHandoff();
      try { const response = await fetch(apiUrl("/api/editorial-handoff?stage=stage03"), { cache: "no-store" }); if (response.ok) { const payload = await response.json() as { handoff?: DispatchHandoff | null }; if (payload.handoff && (payload.handoff.selectedStory?.title || payload.handoff.status === "confirmed-no-visual")) local = chooseLatestHandoff(local, payload.handoff); } } catch { /* local remains available */ }
      if (cancelled) return;
      if (local && (local.selectedStory?.title || local.status === "confirmed-no-visual")) { setHandoff(local); if (local.artworkUrl) { setArtworkUrl(local.artworkUrl); setArtworkState("ready"); } else setArtworkState("missing"); }
      else { setArtworkState("missing"); setMessage("Stage 03 has not confirmed a visual bundle yet. Return to Visual Curation to continue."); }
    }
    void restore();
    return () => { cancelled = true; };
  }, []);

  const selectedStory = handoff?.selectedStory;
  const dispatchStories = useMemo(() => handoff ? lockedStoriesForDispatch(handoff) : [], [handoff]);
  const noVisual = handoff?.status === "confirmed-no-visual" && !artworkUrl;
  const editionPerspective = selectedStory?.capcoImplication ?? handoff?.brief?.brief.capcoPerspective ?? "The approved Capco PoV will appear here.";
  const editionTitle = selectedStory?.title ?? (noVisual ? derivePerspectiveHeadline(editionPerspective) : handoff?.infographic?.title ?? "Awaiting approved edition");
  const editionSummary = selectedStory?.fact ?? (noVisual ? `${dispatchStories.length} Gate 1 approved stories remain locked for dispatch without a visual asset.` : handoff?.infographic?.subtitle ?? "The approved Stage 02 summary will appear here.");
  const contextBlocks = useMemo(() => handoff ? dispatchStories.map((story, index) => ({ label: `S${String(index + 1).padStart(2, "0")}`, title: story.title, body: <><span>Source: {story.source}</span><span>Reported fact: {story.fact}</span><span>Capco PoV: {story.capcoImplication}</span>{story.url && <a href={story.url} target="_blank" rel="noreferrer">Open article ↗</a>}</> })) : [], [dispatchStories, handoff]);

  function toggle(label: string) { setChecked((current) => current.includes(label) ? current.filter((item) => item !== label) : [...current, label]); }
  function downloadBundle(kind: "html" | "json" | "image") {
    if (!handoff) return;
    if (kind === "image" && artworkUrl) { const link = document.createElement("a"); link.href = artworkUrl; link.target = "_blank"; link.rel = "noreferrer"; link.click(); setMessage("High-resolution infographic opened for download."); return; }
    const lockedStoryMarkup = dispatchStories.map((story, index) => `<article class="story"><div class="story-index">S${String(index + 1).padStart(2, "0")}</div><h3>${escapeHtml(story.title)}</h3><p class="source">${escapeHtml(story.source)}${story.url ? ` · <a href="${escapeHtml(story.url)}" target="_blank" rel="noreferrer">Open article ↗</a>` : ""}</p><p><strong>Reported fact:</strong> ${escapeHtml(story.fact)}</p><p><strong>Capco PoV:</strong> ${escapeHtml(story.capcoImplication)}</p></article>`).join("");
    const artworkMarkup = artworkUrl ? `<img class="hero-art" src="${escapeHtml(artworkUrl)}" alt="Confirmed infographic for the selected story">` : `<div class="no-art">No infographic requested for this edition.</div>`;
    const body = kind === "json" ? JSON.stringify(handoff, null, 2) : `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(editionTitle)}</title><style>body{margin:0;padding:40px;background:#f4f7fb;color:#0b132b;font-family:Arial,sans-serif;line-height:1.55}.wrap{max-width:960px;margin:0 auto;background:#fff;padding:40px;border:1px solid #dce2ec}h1{font-size:42px;line-height:1.08;margin:8px 0 12px}h2{margin-top:32px;font-size:20px}.kicker,.story-index{color:#57678d;font:700 11px/1.3 monospace;letter-spacing:.12em;text-transform:uppercase}.summary{color:#57678d;font-size:16px}.hero-art{display:block;width:100%;max-height:520px;object-fit:cover;margin:24px 0}.no-art{padding:24px;background:#eef3ff;color:#57678d}.story{padding:20px 0;border-top:1px solid #dce2ec}.story h3{margin:5px 0;font-size:21px}.story p{margin:7px 0;color:#57678d}.story strong{color:#0b132b}.story a{color:#23678c}.footer{margin-top:32px;padding-top:16px;border-top:1px solid #dce2ec;color:#57678d;font:12px monospace}</style></head><body><main class="wrap"><div class="kicker">Weekly advisory signals</div><h1>${escapeHtml(editionTitle)}</h1><p class="summary">${escapeHtml(editionSummary)}</p>${artworkMarkup}<h2>Capco Point of View</h2><p>${escapeHtml(editionPerspective)}</p><h2>Gate 1 locked stories</h2>${lockedStoryMarkup || `<p>No source stories were locked for this edition.</p>`}<div class="footer">Source-grounded · legal review required</div></main></body></html>`;
    const blob = new Blob([body], { type: kind === "json" ? "application/json" : "text/html" });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = objectUrl; link.download = kind === "json" ? "capco-edition-bundle.json" : "capco-edition.html"; document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000); setMessage("Edition bundle downloaded.");
  }
  async function dispatchBundle() {
    if (!allChecked || !handoff) return;
    const stories = dispatchStories.map((story) => ({ id: story.id, title: story.title, source: story.source, url: story.url ?? null }));
    if (!stories.length && handoff.selectedStory) stories.push({ id: handoff.selectedStory.id, title: handoff.selectedStory.title, source: handoff.selectedStory.source, url: handoff.selectedStory.url ?? null });
    setDispatched(true);
    setMessage(`Dispatch authorized and queued for the configured channels. ${stories.length} Gate 1 locked stor${stories.length === 1 ? "y" : "ies"} flagged as dispatched.`);
    await fetch(apiUrl("/api/edition-status"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stories }) }).catch(() => undefined);
  }

  return <AppShell><div className="stage-page dispatch-stage">
    <div className="stage-strip"><span className="stage-label">Editorial pipeline</span><span>/</span><strong>Stage 04: Preview &amp; publishing</strong><span>/</span><span><i className="live-dot" /> HITL Gate 3</span><span className="stage-ref">{handoff ? "STAGE 03 BUNDLE LINKED" : "AWAITING STAGE 03"}</span></div>
    <section className="stage-heading"><div><span className="section-kicker">Multi-format preview &amp; publishing</span><h1>Prepare the client communication</h1><p>Review the locked Gate 1 story set, Capco PoV, citations, and Stage 03 visual decision across mobile, email, and web before downloading or dispatching.</p></div><div className="stage-heading-actions"><span className="status-chip"><span className={`status-dot ${dispatched ? "green" : handoff ? "orange" : "red"}`} />{dispatched ? "Dispatch queued" : handoff ? noVisual ? "Ready without visual" : "Ready for channel review" : "Awaiting visual bundle"}</span><button className="button dark" disabled={!allChecked || !handoff} onClick={() => void dispatchBundle()}><Icon name="mail" size={16} />{dispatched ? "Dispatch complete" : "Dispatch"}</button></div></section>
    <div className="dispatch-grid"><section className="dispatch-preview panel"><div className="panel-header"><div><span className="section-kicker">Live channel preview</span><h2>{editionTitle}</h2></div><span className="panel-index">{handoff ? "Stage 03 · Confirmed" : "Bundle pending"}</span></div><div className="preview-tabs">{(["Mobile", "Email", "HTML / Web"] as Channel[]).map((item) => <button key={item} className={channel === item ? "selected" : ""} onClick={() => setChannel(item)}>{item}</button>)}</div><div className={`publication-frame ${channel.toLowerCase().replaceAll(" ", "-").replace("/", "")}`}><div className="newsletter-top"><span>CAPCO INTELLIGENCE</span><span>{handoff ? "APPROVED EDITORIAL BUNDLE" : "HANDOFF PENDING"}</span></div><div className="publication-hero"><div><span className="newsletter-kicker">WEEKLY ADVISORY SIGNALS</span><h3>{editionTitle}</h3><p>{editionSummary}</p><div className="source-links">{selectedStory?.url && <a href={selectedStory.url} target="_blank" rel="noreferrer">Primary source ↗</a>}<span>{selectedStory?.source ?? (noVisual ? "No visual requested" : "Source links pending")}</span></div></div><div className="newsletter-art">{artworkUrl && <img className="newsletter-art-image" src={artworkUrl} alt="Confirmed infographic for the selected story" onError={() => { setArtworkUrl(null); setArtworkState("missing"); }} />}</div></div><div className="publication-pov"><span>CAPCO POINT OF VIEW</span><strong>{editionPerspective}</strong></div><div className="newsletter-context"><span>{selectedStory ? `Source: ${selectedStory.source}` : noVisual ? `${dispatchStories.length} locked stories` : "Source handoff pending"}</span><span>{handoff ? noVisual ? "No infographic requested" : `${handoff.visualStyle.name} · ${handoff.layout.name}` : "Visual specification pending"}</span></div><div className="newsletter-rule" /><div className="newsletter-columns">{contextBlocks.map((block) => <div key={block.label}><span className="newsletter-number">{block.label}</span><strong>{block.title}</strong><p>{block.body}</p></div>)}</div><div className="publication-references"><span>Gate 1 locked stories</span><p>{dispatchStories.length ? dispatchStories.map((story) => story.source).join(" · ") : selectedStory?.url ?? "Approved source citations will appear here."}</p></div><div className="newsletter-foot"><span>{handoff?.legalScrim === false ? "Draft visual · legal review required" : "Source-grounded · legal review required"}</span><span>{dispatchStories.length ? `${dispatchStories.length} sources retained` : selectedStory?.url ? "Source link retained" : "Capco AI Intelligence Workspace"}</span></div></div><div className="preview-status"><span><i className={`status-dot ${handoff ? "green" : "orange"}`} />{handoff ? noVisual ? "Locked stories linked · no visual requested" : "Story set, PoV, citations, and visual linked" : "Waiting for Stage 03 handoff"}</span><span>{channel} view · {artworkState === "ready" ? "Confirmed infographic embedded" : noVisual ? "No infographic requested" : "No confirmed infographic"}</span></div></section>
      <aside className="dispatch-side"><section className="export-panel panel"><div className="panel-header"><div><span className="section-kicker">Download</span><h2>Export the bundle</h2></div></div><button className="export-row" onClick={() => downloadBundle("html")} disabled={!handoff}><span className="export-icon"><Icon name="download" size={17} /></span><span><strong>HTML / email bundle</strong><small>Responsive template · citations retained</small></span><Icon name="arrow" size={15} /></button><button className="export-row" onClick={() => downloadBundle("image")} disabled={!artworkUrl}><span className="export-icon"><Icon name="download" size={17} /></span><span><strong>High-resolution image asset</strong><small>Generated artwork · editor overlays disabled</small></span><Icon name="arrow" size={15} /></button><button className="export-row" onClick={() => downloadBundle("json")} disabled={!handoff}><span className="export-icon"><Icon name="download" size={17} /></span><span><strong>Editorial bundle JSON</strong><small>Locked story set, PoV, sources, layout, and visual decision</small></span><Icon name="arrow" size={15} /></button>{message && <div className="export-toast"><Icon name="check" size={14} /> {message}</div>}</section><section className="compliance-panel panel"><div className="panel-header"><div><span className="section-kicker">HITL Gate 3</span><h2>Publishing clearance</h2></div><span className="panel-index">{checked.length}/4 passed</span></div>{checks.map(([label, detail]) => <button key={label} className={`check-row ${checked.includes(label) ? "checked" : ""}`} onClick={() => toggle(label)}><span className="check-box"><Icon name="check" size={13} /></span><span><strong>{label}</strong><small>{detail}</small></span><em>{checked.includes(label) ? "Pass" : "Review"}</em></button>)}</section><section className="source-lock-card dispatch-context"><span>Publishing context</span><strong>{selectedStory?.title ?? (noVisual ? "No infographic requested" : "Stage 03 not linked")}</strong><p>{handoff ? `${dispatchStories.length} Gate 1 locked stor${dispatchStories.length === 1 ? "y" : "ies"}${selectedStory ? ` · ${selectedStory.confidence ?? 0}% grounding` : ""}${noVisual ? " · no visual asset" : ` · ${handoff.visualStyle.name} · ${handoff.layout.name}`}` : "Confirm the visual decision in Stage 03 to unlock publishing."}</p></section></aside>
    </div>
    <div className="handoff-bar"><div><strong>{allChecked ? "4 of 4 publishing checks passed" : `${checked.length} of 4 publishing checks passed`}</strong><span>{selectedStory ? `Publishing · ${selectedStory.title}` : noVisual ? `Publishing · ${dispatchStories.length} locked stories · no visual` : "Stage 03 story handoff required"}</span><small>{dispatched ? `Dispatch authorized and queued · ${dispatchStories.length} locked stories flagged` : handoff ? noVisual ? "Gate 1 story set linked · no infographic will be published" : "Locked story set, summary, PoV, citations, layout, and artwork are linked" : "Complete Stage 03 visual confirmation before publishing"}</small></div><div><button className="button utility" onClick={() => setChecked(checks.map(([label]) => label))} disabled={!handoff}>Pass all checks</button><button className="button dark" disabled={!allChecked || !handoff} onClick={() => void dispatchBundle()}>{dispatched ? "View dispatch log" : "Dispatch edition"}<Icon name="arrow" size={16} /></button></div></div>
  </div></AppShell>;
}
