#!/usr/bin/env python3
"""Resolve merge conflicts with per-conflict strategies."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

CONFLICT_RE = re.compile(
    r'<{7} (?:HEAD|ours)\n(.*?)={7}\n(.*?)>{7} (?:main|theirs)\n',
    re.DOTALL,
)


def find_conflicts(text: str) -> list[re.Match]:
    return list(CONFLICT_RE.finditer(text))


def apply_resolutions(path: Path, strategies: list):
    """strategies: list of 'head', 'main', or a custom string for each conflict in order."""
    text = path.read_text(encoding='utf-8')
    conflicts = find_conflicts(text)
    if len(conflicts) != len(strategies):
        print(f'  ERROR: {path.name} has {len(conflicts)} conflicts but {len(strategies)} strategies provided')
        for i, c in enumerate(conflicts):
            print(f'    Conflict {i}: starts at offset {c.start()}, HEAD preview: {c.group(1)[:80]!r}')
        return

    # Resolve from last to first to preserve offsets
    for conflict, strategy in reversed(list(zip(conflicts, strategies))):
        if strategy == 'head':
            replacement = conflict.group(1)
        elif strategy == 'main':
            replacement = conflict.group(2)
        else:
            replacement = strategy
        text = text[:conflict.start()] + replacement + text[conflict.end():]

    path.write_text(text, encoding='utf-8')
    print(f'  Resolved {len(conflicts)} conflict(s) in {path.name}')


def resolve_store():
    apply_resolutions(ROOT / 'frontend' / 'src' / 'store.ts', [
        # Conflict 0: VisibleLayers + interfaces
        (
            "  celltowers: boolean;\n"
            "  terrain3d: boolean;\n"
            "}\n"
            "\n"
            "export interface VisibleSatelliteLayers {\n"
            "  path: boolean;\n"
            "  trajectory: boolean;\n"
            "}\n"
            "\n"
            "export interface VisibleMaritimeLayers {\n"
            "  path: boolean;\n"
            "  trajectory: boolean;\n"
            "}\n"
            "\n"
            "export interface VisibleMapSources {\n"
            "  osmRoads: boolean;\n"
            "  analysisRoads: boolean;\n"
            "  osmBridges: boolean;\n"
            "  analysisBridges: boolean;\n"
        ),
        # Conflict 1: AppState toggles
        (
            "  satelliteLayers: VisibleSatelliteLayers;\n"
            "  toggleSatelliteLayer: (l: keyof VisibleSatelliteLayers) => void;\n"
            "  maritimeLayers: VisibleMaritimeLayers;\n"
            "  toggleMaritimeLayer: (l: keyof VisibleMaritimeLayers) => void;\n"
            "  mapSources: VisibleMapSources;\n"
            "  toggleMapSource: (s: keyof VisibleMapSources) => void;\n"
        ),
        # Conflict 2: Layer defaults (keep HEAD's true + celltowers)
        (
            "    ais: true,\n"
            "    satellites: true,\n"
            "    population: true,\n"
            "    mcoo: true,\n"
            "    digiroad: true,\n"
            "    chokepoints: true,\n"
            "    celltowers: true,\n"
        ),
        # Conflict 3: Store satellite + maritime + mapSources implementation
        (
            "  satelliteLayers: {\n"
            "    path: true,\n"
            "    trajectory: false,\n"
            "  },\n"
            "  toggleSatelliteLayer: (l) =>\n"
            "    set((s) => ({ satelliteLayers: { ...s.satelliteLayers, [l]: !s.satelliteLayers[l] } })),\n"
            "  maritimeLayers: {\n"
            "    path: true,\n"
            "    trajectory: true,\n"
            "  },\n"
            "  toggleMaritimeLayer: (l) =>\n"
            "    set((s) => ({ maritimeLayers: { ...s.maritimeLayers, [l]: !s.maritimeLayers[l] } })),\n"
            "  mapSources: {\n"
            "    osmRoads: false,\n"
            "    analysisRoads: false,\n"
            "    osmBridges: false,\n"
            "    analysisBridges: false,\n"
            "  },\n"
            "  toggleMapSource: (source) =>\n"
            "    set((s) => ({ mapSources: { ...s.mapSources, [source]: !s.mapSources[source] } })),\n"
        ),
    ])


def resolve_styles():
    css_path = ROOT / 'frontend' / 'src' / 'styles.css'
    css_text = css_path.read_text(encoding='utf-8')
    conflicts = find_conflicts(css_text)
    if len(conflicts) != 1:
        print(f'  ERROR: styles.css has {len(conflicts)} conflicts, expected 1')
        return

    head_css = conflicts[0].group(1)
    main_css = conflicts[0].group(2)
    # Extract deck-tooltip styles from HEAD (unique to HEAD)
    deck_tooltip_css = ""
    if ".deck-tooltip" in head_css and ".deck-tooltip" not in main_css:
        idx = head_css.find(".deck-tooltip")
        if idx >= 0:
            deck_tooltip_css = "\n" + head_css[idx:]

    resolved = main_css + deck_tooltip_css
    css_text = css_text[:conflicts[0].start()] + resolved + css_text[conflicts[0].end():]
    css_path.write_text(css_text, encoding='utf-8')
    print('  Resolved 1 conflict in styles.css (main + HEAD deck-tooltip styles)')


def resolve_leftsidebar():
    # Both conflicts: accept main (superset of HEAD with maritime/mapSources)
    apply_resolutions(ROOT / 'frontend' / 'src' / 'components' / 'LeftSidebar.tsx', [
        'main',
        'main',
    ])


def resolve_mapview():
    mapview = ROOT / 'frontend' / 'src' / 'components' / 'MapView.tsx'
    mv_text = mapview.read_text(encoding='utf-8')
    mv_conflicts = find_conflicts(mv_text)
    print(f'  MapView.tsx has {len(mv_conflicts)} conflicts')

    strategies = []
    for i, c in enumerate(mv_conflicts):
        head = c.group(1)
        main = c.group(2)
        print(f'    [{i}] HEAD: {head[:60]!r}...  MAIN: {main[:60]!r}...')

    # Build strategies for each conflict
    strats = [
        # 0: imports - merge both sets of types
        (
            'import type { AisTrackPoint, AisVessel, BBox, CellTower, ChokepointEdge, ChokepointNode, '
            'DigiroadBridge, DigiroadSegment, McooCell, PopulatedPlace, SatellitePosition, RadioType } from "@ipb/shared";\n'
            'import { useStore, REGION_PRESETS, towerKey } from "../store";\n'
        ),
        # 1: hooks - merge both
        (
            '  const satelliteLayers = useStore((s) => s.satelliteLayers);\n'
            '  const maritimeLayers = useStore((s) => s.maritimeLayers);\n'
            '  const mapSources = useStore((s) => s.mapSources);\n'
        ),
        # 2: state - keep both zoom states
        (
            '  const [mcooZoomOk, setMcooZoomOk] = useState(true);\n'
            '  const [clusterZoom, setClusterZoom] = useState(8);\n'
            '  const [mapZoom, setMapZoom] = useState(REGION_PRESETS[region].zoom);\n'
        ),
        # 3: overlay init - HEAD's cell tower tooltips + delegate to mapTooltip
        (
            '    const overlay = new MapboxOverlay({\n'
            '      interleaved: false,\n'
            '      layers: [],\n'
            '      getTooltip: ({ object, layer }: any) => {\n'
            '        if (!object || !layer) return null;\n'
            '        // Cluster tooltip\n'
            '        if (layer.id === "celltower-clusters") {\n'
            '          return {\n'
            '            html: `<div class="deck-tooltip-content">\n'
            '              <div class="deck-tooltip-title">\U0001f4e1 Tower Cluster</div>\n'
            '              <div><b>Towers:</b> ${object.count}</div>\n'
            '              <div><b>Dominant:</b> ${object.dominantRadio}</div>\n'
            '              <div style="color:#93a4c1;font-size:10px;margin-top:4px">Click to zoom in</div>\n'
            '            </div>`,\n'
            '            style: {},\n'
            '          };\n'
            '        }\n'
            '        // Individual tower tooltip (only when zoomed in)\n'
            '        if (layer.id === "celltower-icons") {\n'
            '          if (zoomRef.current < 10) return null;\n'
            '          const t = object as CellTower;\n'
            '          return {\n'
            '            html: `<div class="deck-tooltip-content">\n'
            '              <div class="deck-tooltip-title">\U0001f4e1 Cell Tower</div>\n'
            '              <div><b>Radio:</b> ${t.radio}</div>\n'
            '              <div><b>Range:</b> ${(t.range / 1000).toFixed(1)} km</div>\n'
            '              ${t.operator ? `<div><b>Operator:</b> ${t.operator}</div>` : ""}\n'
            '              ${t.averageSignalStrength != null ? `<div><b>Signal:</b> ${t.averageSignalStrength} dBm</div>` : ""}\n'
            '              <div><b>Samples:</b> ${t.samples}</div>\n'
            '              <div style="color:#93a4c1;font-size:10px;margin-top:4px">MCC:${t.mcc} MNC:${t.mnc} LAC:${t.lac}</div>\n'
            '            </div>`,\n'
            '            style: {},\n'
            '          };\n'
            '        }\n'
            '        return mapTooltip({ object, layer });\n'
            '      },\n'
            '    });\n'
        ),
        # 4: zoom handler - merge cell tower click + both zoom states
        (
            '    // Clear cell tower selection when clicking empty map area\n'
            '    map.on("click", () => {\n'
            '      // If a deck.gl layer handled this click, skip clearing.\n'
            '      if (deckClickedRef.current) {\n'
            '        deckClickedRef.current = false;\n'
            '        return;\n'
            '      }\n'
            '      useStore.getState().clearTowerSelection();\n'
            '    });\n'
            '\n'
            '    map.on("zoom", () => {\n'
            '      const z = map.getZoom();\n'
            '      setMcooZoomOk(z >= 7);\n'
            '      zoomRef.current = z;\n'
            '      setClusterZoom(Math.floor(z));\n'
            '      setMapZoom(z);\n'
            '    });\n'
        ),
        # 5: osmLayers deps array - accept main (multiline with mapSources)
        'main',
        # 6: satellite halo/icon - accept main (better dynamic sizing)
        'main',
        # 7: satLayers deps - accept main (includes mapZoom)
        'main',
        # 9: overlay.setProps - merge (include celltowerLayers)
        (
            '      layers: [...mcooLayer, ...popLayer, ...osmLayers, ...digiroadLayers, ...chokepointLayers, ...celltowerLayers, ...aisLayer, ...satLayers],\n'
        ),
        # 9: satTrackColor + constants - merge (main's colors + HEAD's celltower assets)
        (
            'function satTrackColor(name: string): [number, number, number, number] {\n'
            '  const n = name.toUpperCase();\n'
            '  if (n.includes("COSMOS") || n.includes("LACROSSE")) return [190, 52, 52, 230]; // Military = red\n'
            '  if (n.includes("SENTINEL")) return [48, 132, 68, 230]; // Earth resources = green\n'
            '  if (n.includes("NOAA") || n.includes("METOP")) return [52, 112, 184, 230]; // Weather = blue\n'
            '  if (n.includes("ISS") || n.includes("STATION")) return [181, 128, 34, 230]; // ISS = gold\n'
            '  return [118, 88, 176, 220]; // Other = lavender\n'
            '}\n'
            '\n'
            'const VESSEL_MARKER_COLOR: [number, number, number, number] = [132, 74, 214, 235];\n'
            'const VESSEL_TRACK_MAX_AGE_MS = 12 * 60 * 1000;\n'
            'const VESSEL_TRACK_MAX_POINTS = 18;\n'
            'const VESSEL_PROJECTION_MINUTES = 5;\n'
            'const VESSEL_PROJECTION_STEPS = 9;\n'
            '\n'
            '/** Cluster fill color by dominant radio type. */\n'
            'const RADIO_CLUSTER_COLOR: Record<string, [number, number, number, number]> = {\n'
            '  LTE:   [59, 130, 246, 200],  // blue\n'
            '  NR:    [168, 85, 247, 200],  // purple\n'
            '  UMTS:  [249, 115, 22, 200],  // orange\n'
            '  GSM:   [34, 197, 94, 200],   // green\n'
            '  NBIOT: [20, 184, 166, 200],  // teal\n'
            '  CDMA:  [239, 68, 68, 200],   // red\n'
            '};\n'
            '\n'
            'const CELLTOWER_ICON_ATLAS =\n'
            '  "data:image/svg+xml;utf8," +\n'
            '  encodeURIComponent(\n'
            '    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">\\n'
            '      <g fill="white">\\n'
            '        <rect x="29" y="20" width="6" height="30" rx="2"/>\\n'
            '        <rect x="22" y="30" width="6" height="20" rx="2"/>\\n'
            '        <rect x="36" y="30" width="6" height="20" rx="2"/>\\n'
            '        <path d="M17 14a22 22 0 0 1 6 4" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>\\n'
            '        <path d="M13 10a28 28 0 0 1 8 5" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round"/>\\n'
            '        <path d="M47 14a22 22 0 0 0-6 4" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>\\n'
            '        <path d="M51 10a28 28 0 0 0-8 5" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round"/>\\n'
            '        <circle cx="32" cy="14" r="4"/>\\n'
            '        <rect x="20" y="50" width="24" height="4" rx="2"/>\\n'
            '      </g>\\n'
            '    </svg>`,\n'
            '  );\n'
        ),
        # 10: empty vs SHIP_ICON_ATLAS - accept main
        'main',
        # 11: shortSatelliteName - identical, pick HEAD
        'head',
        # 12: SatelliteTrackSegment - accept main
        'main',
        # 13: buildSatelliteSegments - accept main
        'main',
        # 14: after buildSatelliteSegments - accept main (vessel functions)
        'main',
    ]

    apply_resolutions(mapview, strats)


def main():
    resolve_store()
    resolve_styles()
    resolve_leftsidebar()
    resolve_mapview()
    print('\nDone. Run tsc --noEmit to verify.')


if __name__ == '__main__':
    main()
