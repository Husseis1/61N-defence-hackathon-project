import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { api, type MissionBrief, type MissionContextSummary, type MissionPlan, type MissionPlanningStatus } from "../api";
import { REGION_PRESETS, useStore } from "../store";

type Message = { role: "assistant" | "user"; content: string };
type PlanVersion = { version: string; brief: MissionBrief; plan: MissionPlan };
const EXAMPLE_BRIEF = {
  objective: "Evacuate civilians from Saltvik to Turku",
  endState: "Save civilians",
  forces: "Ships and transportation aircrafts.",
  constraints: "Stormy weather",
  timeline: "2 hours",
};

export function MissionChat({ onClose }: { onClose: () => void }) {
  const region = useStore((s) => s.region);
  const activeBbox = useStore((s) => s.activeBbox);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);
  const mcoo = useStore((s) => s.mcoo);
  const chokepoints = useStore((s) => s.chokepoints);
  const digiroad = useStore((s) => s.digiroad);
  const weather = useStore((s) => s.weather);
  const light = useStore((s) => s.light);
  const [brief, setBrief] = useState<MissionBrief>({});
  const [starterBrief, setStarterBrief] = useState<Required<Pick<MissionBrief, "objective" | "endState" | "forces" | "constraints" | "timeline">>>({
    objective: "",
    endState: "",
    forces: "",
    constraints: "",
    timeline: "",
  });
  const [planVersions, setPlanVersions] = useState<PlanVersion[]>([]);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: "Fill in the starter brief below. I will ask follow-up questions where the plan is still thin.",
    },
  ]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [started, setStarted] = useState(false);
  const [planningStatus, setPlanningStatus] = useState<MissionPlanningStatus>();
  const [draftPlan, setDraftPlan] = useState("");
  const [playbackPending, setPlaybackPending] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const [selectedPlaybackVersion, setSelectedPlaybackVersion] = useState("");
  const [animatedPlaybackVersion, setAnimatedPlaybackVersion] = useState("");
  const [chatHistoryOpen, setChatHistoryOpen] = useState(true);
  const previousPlanCount = useRef(0);
  const scenarioPlayback = useStore((s) => s.scenarioPlayback);
  const setScenarioPlayback = useStore((s) => s.setScenarioPlayback);
  const latestPlan = planVersions[planVersions.length - 1];
  const selectedPlaybackPlan = planVersions.find((entry) => entry.version === selectedPlaybackVersion) ?? latestPlan;

  useEffect(() => {
    if (!latestPlan) return;
    if (planVersions.length > previousPlanCount.current) {
      setSelectedPlaybackVersion(latestPlan.version);
    }
    const selectedPlanStillExists = planVersions.some((entry) => entry.version === selectedPlaybackVersion);
    if (!selectedPlanStillExists) {
      setSelectedPlaybackVersion(latestPlan.version);
    }
    previousPlanCount.current = planVersions.length;
  }, [latestPlan, planVersions, selectedPlaybackVersion]);
  const context = useMemo<MissionContextSummary>(() => {
    const preset = REGION_PRESETS[region];
    return {
      regionName: preset.name,
      regionDescription: preset.description,
      bbox: activeBbox ?? preset.bbox,
      roadsLoaded: osm.roads?.meta.elementCount ?? 0,
      bridgesLoaded: osm.bridges?.meta.elementCount ?? 0,
      tunnelsLoaded: osm.tunnels?.meta.elementCount ?? 0,
      facilitiesLoaded: osm.infrastructure?.meta.elementCount ?? 0,
      vesselCount: vessels.length,
      satellitePasses: satellite?.passes.length ?? 0,
      populationEstimate: population?.totalPopulation,
      mcooCells: mcoo?.totalCells,
      chokepointCount: chokepoints?.nodes.length,
      currentWeather: weather?.forecast[0]
        ? {
            temperatureC: weather.forecast[0].temperatureC,
            windSpeedMs: weather.forecast[0].windSpeedMs,
            precipitationMm: weather.forecast[0].precipitationMm,
            visibilityKm: weather.forecast[0].visibilityKm,
            cloudCoverPct: weather.forecast[0].cloudCoverPct,
          }
        : undefined,
      weatherHighlights: weather?.impacts.slice(0, 4).map((impact) => impact.impact) ?? [],
      lightHighlights: light.slice(0, 2).map((entry) => `${entry.date}: sunrise ${entry.sunrise}, sunset ${entry.sunset}`),
      mobility: mcoo
        ? {
            goPercent: Math.round((mcoo.goCount / mcoo.totalCells) * 100),
            slowGoPercent: Math.round((mcoo.slowGoCount / mcoo.totalCells) * 100),
            noGoPercent: Math.round((mcoo.noGoCount / mcoo.totalCells) * 100),
            avgElevation: mcoo.avgElevation,
            maxSlope: mcoo.maxSlope,
          }
        : undefined,
      roadNetwork: digiroad
        ? {
            totalRoadKm: digiroad.totalRoadKm,
            segments: digiroad.segments.length,
            bridges: digiroad.bridges.length,
            restrictedBridges: digiroad.bridges.filter((bridge) => bridge.loadCapacity != null && bridge.loadCapacity < 60).length,
            mainClasses: Object.entries(digiroad.roadClassBreakdown)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 4)
              .map(([roadClass, count]) => `${roadClass}: ${count}`),
          }
        : undefined,
      topChokepoints: chokepoints?.nodes
        .slice()
        .sort((a, b) => b.normalizedScore - a.normalizedScore)
        .slice(0, 5)
        .map((node) => `${node.roadNames.join(" / ") || "Unnamed node"} (${Math.round(node.normalizedScore * 100)}%)`) ?? [],
      populationCenters: population?.places
        .slice()
        .sort((a, b) => b.population - a.population)
        .slice(0, 5)
        .map((place) => `${place.name}: ${place.population}`) ?? [],
      maritimeContacts: vessels
        .slice(0, 8)
        .map((vessel) => `${vessel.shipName ?? `MMSI ${vessel.mmsi}`}${vessel.destination ? ` -> ${vessel.destination}` : ""}`),
      upcomingSatellitePasses: satellite?.passes
        .filter((pass) => new Date(pass.startUTC) > new Date())
        .slice(0, 6)
        .map((pass) => `${pass.satName} (${pass.category}) at ${pass.startUTC}`) ?? [],
      mapAnchors: [
        ...(population?.places
          .slice()
          .sort((a, b) => b.population - a.population)
          .slice(0, 40)
          .map((place) => ({
            id: `population-${place.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            label: place.name,
            kind: "population" as const,
            lon: place.lon,
            lat: place.lat,
          })) ?? []),
        ...(chokepoints?.nodes
          .slice()
          .sort((a, b) => b.normalizedScore - a.normalizedScore)
          .slice(0, 6)
          .map((node, index) => ({
            id: `chokepoint-${index + 1}`,
            label: node.roadNames.join(" / ") || `Chokepoint ${index + 1}`,
            kind: "chokepoint" as const,
            lon: node.lon,
            lat: node.lat,
          })) ?? []),
      ],
    };
  }, [activeBbox, chokepoints, digiroad, light, mcoo, osm, population, region, satellite, vessels, weather]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || pending) return;

    const next = draft.trim();
    setMessages((items) => [...items, { role: "user", content: next }]);
    setDraft("");
    setPending(true);
    setPlanningStatus({ stage: "brief", label: "Reading your latest input", progress: 8 });

    try {
      const response = await api.chatStream(next, brief, context, "chat", setPlanningStatus, (draft) => setDraftPlan(draft.content));
      setBrief(response.brief);
      if (response.plan) {
        setPlanVersions((items) => [...items, makeNextPlanVersion(items, response.brief, response.plan!)]);
        setScenarioPlayback(null);
        setAnimatedPlaybackVersion("");
      }
      setMessages((items) => [...items, { role: "assistant", content: response.reply }]);
    } catch {
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          content: "Mission chat is unavailable. Check that the backend is running and that ConfidentialMind is configured if you want model-generated plans.",
        },
      ]);
    } finally {
      setPending(false);
      setPlanningStatus(undefined);
      setDraftPlan("");
    }
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  async function submitStarterBrief(event: FormEvent) {
    event.preventDefault();
    if (pending) return;

    const starterMessage = [
      `Objective: ${starterBrief.objective}`,
      `Desired end state: ${starterBrief.endState}`,
      `Available forces: ${starterBrief.forces}`,
      `Constraints / ROE: ${starterBrief.constraints}`,
      `Timeline: ${starterBrief.timeline}`,
    ].join("\n");

    setMessages((items) => [...items, { role: "user", content: starterMessage }]);
    setBrief((current) => ({ ...current, ...starterBrief }));
    setPending(true);
    setPlanningStatus({ stage: "brief", label: "Reading the starter brief", progress: 8 });

    try {
      const response = await api.chatStream(starterMessage, brief, context, "plan", setPlanningStatus, (draft) => setDraftPlan(draft.content));
      setBrief(response.brief);
      if (response.plan) {
        setPlanVersions((items) => [...items, makeNextPlanVersion(items, response.brief, response.plan!)]);
      }
      setMessages((items) => [...items, { role: "assistant", content: response.reply }]);
      setStarted(true);
    } catch {
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          content: "Mission chat is unavailable. Check that the backend is running and that ConfidentialMind is configured if you want model-generated plans.",
        },
      ]);
    } finally {
      setPending(false);
      setPlanningStatus(undefined);
      setDraftPlan("");
    }
  }


  return (
    <section className="panel chat-panel">
      <div>
        <div className="chat-header">
          <h2>Mission AI</h2>
          <button className="chat-close" type="button" aria-label="Close mission chat" onClick={onClose}>
            x
          </button>
        </div>
        <div className="brief-grid">
          {(["objective", "endState", "forces", "constraints", "timeline"] as const).map((field) => (
            <div key={field}>
              <span>{field}</span>
              <strong>{brief[field] ? "Set" : "Missing"}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="chat-main">
        <div className={`chat-history ${chatHistoryOpen ? "" : "collapsed"}`}>
          <button
            className="chat-history-toggle"
            type="button"
            aria-expanded={chatHistoryOpen}
            onClick={() => setChatHistoryOpen((open) => !open)}
          >
            <span>Chat history</span>
            <strong>{chatHistoryOpen ? "v" : ">"}</strong>
          </button>
          {chatHistoryOpen && (
            <div className="messages">
              {messages.map((message, index) => (
                <div className="message-block" key={`${message.role}-${index}`}>
                  {message.role === "assistant" ? (
                    <div className="assistant markdown-message">
                      <ReactMarkdown>{message.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="user">{message.content}</p>
                  )}
                </div>
              ))}
            </div>
          )}
          {!started && (
            <form className="starter-brief-form" onSubmit={submitStarterBrief}>
            <div className="starter-form-actions">
              <span>Starter brief</span>
              <button
                type="button"
                onClick={() => setStarterBrief(EXAMPLE_BRIEF)}
              >
                Use example
              </button>
            </div>
            {([
              ["objective", "Objective"],
              ["endState", "Desired end state"],
              ["forces", "Available forces"],
              ["constraints", "Constraints / ROE"],
              ["timeline", "Timeline"],
            ] as const).map(([field, label]) => (
              <label key={field}>
                <span>{label}</span>
                <textarea
                  value={starterBrief[field]}
                  onChange={(event) => setStarterBrief((current) => ({ ...current, [field]: event.target.value }))}
                />
              </label>
            ))}
            <button disabled={pending}>Start planning</button>
            </form>
          )}
        </div>

        {pending && planningStatus && (
          <div className="planning-progress" aria-live="polite">
          <div>
            <span>Planning</span>
            <strong>{planningStatus.label}</strong>
          </div>
          <progress value={planningStatus.progress} max={100} />
          </div>
        )}

        {pending && draftPlan && (
          <div className="draft-plan">
          <h3>Live Draft</h3>
          <pre>{draftPlan}</pre>
          </div>
        )}

        {selectedPlaybackPlan && (
          <div className="playback-controls">
          <div>
            <span>Plan to animate</span>
            <select
              aria-label="Plan to animate"
              value={selectedPlaybackPlan.version}
              onChange={(event) => setSelectedPlaybackVersion(event.target.value)}
            >
              {planVersions.map((entry) => (
                <option key={entry.version} value={entry.version}>
                  Operational plan {entry.version}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={playbackPending}
            onClick={async () => {
              setPlaybackPending(true);
              setPlaybackError("");
              try {
                setScenarioPlayback(await api.playback(selectedPlaybackPlan.brief, context, selectedPlaybackPlan.plan));
                setAnimatedPlaybackVersion(selectedPlaybackPlan.version);
              } catch {
                setPlaybackError("Map playback could not be generated.");
              } finally {
                setPlaybackPending(false);
              }
            }}
          >
            {playbackPending
              ? "Building playback..."
              : scenarioPlayback && animatedPlaybackVersion === selectedPlaybackPlan.version
                ? "Refresh playback"
                : "Animate on map"}
          </button>
          </div>
        )}

        {playbackError && <p className="playback-error">{playbackError}</p>}

        {planVersions.length > 0 && (
          <div className="plan-history">
          {planVersions.map((entry) => (
            <PlanSummary
              key={entry.version}
              brief={entry.brief}
              context={context}
              plan={entry.plan}
              version={entry.version}
            />
          ))}
          </div>
        )}
      </div>

      {started && (
        <form className="chat-form" onSubmit={submit}>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={submitOnEnter}
            placeholder="Add detail or answer the next question..."
          />
          <button aria-label="Send message" disabled={pending}>
            Send
          </button>
        </form>
      )}

    </section>
  );
}

function PlanSummary({
  brief,
  context,
  plan,
  version,
}: {
  brief: MissionBrief;
  context: MissionContextSummary;
  plan: MissionPlan;
  version: string;
}) {
  return (
    <div className="plan-summary">
      <div className="plan-summary-header">
        <h3>Operational Plan {version}</h3>
        <button type="button" onClick={() => downloadPlanPdf(brief, context, plan, version)}>
          Export PDF
        </button>
      </div>
      <p>{plan.summary}</p>
      <ul>
        {plan.recommendedApproach.map((item) => <li key={item}>{item}</li>)}
      </ul>
      <h3>Key Risks</h3>
      <ul>
        {plan.keyRisks.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

function downloadPlanPdf(brief: MissionBrief, context: MissionContextSummary, plan: MissionPlan, version: string) {
  const lines = [
    `Operational Plan ${version}`,
    `Region: ${context.regionName}`,
    `Generated: ${new Date().toLocaleString()}`,
    "",
    "Mission Brief",
    `Objective: ${brief.objective ?? "Not provided"}`,
    `Desired end state: ${brief.endState ?? "Not provided"}`,
    `Available forces: ${brief.forces ?? "Not provided"}`,
    `Constraints / ROE: ${brief.constraints ?? "Not provided"}`,
    `Timeline: ${brief.timeline ?? "Not provided"}`,
    "",
    "Summary",
    plan.summary,
    "",
    "Recommended Approach",
    ...plan.recommendedApproach.map((item, index) => `${index + 1}. ${item}`),
    "",
    "Key Risks",
    ...plan.keyRisks.map((item) => `- ${item}`),
    "",
    "Data Used",
    ...plan.dataUsed.map((item) => `- ${item}`),
  ];

  const pdf = buildTextPdf(lines);
  const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${slugify(context.regionName)}-operational-plan-${version}.pdf`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function makeNextPlanVersion(items: PlanVersion[], brief: MissionBrief, plan: MissionPlan): PlanVersion {
  return {
    version: `v1.${items.length + 1}`,
    brief: { ...brief },
    plan,
  };
}

function buildTextPdf(lines: string[]): string {
  const wrappedLines = lines.flatMap((line) => wrapPdfLine(line, 88));
  const pages = chunk(wrappedLines, 48);
  const objects: string[] = [];
  const pageObjectIds: number[] = [];

  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push("");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  for (const pageLines of pages) {
    const pageObjectId = objects.length + 1;
    const contentObjectId = pageObjectId + 1;
    pageObjectIds.push(pageObjectId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectId} 0 R >>`);

    const content = [
      "BT",
      "/F1 11 Tf",
      "50 742 Td",
      ...pageLines.flatMap((line, index) => [
        index === 0 ? `(${escapePdfText(line)}) Tj` : "0 -14 Td",
        ...(index === 0 ? [] : [`(${escapePdfText(line)}) Tj`]),
      ]),
      "ET",
    ].join("\n");
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }

  objects[1] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjectIds.length} >>`;

  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return body;
}

function wrapPdfLine(line: string, width: number): string[] {
  if (!line) return [""];
  const words = line.replace(/[^\x20-\x7E]/g, "?").split(/\s+/);
  const result: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= width) {
      current = next;
      continue;
    }
    if (current) result.push(current);
    current = word;
  }
  if (current) result.push(current);
  return result;
}

function escapePdfText(value: string): string {
  return value.replace(/[()\\]/g, "\\$&");
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "") || "mission";
}

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    pages.push(items.slice(index, index + size));
  }
  return pages;
}
