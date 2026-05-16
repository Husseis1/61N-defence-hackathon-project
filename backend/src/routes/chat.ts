import type { Hono } from "hono";
import type {
  MissionBrief,
  MissionChatRequest,
  MissionChatResponse,
  MissionContextSummary,
  MissionDraftUpdate,
  MissionPlan,
  MissionPlanningStatus,
  ScenarioPlayback,
  ScenarioPlaybackRequest,
  ScenarioWaypoint,
} from "@ipb/shared";

const REQUIRED_FIELDS: (keyof MissionBrief)[] = [
  "objective",
  "endState",
  "forces",
  "constraints",
  "timeline",
];

const FOLLOW_UPS: Record<keyof MissionBrief, string> = {
  objective: "What is the mission objective?",
  endState: "What should success look like at the end of the mission?",
  forces: "What forces and key enablers are available?",
  constraints: "What constraints matter most, such as ROE, civilian limits, terrain limits, or no-go areas?",
  timeline: "What is the required timeline or deadline?",
  riskTolerance: "What level of risk is acceptable?",
  support: "What support is available, such as ISR, fires, engineers, logistics, or evacuation?",
};

const PLAN_SYSTEM_PROMPT =
  "You are a military mission-planning assistant. Use only the supplied mission brief and operational context. You must explicitly incorporate map and API context when it is relevant: roads, bridges, tunnels, restricted bridges, mobility classification, chokepoints, population centers, live maritime contacts, satellite passes, weather, and illumination. Return concise JSON with keys summary, recommendedApproach, keyRisks, dataUsed. recommendedApproach, keyRisks, and dataUsed must be arrays of short strings.";

const CHAT_SYSTEM_PROMPT =
  "You are a concise mission-planning assistant. Answer the user's question directly. Use the mission brief and operational context when relevant. If the user asks a general factual question, answer it normally instead of forcing a mission-planning reply.";

const PLAYBACK_SYSTEM_PROMPT =
  "You create non-combat operational visualizations for mission briefings. Return concise JSON only with keys title, durationSeconds, entities, notes. entities must contain 2 to 6 items with id, label, kind, status, startAnchorId, goalAnchorId, path. Choose startAnchorId and goalAnchorId only from the supplied mapAnchors list, based on the mission brief, named locations, and plan. kind must be friendly, civilian, or support. status must be moving, holding, delayed, or evacuating. path may contain 0 to 3 intermediate normalized waypoints using x and y values from 0 to 1 inside the AO bounding box; the system will snap the route endpoints to the selected map anchors. Show movement, staging, support, and civilian routing only. Do not predict attacks, reactions, damage, destruction, casualties, or target effects.";

