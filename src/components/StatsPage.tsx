import { ArrowLeft, BarChart3, ChevronDown, Music, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { browseUrl, PILLAR_MAX, type SceneStats, type StatsResponse } from "../../shared/stats";
import type { SubmitDanceInput } from "../../shared/types";
import { api } from "../lib/api";
import { BrandLogo } from "./BrandLogo";
import { SubmitDanceModal } from "./SubmitDanceModal";
import { useToast } from "./Toasts";

type Tab = "metros" | "states";
type MetroSort = "overall" | "live" | "nights" | "small";

const METRO_SORTS: { key: MetroSort; label: string }[] = [
  { key: "overall", label: "Overall Score" },
  { key: "live", label: "Best Live Music" },
  { key: "nights", label: "Most Nights/Mo" },
  { key: "small", label: "Small-Scene Standouts (3–8)" },
];

const PILLARS: { key: keyof typeof PILLAR_MAX; label: string; detail: (s: SceneStats) => string }[] = [
  { key: "rhythm", label: "Weekly Rhythm & Volume", detail: (s) => "~" + s.monthlyNights + " dance nights/mo" },
  {
    key: "liveMusic",
    label: "Live Music & Bands",
    detail: (s) => Math.round(s.liveShare * 100) + "% live-music share · " + s.bandCount + " bands",
  },
  { key: "days", label: "Days-of-Week Coverage", detail: (s) => s.daysCovered + " of 7 nights" },
  { key: "styles", label: "Style Diversity", detail: (s) => s.coreStyles.length + " of 6 core styles" },
  { key: "scale", label: "Scale & Venue Footprint", detail: (s) => s.venueCount + " venues · size weight " + s.weightedVenues },
  { key: "beginner", label: "Beginner-Friendliness", detail: (s) => Math.round(s.beginnerShare * 100) + "% offer a beginner lesson" },
];

function pct(n: number): string {
  return Math.round(n * 100) + "%";
}

function sceneSubLabel(s: SceneStats): string {
  return s.kind === "metro" ? s.stateLabel : s.stateLabel;
}

function CoverageBadge({ coverage }: { coverage?: SceneStats["coverage"] }) {
  if (!coverage) return null;
  return coverage === "statewide" ? (
    <span className="rounded-full bg-sage-soft px-1.5 py-0.5 text-[10px] font-semibold text-sage" data-testid="coverage-statewide">
      Statewide
    </span>
  ) : (
    <span className="rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-semibold text-ink-3" data-testid="coverage-major">
      Major Metro Only
    </span>
  );
}

function BarList({ items, testId }: { items: { label: string; value: number; highlight?: boolean }[]; testId: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-1.5" data-testid={testId}>
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-2 text-xs">
          <span className={"truncate " + (i.highlight ? "font-semibold text-ember" : "text-ink-2")}>{i.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-paper-2">
            <span
              className={"block h-full rounded-full " + (i.highlight ? "bg-ember" : "bg-ink/60")}
              style={{ width: (i.value / max) * 100 + "%" }}
            />
          </span>
          <span className="text-right tabular-nums text-ink-2">{i.value}</span>
        </li>
      ))}
    </ul>
  );
}

function PillarBreakdown({ scene }: { scene: SceneStats }) {
  return (
    <div className="space-y-2" data-testid="pillar-breakdown">
      {PILLARS.map((p) => {
        const value = scene.pillars[p.key];
        const max = PILLAR_MAX[p.key];
        return (
          <div key={p.key} data-testid={"pillar-" + p.key}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-ink">{p.label}</span>
              <span className="shrink-0 tabular-nums text-ink-2">
                <span className="font-semibold text-ink">{value.toFixed(1)}</span> / {max}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper-2">
              <div className="h-full rounded-full bg-ember" style={{ width: Math.min(100, (value / max) * 100) + "%" }} />
            </div>
            <p className="mt-0.5 text-[11px] text-ink-3">{p.detail(scene)}</p>
          </div>
        );
      })}
    </div>
  );
}

