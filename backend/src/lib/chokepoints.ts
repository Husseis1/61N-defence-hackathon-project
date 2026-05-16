import Graph from "graphology";
import betweennessCentrality from "graphology-metrics/centrality/betweenness.js";
import type { BBox, ChokepointNode, ChokepointEdge, ChokepointAnalysis } from "@ipb/shared";

/** Snap coordinates to a grid to merge nearby intersections. */
function snapKey(lon: number, lat: number, precision = 4): string {
  return `${lon.toFixed(precision)},${lat.toFixed(precision)}`;
}

/** Haversine distance in metres between two points. */
function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface RoadSegment {
  coordinates: [number, number][]; // [lon, lat][]
  roadName?: string;
  roadClass?: string;
  speedLimit?: number;
}

/**
 * Build a road graph from GeoJSON road segments.
 * Nodes are snapped endpoints; edges are road segments weighted by travel time.
 */
export function buildRoadGraph(segments: RoadSegment[]): Graph {
  const graph = new Graph({ type: "undirected", multi: false });

  for (const seg of segments) {
    if (seg.coordinates.length < 2) continue;

    const first = seg.coordinates[0];
    const last = seg.coordinates[seg.coordinates.length - 1];
    const startKey = snapKey(first[0], first[1]);
    const endKey = snapKey(last[0], last[1]);

    if (startKey === endKey) continue; // skip loops

    // Add nodes
    if (!graph.hasNode(startKey)) {
      graph.addNode(startKey, { lon: first[0], lat: first[1], roadNames: new Set<string>() });
    }
    if (!graph.hasNode(endKey)) {
      graph.addNode(endKey, { lon: last[0], lat: last[1], roadNames: new Set<string>() });
    }

    // Track road names on nodes
    if (seg.roadName) {
      (graph.getNodeAttribute(startKey, "roadNames") as Set<string>).add(seg.roadName);
      (graph.getNodeAttribute(endKey, "roadNames") as Set<string>).add(seg.roadName);
    }

    // Compute edge weight (travel time in seconds)
    let lengthM = 0;
    for (let i = 1; i < seg.coordinates.length; i++) {
      lengthM += haversineM(
        seg.coordinates[i - 1][1], seg.coordinates[i - 1][0],
        seg.coordinates[i][1], seg.coordinates[i][0],
      );
    }
    const speedMs = ((seg.speedLimit ?? 50) * 1000) / 3600;
    const travelTime = lengthM / speedMs;

    const edgeKey = `${startKey}--${endKey}`;
    if (!graph.hasEdge(startKey, endKey)) {
      graph.addEdge(startKey, endKey, {
        weight: travelTime,
        lengthM,
        roadName: seg.roadName,
        roadClass: seg.roadClass,
        path: seg.coordinates,
      });
    }
  }

  return graph;
}

/**
 * Compute betweenness centrality on the road graph and return top-N chokepoints.
 */
export function computeChokepoints(
  graph: Graph,
  topN = 20,
): ChokepointAnalysis {
  if (graph.order === 0 || graph.size === 0) {
    return {
      nodes: [],
      edges: [],
      graphStats: { totalNodes: 0, totalEdges: 0, components: 0 },
      source: "betweenness-centrality",
      retrievedAt: new Date().toISOString(),
    };
  }

  // For large graphs, the full betweenness centrality is O(V*E).
  // We compute it directly — graphology's implementation is fast enough for <5000 nodes.
  const nodeCentrality = betweennessCentrality(graph, {
    getEdgeWeight: "weight",
    normalized: true,
  });

  // Sort nodes by centrality
  const sortedNodes = Object.entries(nodeCentrality)
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);

  const maxNodeScore = sortedNodes.length > 0 ? sortedNodes[0][1] : 1;

  // Top N chokepoint nodes
  const topNodes: ChokepointNode[] = sortedNodes.slice(0, topN).map(([key, score]) => {
    const attrs = graph.getNodeAttributes(key);
    const roadNames = attrs.roadNames instanceof Set ? [...attrs.roadNames] : [];
    return {
      id: key,
      lat: attrs.lat as number,
      lon: attrs.lon as number,
      centralityScore: Math.round(score * 10000) / 10000,
      normalizedScore: Math.round((score / maxNodeScore) * 1000) / 1000,
      connectedRoads: graph.degree(key),
      roadNames,
    };
  });

  // Collect edges connected to top chokepoint nodes
  const topNodeSet = new Set(topNodes.map((n) => n.id));
  const edgeCentralityMap = new Map<string, number>();

  // Approximate edge centrality: average of endpoint node centralities
  graph.forEachEdge((edgeKey, attrs, source, target) => {
    const srcScore = nodeCentrality[source] ?? 0;
    const tgtScore = nodeCentrality[target] ?? 0;
    edgeCentralityMap.set(edgeKey, (srcScore + tgtScore) / 2);
  });

  // Sort edges and take top ones connected to chokepoint nodes
  const sortedEdges = [...edgeCentralityMap.entries()]
    .filter(([edgeKey]) => {
      const [src, tgt] = graph.extremities(edgeKey);
      return topNodeSet.has(src) || topNodeSet.has(tgt);
    })
    .sort((a, b) => b[1] - a[1])
    .slice(0, topN * 3);

  const maxEdgeScore = sortedEdges.length > 0 ? sortedEdges[0][1] : 1;

  const topEdges: ChokepointEdge[] = sortedEdges.map(([edgeKey, score]) => {
    const attrs = graph.getEdgeAttributes(edgeKey);
    const [src, tgt] = graph.extremities(edgeKey);
    const srcAttrs = graph.getNodeAttributes(src);
    const tgtAttrs = graph.getNodeAttributes(tgt);
    return {
      id: edgeKey,
      from: [srcAttrs.lon as number, srcAttrs.lat as number],
      to: [tgtAttrs.lon as number, tgtAttrs.lat as number],
      path: (attrs.path as [number, number][]) ?? [
        [srcAttrs.lon, srcAttrs.lat],
        [tgtAttrs.lon, tgtAttrs.lat],
      ],
      centralityScore: Math.round(score * 10000) / 10000,
      normalizedScore: Math.round((score / maxEdgeScore) * 1000) / 1000,
      roadName: attrs.roadName as string | undefined,
      roadClass: attrs.roadClass as string | undefined,
    };
  });

  // Count connected components (simple BFS)
  const visited = new Set<string>();
  let components = 0;
  graph.forEachNode((node) => {
    if (visited.has(node)) return;
    components++;
    const queue = [node];
    while (queue.length > 0) {
      const current = queue.pop()!;
      if (visited.has(current)) continue;
      visited.add(current);
      graph.forEachNeighbor(current, (neighbor) => {
        if (!visited.has(neighbor)) queue.push(neighbor);
      });
    }
  });

  return {
    nodes: topNodes,
    edges: topEdges,
    graphStats: {
      totalNodes: graph.order,
      totalEdges: graph.size,
      components,
    },
    source: "betweenness-centrality",
    retrievedAt: new Date().toISOString(),
  };
}