export function registerChatRoutes(app: Hono) {
  app.post("/api/chat", async (c) => {
    const payload = (await c.req.json()) as MissionChatRequest;
    const brief = mergeBrief(payload.message, payload.brief ?? {});
    const missing = REQUIRED_FIELDS.filter((field) => !brief[field]);

    if (missing.length > 0) {
      return c.json({
        reply: FOLLOW_UPS[missing[0]],
        brief,
        readyForPlan: false,
      } satisfies MissionChatResponse);
    }

    const plan = await buildMissionPlan(brief, payload.context);
    return c.json({
      reply:
        "I have enough detail to begin planning. I used the current operational picture to build an initial course of action and highlighted the main risks.",
      brief,
      readyForPlan: true,
      plan,
    } satisfies MissionChatResponse);
  });

  app.post("/api/chat/stream", async (c) => {
    const payload = (await c.req.json()) as MissionChatRequest;
    const brief = mergeBrief(payload.message, payload.brief ?? {});
    const missing = REQUIRED_FIELDS.filter((field) => !brief[field]);
    if (missing.length > 0) {
      return c.json({
        reply: FOLLOW_UPS[missing[0]],
        brief,
        readyForPlan: false,
      } satisfies MissionChatResponse);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        for (const status of payload.mode === "chat" ? chatStatuses(payload.message) : planningStatuses(brief, payload.context)) {
          send("status", status);
          await sleep(180);
        }

        if (payload.mode === "chat") {
          const reply = await streamChatReply(
            payload.message,
            brief,
            payload.context,
            (status) => send("status", status),
            (draft) => send("draft", draft),
          );
          const plan = await buildMissionPlan(brief, payload.context);
          send("result", {
            reply,
            brief,
            readyForPlan: true,
            plan,
          } satisfies MissionChatResponse);
          controller.close();
          return;
        }

        const plan = await streamMissionPlan(brief, payload.context, (status) => send("status", status), (draft) => send("draft", draft));
        send("result", {
          reply:
            "I have enough detail to begin planning. I used the current operational picture to build an initial course of action and highlighted the main risks.",
          brief,
          readyForPlan: true,
          plan,
        } satisfies MissionChatResponse);
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  });

  app.post("/api/chat/playback", async (c) => {
    const payload = (await c.req.json()) as ScenarioPlaybackRequest;
    const playback = await buildScenarioPlayback(payload);
    return c.json(playback);
  });
}

function planningStatuses(brief: MissionBrief, context: MissionContextSummary): MissionPlanningStatus[] {
  return [
    { stage: "brief", label: `Reviewing objective: ${brief.objective}`, progress: 16 },
    { stage: "brief", label: `Checking desired end state: ${brief.endState}`, progress: 30 },
    { stage: "brief", label: `Assessing available forces: ${brief.forces}`, progress: 42 },
    { stage: "brief", label: `Checking constraints: ${brief.constraints}`, progress: 54 },
    { stage: "context", label: `Reading operational picture for ${context.regionName}`, progress: 66 },
    {
      stage: "context",
      label: `Using roads, bridges, tunnels (${context.tunnelsLoaded}), ${context.vesselCount} vessels, and ${context.satellitePasses} satellite passes`,
      progress: 76,
    },
    { stage: "model", label: "Generating candidate course of action with the model", progress: 88 },
    { stage: "synthesis", label: "Synthesizing recommendation and key risks", progress: 96 },
  ];
}

function chatStatuses(message: string): MissionPlanningStatus[] {
  return [
    { stage: "brief", label: `Reading follow-up question: ${message}`, progress: 20 },
    { stage: "context", label: "Checking mission brief and operational context", progress: 52 },
    { stage: "model", label: "Generating answer with the model", progress: 82 },
  ];
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mergeBrief(message: string, current: MissionBrief): MissionBrief {
  const next = { ...current };
  const normalized = message.trim();
  const lowered = normalized.toLowerCase();
  const templateFields = parseTemplateFields(normalized);

  Object.assign(next, templateFields);

  if (!next.objective && /(secure|defend|interdict|recon|escort|seize|protect|observe|objective)/i.test(normalized)) {
    next.objective = normalized;
  } else if (!next.endState && /(success|end state|complete|hold|control|deny|extract)/i.test(normalized)) {
    next.endState = normalized;
  } else if (!next.forces && /(platoon|company|team|section|uav|drone|vehicle|infantry|engineer|forces?)/i.test(normalized)) {
    next.forces = normalized;
  } else if (!next.constraints && /(roe|civilian|avoid|no-go|constraint|weapons hold|weapons free|protected)/i.test(normalized)) {
    next.constraints = normalized;
  } else if (!next.timeline && /(today|tomorrow|hour|day|before|by |deadline|timeline|utc|local)/i.test(lowered)) {
    next.timeline = normalized;
  } else {
    const firstMissing = REQUIRED_FIELDS.find((field) => !next[field]);
    if (firstMissing) next[firstMissing] = normalized;
  }

  if (!next.riskTolerance && /(low risk|moderate risk|high risk|risk tolerance)/i.test(lowered)) {
    next.riskTolerance = normalized;
  }
  if (!next.support && /(isr|fires|engineer|logistics|medevac|support|air)/i.test(lowered)) {
    next.support = normalized;
  }
  if (REQUIRED_FIELDS.every((field) => current[field]) && !briefChanged(current, next)) {
    next.constraints = [current.constraints, `Additional update: ${normalized}`].filter(Boolean).join(" ");
  }
  return next;
}

function briefChanged(current: MissionBrief, next: MissionBrief): boolean {
  return Object.keys(next).some((key) => current[key as keyof MissionBrief] !== next[key as keyof MissionBrief]);
}

function parseTemplateFields(message: string): MissionBrief {
  const fields: MissionBrief = {};
  for (const line of message.split(/\r?\n/)) {
    const [rawLabel, ...rest] = line.split(":");
    if (rest.length === 0) continue;
    const value = rest.join(":").trim();
    if (!value) continue;
    switch (rawLabel.trim().toLowerCase()) {
      case "objective":
        fields.objective = value;
        break;
      case "desired end state":
      case "end state":
        fields.endState = value;
        break;
      case "available forces":
      case "forces":
        fields.forces = value;
        break;
      case "constraints / roe":
      case "constraints":
      case "roe":
        fields.constraints = value;
        break;
      case "timeline":
        fields.timeline = value;
        break;
      case "risk tolerance":
        fields.riskTolerance = value;
        break;
      case "support":
        fields.support = value;
        break;
    }
  }
  return fields;
}

async function buildMissionPlan(brief: MissionBrief, context: MissionContextSummary): Promise<MissionPlan> {
  const fallback = buildFallbackPlan(brief, context);
  const content = await callConfidentialMind([
    { role: "system", content: PLAN_SYSTEM_PROMPT },
    { role: "user", content: JSON.stringify({ brief, context }) },
  ]);
  return content ? parseMissionPlan(content) ?? fallback : fallback;
}

async function streamMissionPlan(
  brief: MissionBrief,
  context: MissionContextSummary,
  onStatus: (status: MissionPlanningStatus) => void,
  onDraft: (draft: MissionDraftUpdate) => void,
): Promise<MissionPlan> {
  const fallback = buildFallbackPlan(brief, context);
  let lastStage = "";
  const content = await streamConfidentialMind(
    [
      { role: "system", content: PLAN_SYSTEM_PROMPT },
      { role: "user", content: JSON.stringify({ brief, context }) },
    ],
    (draft) => {
      onDraft({ content: draft });
      const status = statusFromModelContent(draft);
      if (status && status.stage !== lastStage) {
        lastStage = status.stage;
        onStatus(status);
      }
    },
  );
  const plan = content ? parseMissionPlan(content) : null;
  if (plan) return plan;
  return fallback;
}

function parseMissionPlan(content: string): MissionPlan | null {
  try {
    const parsed = JSON.parse(extractJsonPayload(content)) as Partial<MissionPlan>;
    if (
      typeof parsed.summary !== "string" ||
      !Array.isArray(parsed.recommendedApproach) ||
      !Array.isArray(parsed.keyRisks) ||
      !Array.isArray(parsed.dataUsed)
    ) {
      return null;
    }
    return {
      summary: parsed.summary,
      recommendedApproach: parsed.recommendedApproach.map(String),
      keyRisks: parsed.keyRisks.map(String),
      dataUsed: parsed.dataUsed.map(String),
    };
  } catch {
    return null;
  }
}

function extractJsonPayload(content: string): string {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  return fenced?.[1] ?? content;
}

async function buildScenarioPlayback(payload: ScenarioPlaybackRequest): Promise<ScenarioPlayback> {
  const enrichedPayload = await enrichPlaybackAnchors(payload);
  const fallback = buildFallbackPlayback(enrichedPayload);
  const content = await callConfidentialMind([
    { role: "system", content: PLAYBACK_SYSTEM_PROMPT },
    {
      role: "user",
      content: JSON.stringify({
        brief: enrichedPayload.brief,
        context: {
          regionName: enrichedPayload.context.regionName,
          regionDescription: enrichedPayload.context.regionDescription,
          chokepoints: enrichedPayload.context.topChokepoints,
          populationCenters: enrichedPayload.context.populationCenters,
          maritimeContacts: enrichedPayload.context.maritimeContacts,
          roadNetwork: enrichedPayload.context.roadNetwork,
          mapAnchors: enrichedPayload.context.mapAnchors,
        },
        plan: enrichedPayload.plan,
      }),
    },
  ]);
  return content ? parseScenarioPlayback(content, enrichedPayload) ?? fallback : fallback;
}

async function enrichPlaybackAnchors(payload: ScenarioPlaybackRequest): Promise<ScenarioPlaybackRequest> {
  const names = extractFromToNames(payload.brief.objective);
  if (!names) return payload;

  const existing = payload.context.mapAnchors ?? [];
  const resolved = await Promise.all(
    names.map(async (name) => findAnchorByName(existing, name) ?? await geocodeAnchor(name)),
  );
  const additional = resolved.filter(
    (anchor): anchor is NonNullable<typeof anchor> =>
      anchor != null && !existing.some((item) => item.id === anchor.id),
  );
  if (additional.length === 0) return payload;
  return {
    ...payload,
    context: {
      ...payload.context,
      mapAnchors: [...existing, ...additional],
    },
  };
}

function extractFromToNames(objective: string | undefined): [string, string] | null {
  const match = objective?.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?:$|[.,;])/i);
  return match ? [match[1].trim(), match[2].trim()] : null;
}