function LeaderboardRow({
  scene,
  rank,
  displayScore,
  scoreLabel,
  expanded,
  onToggle,
}: {
  scene: SceneStats;
  rank: number;
  displayScore: number;
  scoreLabel: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const panelId = "scene-panel-" + scene.kind + "-" + scene.key.replace(/\W+/g, "-");
  return (
    <li className="border-b border-line last:border-b-0" data-testid="scene-row">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-paper-2/60 sm:gap-3 sm:px-4"
      >
        <span
          className={
            "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums " +
            (rank <= 3 ? "bg-ember text-white" : "bg-paper-2 text-ink-2")
          }
        >
          {rank}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="truncate font-display text-[15px] font-semibold text-ink sm:text-base">{scene.name}</span>
            {scene.kind === "metro" && <span className="text-xs text-ink-3">{sceneSubLabel(scene)}</span>}
            {scene.kind === "state" && <CoverageBadge coverage={scene.coverage} />}
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-ink-3 sm:text-xs">
            <span>{scene.venueCount} venues</span>
            <span>{scene.bandCount} bands</span>
            <span>{scene.monthlyNights} nights/mo</span>
            <span>{pct(scene.liveShare)} live</span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="inline-flex items-baseline gap-0.5 rounded-full bg-ember-soft px-2 py-0.5 text-sm font-bold tabular-nums text-ember-dark">
            {displayScore.toFixed(1)}
            <span className="text-[10px] font-medium opacity-70">/100</span>
          </span>
          <span className="mt-0.5 block text-[10px] text-ink-3">{scoreLabel}</span>
        </span>
        <ChevronDown className={"size-4 shrink-0 text-ink-3 transition " + (expanded ? "rotate-180" : "")} />
      </button>
      {expanded && (
        <div id={panelId} className="border-t border-line/70 bg-paper/60 px-3 pb-3 pt-3 sm:px-4">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Vitality Score breakdown</h3>
            <span className="text-xs tabular-nums text-ink-2">
              <span className="font-semibold text-ink">{scene.score.toFixed(1)}</span> / 100
            </span>
          </div>
          <PillarBreakdown scene={scene} />
          {scene.venueCount >= 3 && scene.venueCount <= 8 && scene.kind === "metro" && (
            <p className="mt-2 text-[11px] text-ink-3">
              Small-scene quality: <span className="font-semibold text-ink-2">{scene.smallSceneScore.toFixed(1)}</span> / 100
            </p>
          )}
          <a
            href={browseUrl(scene)}
            data-testid="browse-scene"
            className="mt-3 inline-flex h-9 items-center rounded-full bg-ink px-4 text-sm font-semibold text-white transition hover:bg-ink-2"
          >
            Browse {scene.venueCount} {scene.kind === "metro" ? scene.name : scene.name} venues →
          </a>
        </div>
      )}
    </li>
  );
}

export function StatsPage() {
  const toast = useToast();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("metros");
  const [sort, setSort] = useState<MetroSort>("overall");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);

  useEffect(() => {
    document.title = "US Swing Scene Rankings · SwingDanceSpot";
    let cancelled = false;
    fetch("/api/stats")
      .then((r) => {
        if (!r.ok) throw new Error("Stats unavailable");
        return r.json() as Promise<StatsResponse>;
      })
      .then((s) => !cancelled && setStats(s))
      .catch(() => !cancelled && setError("Couldn't load the rankings right now. Please try again."));
    if (window.location.hash === "#methodology") {
      setTimeout(() => document.getElementById("methodology")?.scrollIntoView(), 400);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = useMemo(() => {
    if (!stats) return [];
    if (tab === "states") return stats.states.map((s) => ({ scene: s, score: s.score, label: "Vitality" }));
    let list = stats.metros;
    if (sort === "small") list = list.filter((m) => m.venueCount >= 3 && m.venueCount <= 8);
    const sorted = [...list];
    if (sort === "live") sorted.sort((a, b) => b.pillars.liveMusic - a.pillars.liveMusic || b.score - a.score);
    else if (sort === "nights") sorted.sort((a, b) => b.monthlyNights - a.monthlyNights || b.score - a.score);
    else if (sort === "small") sorted.sort((a, b) => b.smallSceneScore - a.smallSceneScore || b.score - a.score);
    else sorted.sort((a, b) => a.rank - b.rank);
    return sorted.map((s) => ({
      scene: s,
      score: sort === "small" ? s.smallSceneScore : sort === "live" ? s.pillars.liveMusic * 5 : s.score,
      label: sort === "small" ? "Quality" : sort === "live" ? "Live music" : "Vitality",
    }));
  }, [stats, tab, sort]);

  const submitDance = async (input: SubmitDanceInput) => {
    const res = await api.submit(input);
    toast.show("Submitted for review! Once approved, it will appear on SwingDanceSpot.");
    return res.venue;
  };

  const summary = stats?.summary;
  const stateCountLabel = summary ? summary.states - (stats!.states.some((s) => s.key === "DC") ? 1 : 0) : 0;

  return (
    <div className="min-h-dvh overflow-x-hidden bg-paper text-ink" data-testid="stats-page">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2 sm:px-6">
          <a
            href="/"
            data-testid="back-to-map"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-line-2 bg-card px-2.5 text-sm font-semibold text-ink-2 transition hover:border-ink hover:text-ink"
          >
            <ArrowLeft className="size-4" />
            <span className="hidden min-[360px]:inline">Back to Map</span>
          </a>
          <a href="/" className="flex min-w-0 items-center gap-1.5" aria-label="SwingDanceSpot home">
            <BrandLogo className="h-7 w-auto" />
            <span className="hidden truncate font-display text-[19px] font-semibold italic tracking-tight min-[420px]:inline">
              SwingDance<span className="not-italic text-ember">Spot</span>
            </span>
          </a>
          <button
            type="button"
            onClick={() => setSubmitOpen(true)}
            data-testid="stats-submit"
            className="ml-auto inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-ember px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-ember-dark"
          >
            <Plus className="size-4" strokeWidth={2.5} />
            <span className="hidden min-[360px]:inline">Submit a Dance</span>
            <span className="min-[360px]:hidden">Add</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3 pb-10 pt-5 sm:px-6 sm:pt-8">
        <div className="flex items-start gap-3">
          <span className="mt-1 hidden size-10 place-items-center rounded-xl bg-ember-soft text-ember sm:grid">
            <BarChart3 className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight sm:text-4xl">US Swing Scene Rankings</h1>
            <p className="mt-1 text-sm text-ink-2" data-testid="stats-subtitle">
              Listed scenes on SwingDanceSpot
              {summary && (
                <>
                  {" · "}
                  {summary.venues} venues · {summary.bands} bands · {stateCountLabel} states & DC
                </>
              )}
            </p>
            <a href="#methodology" className="mt-1 inline-block text-xs font-semibold text-ember underline-offset-2 hover:underline">
              How we rank ↓
            </a>
          </div>
        </div>

        {error && <p className="mt-6 rounded-xl border border-line bg-card p-4 text-sm text-alert">{error}</p>}
        {!stats && !error && <p className="mt-6 text-sm text-ink-3">Loading rankings…</p>}

        {stats && summary && (
          <>
            <section className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" data-testid="summary-tiles">
              {[
                ["Venues", String(summary.venues)],
                ["Bands", String(summary.bands)],
                ["Est. Nights/Month", String(summary.monthlyNights)],
                ["Busiest Night", summary.busiestNight?.label ?? "—"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line bg-card px-3 py-2.5 shadow-card">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-ink-3">{label}</p>
                  <p className="mt-0.5 font-display text-xl font-semibold tabular-nums sm:text-2xl">{value}</p>
                </div>
              ))}
            </section>

            <section className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-card p-3 shadow-card sm:p-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-3">Busiest Nights of the Week</h2>
                <BarList
                  testId="nights-bars"
                  items={summary.nightsOfWeek.map((n) => ({
                    label: n.label.slice(0, 3),
                    value: n.venues,
                    highlight: n.day === summary.busiestNight?.day,
                  }))}
                />
              </div>
              <div className="rounded-xl border border-line bg-card p-3 shadow-card sm:p-4">
                <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-3">
                  <Music className="size-3.5" /> Music Split
                </h2>
                <BarList
                  testId="music-bars"
                  items={[
                    { label: "Live band", value: summary.musicSplit.live_band },
                    { label: "Both", value: summary.musicSplit.both },
                    { label: "DJ", value: summary.musicSplit.dj },
                  ]}
                />
                <h2 className="mb-1.5 mt-3 text-xs font-semibold uppercase tracking-wide text-ink-3">Top Dance Styles</h2>
                <div className="flex flex-wrap gap-1.5">
                  {summary.styles.slice(0, 6).map((s) => (
                    <span key={s.style} className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] text-ink-2">
                      {s.style} <span className="font-semibold text-ink">{s.venues}</span>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            <section className="mt-6">
              <div className="flex items-center gap-1 rounded-full border border-line bg-paper-2 p-1 sm:inline-flex" role="tablist" aria-label="Ranking type">
                {(["metros", "states"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    data-testid={"stats-tab-" + t}
                    onClick={() => {
                      setTab(t);
                      setExpanded(null);
                    }}
                    className={
                      "flex-1 rounded-full px-5 py-1.5 text-sm font-semibold capitalize transition sm:flex-none " +
                      (tab === t ? "bg-ink text-white shadow-sm" : "text-ink-2 hover:text-ink")
                    }
                  >
                    {t}
                  </button>
                ))}
              </div>

              {tab === "metros" && (
                <div className="scrollbar-none -mx-3 mt-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Sort metros">
                  {METRO_SORTS.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      aria-pressed={sort === s.key}
                      data-testid={"sort-" + s.key}
                      onClick={() => {
                        setSort(s.key);
                        setExpanded(null);
                      }}
                      className={
                        "h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition " +
                        (sort === s.key ? "border-ember bg-ember-soft text-ember-dark" : "border-line-2 bg-card text-ink-2 hover:border-ink")
                      }
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}

              <p className="mt-3 text-xs text-ink-3">
                {tab === "metros"
                  ? sort === "small"
                    ? "Metros with 3–8 listed venues, ranked by average quality (weekly share, live music, style breadth, beginner lessons)."
                    : "Metros with 3+ listed venues. Tap a row for the 6-pillar breakdown."
                  : "States ranked by Vitality Score. “Major Metro Only” states don't yet include smaller cities."}
              </p>

              <ol className="mt-2 overflow-hidden rounded-xl border border-line bg-card shadow-card" data-testid="leaderboard">
                {rows.map((r, i) => {
                  const id = r.scene.kind + ":" + r.scene.key;
                  return (
                    <LeaderboardRow
                      key={id}
                      scene={r.scene}
                      rank={tab === "states" ? r.scene.rank : i + 1}
                      displayScore={r.score}
                      scoreLabel={r.label}
                      expanded={expanded === id}
                      onToggle={() => setExpanded(expanded === id ? null : id)}
                    />
                  );
                })}
              </ol>
            </section>

            {tab === "metros" && stats.emergingMetros.length > 0 && (
              <section className="mt-6" data-testid="emerging">
                <h2 className="font-display text-lg font-semibold">Listed / Emerging Scenes</h2>
                <p className="text-xs text-ink-3">Scenes with only 1–2 listed venues — not yet ranked on the main leaderboard.</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {stats.emergingMetros.map((m) => (
                    <li key={m.key}>
                      <a
                        href={browseUrl(m)}
                        className="inline-flex items-center gap-1 rounded-full border border-line-2 bg-card px-2.5 py-1 text-xs text-ink-2 transition hover:border-ink hover:text-ink"
                      >
                        <span className="font-semibold text-ink">{m.name}</span>
                        <span className="text-ink-3">
                          {m.stateLabel} · {m.venueCount}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="mt-6 flex flex-col gap-3 rounded-xl border border-ember/30 bg-ember-soft/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold">Missing a dance in your city?</h2>
                <p className="text-sm text-ink-2">Submit it and help your scene climb the rankings.</p>
              </div>
              <button
                type="button"
                onClick={() => setSubmitOpen(true)}
                data-testid="stats-cta-submit"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-ember px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-ember-dark"
              >
                <Plus className="size-4" strokeWidth={2.5} /> Submit a Dance
              </button>
            </section>
          </>
        )}

        <footer id="methodology" className="mt-8 scroll-mt-16 rounded-xl border border-line bg-card/70 p-4" data-testid="methodology">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Methodology &amp; Ranking Criteria</h2>
          <div className="mt-2 space-y-2 text-xs leading-relaxed text-ink-3">
            <p>
              Each scene (metro or state) earns a <strong className="font-semibold text-ink-2">Scene Vitality Score out of 100</strong>{" "}
              across six pillars:
            </p>
            <ol className="list-decimal space-y-1 pl-4">
              <li>
                <strong className="font-semibold text-ink-2">Weekly Rhythm &amp; Volume (25 pts):</strong> estimated dance nights per
                month (weekly = 4.33 × nights per week; monthly = number of monthly occurrences; select dates = 0.5), log-scaled so it
                tops out around 60 nights/month for metros and 160 for states.
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Live Music &amp; Bands (20 pts):</strong> 10 pts for the share of venues
                with live music (live band = 1.0, both = 0.6, DJ = 0) plus 10 pts for active verified bands, log-scaled (cap 10 bands
                for metros, 25 for states).
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Days-of-Week Coverage (15 pts):</strong> each night of the week scores 1.0
                with a weekly dance, 0.5 with only a monthly dance; summed over 7 nights.
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Style Diversity (15 pts):</strong> how many of the 6 core styles (Lindy Hop,
                East Coast Swing, West Coast Swing, Balboa, Blues, Country Swing) are offered.
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Scale &amp; Venue Footprint (15 pts):</strong> venue sizes weighted large =
                3, medium = 2, small = 1, log-scaled (cap 35 for metros, 90 for states).
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Beginner-Friendliness (10 pts):</strong> share of venues offering a
                beginner lesson.
              </li>
            </ol>
            <p>
              Volume-based pillars use logarithmic scaling (diminishing returns), so huge metros don't win on raw count alone and each
              additional dance night matters most for smaller scenes.
            </p>
            <p>
              <strong className="font-semibold text-ink-2">Minimum threshold:</strong> only metros with at least 3 verified venues are
              ranked on the main leaderboard. Towns with 1–2 listed venues appear under “Listed / Emerging Scenes.” Small-Scene
              Standouts ranks metros with 3–8 venues on average quality (weekly share, live-music share, style breadth, beginner
              lessons) instead of volume.
            </p>
            <p>
              Metros group neighbouring cities into one scene (e.g. Washington, DC spans DC, MD and VA; Dallas–Fort Worth bands listed
              as “DFW” count toward Dallas-Fort Worth).
            </p>
            <p>
              Rankings reflect verified recurring socials and active bands currently listed in SwingDanceSpot (not unverified pop-ups
              or closed nights). States marked 'Major Metro Only' do not yet include smaller cities outside their primary metro.
            </p>
          </div>
        </footer>
      </main>

      <SubmitDanceModal open={submitOpen} onClose={() => setSubmitOpen(false)} onSubmit={submitDance} />
    </div>
  );
}