async function geocodeAnchor(name: string): Promise<NonNullable<MissionContextSummary["mapAnchors"]>[number] | null> {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", name);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    const response = await fetch(url, {
      headers: { "User-Agent": "ipb-automation/0.1" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const results = (await response.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    const result = results[0];
    const lat = Number(result?.lat);
    const lon = Number(result?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return {
      id: `geocoded-${slugifyAnchor(name)}`,
      label: name,
      kind: "population",
      lon,
      lat,
    };
  } catch {
    return null;
  }
}

function parseScenarioPlayback(content: string, payload: ScenarioPlaybackRequest): ScenarioPlayback | null {
  try {
    const parsed = JSON.parse(extractJsonPayload(content)) as Partial<ScenarioPlayback>;
    if (
      typeof parsed.title !== "string" ||
      typeof parsed.durationSeconds !== "number" ||
      !Array.isArray(parsed.entities) ||
      !(Array.isArray(parsed.notes) || typeof parsed.notes === "string")
    ) {
      return null;
    }

    const entities = parsed.entities
      .filter((entity): entity is ScenarioPlayback["entities"][number] =>
        !!entity &&
        typeof entity.id === "string" &&
        typeof entity.label === "string" &&
        ["friendly", "civilian", "support"].includes(entity.kind) &&
        ["moving", "holding", "delayed", "evacuating"].includes(entity.status) &&
        Array.isArray(entity.path) &&
        entity.path.every((point) =>
          typeof point?.x === "number" &&
          typeof point?.y === "number" &&
          point.x >= 0 &&
          point.x <= 1 &&
          point.y >= 0 &&
          point.y <= 1,
        ),
      )
      .map((entity) => groundScenarioEntity(entity, payload))
      .slice(0, 6);

    if (entities.length === 0) return null;
    return {
      title: parsed.title,
      durationSeconds: clamp(parsed.durationSeconds, 20, 180),
      entities,
      notes: (Array.isArray(parsed.notes) ? parsed.notes : [parsed.notes]).map(String).slice(0, 5),
    };
  } catch {
    return null;
  }
}

function buildFallbackPlayback({ context }: ScenarioPlaybackRequest): ScenarioPlayback {
  const [start, middle, goal] = fallbackAnchors(context);
  return {
    title: `${context.regionName} scenario playback`,
    durationSeconds: 60,
    entities: [
      {
        id: "friendly-main",
        label: "Main force",
        kind: "friendly",
        status: "moving",
        path: [start, middle, goal],
      },
      {
        id: "support-logistics",
        label: "Support",
        kind: "support",
        status: "moving",
        path: [start, middle],
      },
      {
        id: "civilian-flow",
        label: "Civilian movement",
        kind: "civilian",
        status: "evacuating",
        path: [goal, middle, start],
      },
    ],
    notes: ["Playback shows non-combat movement and routing only."],
  };
}

function groundScenarioEntity(
  entity: ScenarioPlayback["entities"][number],
  payload: ScenarioPlaybackRequest,
): ScenarioPlayback["entities"][number] {
  const anchors = payload.context.mapAnchors ?? [];
  const namedPair = resolveNamedMissionAnchorPair(payload);
  const useNamedPair = entity.status !== "holding" && namedPair != null;
  const start = useNamedPair
    ? namedPair[0]
    : anchors.find((anchor) => anchor.id === entity.startAnchorId);
  const goal = useNamedPair
    ? namedPair[1]
    : anchors.find((anchor) => anchor.id === entity.goalAnchorId);
  const fallback = fallbackAnchors(payload.context);
  const normalizedStart = start ? anchorToWaypoint(start, payload.context.bbox) : fallback[0];
  const normalizedGoal = goal ? anchorToWaypoint(goal, payload.context.bbox) : fallback[2];
  return {
    ...entity,
    path: [normalizedStart, ...entity.path.slice(0, 3), normalizedGoal],
    startAnchorId: start?.id ?? entity.startAnchorId,
    goalAnchorId: goal?.id ?? entity.goalAnchorId,
    startPosition: start ? { lon: start.lon, lat: start.lat } : undefined,
    goalPosition: goal ? { lon: goal.lon, lat: goal.lat } : undefined,
  };
}

function resolveNamedMissionAnchorPair(
  payload: ScenarioPlaybackRequest,
): [NonNullable<MissionContextSummary["mapAnchors"]>[number], NonNullable<MissionContextSummary["mapAnchors"]>[number]] | null {
  const anchors = payload.context.mapAnchors ?? [];
  const objective = payload.brief.objective?.toLowerCase() ?? "";
  const fromToNames = extractFromToNames(payload.brief.objective);
  if (fromToNames) {
    const start = findAnchorByName(anchors, fromToNames[0]);
    const goal = findAnchorByName(anchors, fromToNames[1]);
    if (start && goal) return [start, goal];
  }
  const matches = anchors
    .map((anchor) => ({ anchor, index: objective.indexOf(anchor.label.toLowerCase()) }))
    .filter((entry) => entry.index >= 0)
    .sort((a, b) => a.index - b.index);
  if (matches.length < 2) return null;
  return [matches[0].anchor, matches[1].anchor];
}

function findAnchorByName(
  anchors: NonNullable<MissionContextSummary["mapAnchors"]>,
  name: string,
) {
  const normalized = name.trim().toLowerCase();
  return anchors.find((anchor) => anchor.label.toLowerCase() === normalized);
}

function slugifyAnchor(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function fallbackAnchors(context: MissionContextSummary): [ScenarioWaypoint, ScenarioWaypoint, ScenarioWaypoint] {
  const anchors = context.mapAnchors ?? [];
  const start = anchors[0] ? anchorToWaypoint(anchors[0], context.bbox) : { x: 0.15, y: 0.75 };
  const goal = anchors[1] ? anchorToWaypoint(anchors[1], context.bbox) : { x: 0.68, y: 0.44 };
  return [start, midpoint(start, goal), goal];
}

function anchorToWaypoint(anchor: { lon: number; lat: number }, bbox: MissionContextSummary["bbox"]): ScenarioWaypoint {
  return {
    x: clamp((anchor.lon - bbox[0]) / (bbox[2] - bbox[0]), 0, 1),
    y: clamp(1 - (anchor.lat - bbox[1]) / (bbox[3] - bbox[1]), 0, 1),
  };
}

function midpoint(a: ScenarioWaypoint, b: ScenarioWaypoint): ScenarioWaypoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function statusFromModelContent(content: string): MissionPlanningStatus | null {
  if (content.includes('"dataUsed"')) {
    return { stage: "synthesis", label: "The model is listing the data used", progress: 96 };
  }
  if (content.includes('"keyRisks"')) {
    return { stage: "synthesis", label: "The model is assessing key risks", progress: 91 };
  }
  if (content.includes('"recommendedApproach"')) {
    return { stage: "model", label: "The model is developing the recommended approach", progress: 84 };
  }
  if (content.includes('"summary"')) {
    return { stage: "model", label: "The model is drafting the mission summary", progress: 78 };
  }
  return null;
}

async function streamChatReply(
  message: string,
  brief: MissionBrief,
  context: MissionContextSummary,
  onStatus: (status: MissionPlanningStatus) => void,
  onDraft: (draft: MissionDraftUpdate) => void,
): Promise<string> {
  const content = await streamConfidentialMind(
    [
      { role: "system", content: CHAT_SYSTEM_PROMPT },
      { role: "user", content: JSON.stringify({ question: message, brief, context }) },
    ],
    (draft) => onDraft({ content: draft }),
  );
  if (content) {
    onStatus({ stage: "synthesis", label: "Finalizing answer", progress: 96 });
    return content;
  }
  return buildFallbackChatReply(message, brief, context);
}

type ChatMessage = {
  role: "system" | "user";
  content: string;
};

type ChatCompletionResponse = {
  choices?: Array<{
    message?: { content?: string };
  }>;
};

type ChatCompletionChunk = {
  choices?: Array<{
    delta?: { content?: string };
  }>;
};

function confidentialMindConfig() {
  const baseUrl = process.env.CONFIDENTIALMIND_BASE_URL ?? process.env.BASE_URL;
  const apiKey = process.env.CONFIDENTIALMIND_API_KEY ?? process.env.API_KEY;
  const model = process.env.CONFIDENTIALMIND_MODEL ?? process.env.MODEL_NAME;
  if (!baseUrl || !apiKey || !model) return null;
  return {
    url: `${baseUrl.replace(/\/+$/, "")}/v1/chat/completions`,
    apiKey,
    model,
  };
}

async function callConfidentialMind(messages: ChatMessage[]): Promise<string | null> {
  const config = confidentialMindConfig();
  if (!config) return null;
  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.2,
        max_tokens: 1200,
      }),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as ChatCompletionResponse;
    return payload.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

async function streamConfidentialMind(
  messages: ChatMessage[],
  onDraft: (draft: string) => void,
): Promise<string | null> {
  const config = confidentialMindConfig();
  if (!config) return null;
  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.2,
        max_tokens: 1200,
        stream: true,
      }),
    });
    if (!response.ok || !response.body) return null;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let content = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.replace(/^data:\s*/, "");
        if (!data || data === "[DONE]") continue;
        const chunk = JSON.parse(data) as ChatCompletionChunk;
        const next = chunk.choices?.[0]?.delta?.content ?? "";
        if (!next) continue;
        content += next;
        onDraft(content);
      }
    }

    return content.trim() || null;
  } catch {
    return null;
  }
}

function buildFallbackPlan(brief: MissionBrief, context: MissionContextSummary): MissionPlan {
  return {
    summary: `Initial plan for ${context.regionName}: ${brief.objective}. Favor routes that preserve mobility, reduce exposure near chokepoints, and sequence activity around current surveillance and weather conditions.`,
    recommendedApproach: [
      `Define the decisive action against the desired end state: ${brief.endState}.`,
      context.chokepointCount
        ? `Use road and bridge data to avoid over-reliance on the ${context.chokepointCount} identified chokepoints.`
        : "Use the available road and bridge layers to identify primary and alternate movement corridors.",
      context.satellitePasses
        ? `Account for ${context.satellitePasses} upcoming satellite passes when timing exposed movement.`
        : "Confirm surveillance windows before exposed movement.",
      context.vesselCount
        ? `Include the ${context.vesselCount} live maritime contacts in the littoral picture.`
        : "Recheck the maritime picture before finalizing littoral tasks.",
    ],
    keyRisks: [
      brief.constraints ?? "Operational constraints are only partially defined.",
      ...context.weatherHighlights.slice(0, 2),
      ...(context.populationEstimate ? [`Civilian population estimate in AO: ${context.populationEstimate.toLocaleString()}.`] : []),
    ],
    dataUsed: [
      "Mission brief",
      "Roads, bridges, and tunnels",
      "Live maritime contacts",
      "Satellite overpasses",
      "Weather",
      "Illumination",
      "Population",
      "MCOO and chokepoints",
    ],
  };
}

function buildFallbackChatReply(
  message: string,
  brief: MissionBrief,
  context: MissionContextSummary,
): string {
  const lowered = message.toLowerCase();
  const parts = [
    `For ${context.regionName}, the current plan centers on: ${brief.objective}.`,
  ];

  if (lowered.includes("risk")) {
    parts.push(
      context.chokepointCount
        ? `The main mobility risk is over-reliance on ${context.chokepointCount} identified chokepoints.`
        : "The main mobility risk is dependence on a limited road and bridge network.",
    );
    if (context.populationEstimate) {
      parts.push(`Civilian exposure also matters because the AO population estimate is ${context.populationEstimate.toLocaleString()}.`);
    }
  } else if (lowered.includes("route") || lowered.includes("movement")) {
    parts.push(
      context.chokepointCount
        ? `Prioritize primary and alternate routes that avoid unnecessary dependence on the ${context.chokepointCount} identified chokepoints.`
        : "Use the road and bridge layers to compare primary and alternate movement corridors.",
    );
  } else if (lowered.includes("weather")) {
    parts.push(
      context.weatherHighlights.length
        ? `Current weather context: ${context.weatherHighlights.join(" ")}`
        : "Use the current weather layer before committing exposed movement or drone employment.",
    );
  } else if (lowered.includes("satellite") || lowered.includes("surveillance")) {
    parts.push(
      context.satellitePasses
        ? `There are ${context.satellitePasses} upcoming satellite passes to account for when timing exposed movement.`
        : "No upcoming satellite passes are currently available from the context feed.",
    );
  } else {
    parts.push(
      `The desired end state is: ${brief.endState}.`,
      `Available forces are: ${brief.forces}.`,
      `The current constraints are: ${brief.constraints}.`,
    );
  }

  return parts.join(" ");
}
