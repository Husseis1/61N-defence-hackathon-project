#!/usr/bin/env python3
"""Generate 61N IPB Automation PowerPoint presentation."""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

# ── Colour palette ──────────────────────────────────────────────
BG_DARK    = RGBColor(0x0D, 0x1B, 0x2A)   # Deep navy
BG_MID     = RGBColor(0x1B, 0x2A, 0x41)   # Slightly lighter navy
ACCENT     = RGBColor(0x00, 0xC2, 0xFF)   # Cyan accent
ACCENT2    = RGBColor(0x00, 0xFF, 0x87)   # Green accent
ACCENT3    = RGBColor(0xFF, 0x6B, 0x35)   # Orange accent
WHITE      = RGBColor(0xFF, 0xFF, 0xFF)
LIGHT_GRAY = RGBColor(0xB0, 0xC4, 0xDE)
DIM_GRAY   = RGBColor(0x6C, 0x75, 0x7D)
SUCCESS    = RGBColor(0x28, 0xA7, 0x45)
WARNING    = RGBColor(0xFD, 0x7E, 0x14)
DANGER     = RGBColor(0xDC, 0x35, 0x45)

prs = Presentation()
prs.slide_width  = Inches(13.333)
prs.slide_height = Inches(7.5)
W = prs.slide_width
H = prs.slide_height


# ── Helper functions ─────────────────────────────────────────────

def add_bg(slide, color=BG_DARK):
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = color


def add_shape_bg(slide, left, top, width, height, color, alpha=None):
    shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()
    if alpha is not None:
        shape.fill.fore_color.brightness = 0
    return shape


def add_text_box(slide, left, top, width, height, text, font_size=18,
                 color=WHITE, bold=False, align=PP_ALIGN.LEFT, font_name="Segoe UI"):
    txBox = slide.shapes.add_textbox(left, top, width, height)
    tf = txBox.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.text = text
    p.font.size = Pt(font_size)
    p.font.color.rgb = color
    p.font.bold = bold
    p.font.name = font_name
    p.alignment = align
    return txBox


def add_bullet_list(slide, left, top, width, height, items, font_size=16,
                    color=LIGHT_GRAY, bullet_color=ACCENT, spacing=Pt(6)):
    txBox = slide.shapes.add_textbox(left, top, width, height)
    tf = txBox.text_frame
    tf.word_wrap = True
    for i, item in enumerate(items):
        if i == 0:
            p = tf.paragraphs[0]
        else:
            p = tf.add_paragraph()
        p.space_after = spacing

        # Bullet marker
        run_b = p.add_run()
        run_b.text = "▸ "
        run_b.font.size = Pt(font_size)
        run_b.font.color.rgb = bullet_color
        run_b.font.name = "Segoe UI"

        # Text
        if isinstance(item, tuple):
            run_bold = p.add_run()
            run_bold.text = item[0]
            run_bold.font.size = Pt(font_size)
            run_bold.font.color.rgb = ACCENT
            run_bold.font.bold = True
            run_bold.font.name = "Segoe UI"
            run_t = p.add_run()
            run_t.text = " — " + item[1]
            run_t.font.size = Pt(font_size)
            run_t.font.color.rgb = color
            run_t.font.name = "Segoe UI"
        else:
            run_t = p.add_run()
            run_t.text = item
            run_t.font.size = Pt(font_size)
            run_t.font.color.rgb = color
            run_t.font.name = "Segoe UI"
    return txBox


def add_card(slide, left, top, width, height, title, body_items,
             accent=ACCENT, bg=BG_MID, title_size=18, body_size=14):
    """Add a rounded-corner card with title and bullet items."""
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = bg
    shape.line.color.rgb = accent
    shape.line.width = Pt(1.5)
    shape.adjustments[0] = 0.05  # corner radius

    # Accent bar at top
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, Inches(0.06))
    bar.fill.solid()
    bar.fill.fore_color.rgb = accent
    bar.line.fill.background()

    # Title
    add_text_box(slide, left + Inches(0.2), top + Inches(0.12), width - Inches(0.4), Inches(0.4),
                 title, font_size=title_size, color=accent, bold=True)

    # Body bullets
    add_bullet_list(slide, left + Inches(0.2), top + Inches(0.55), width - Inches(0.4),
                    height - Inches(0.7), body_items, font_size=body_size, color=LIGHT_GRAY,
                    bullet_color=accent, spacing=Pt(4))


def add_badge(slide, left, top, text, color=ACCENT, font_size=11):
    """Small status badge."""
    w = Inches(len(text) * 0.09 + 0.3)
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, w, Inches(0.32))
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()
    shape.adjustments[0] = 0.3
    tf = shape.text_frame
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = text
    run.font.size = Pt(font_size)
    run.font.color.rgb = BG_DARK
    run.font.bold = True
    run.font.name = "Segoe UI"
    return w


def add_section_divider(slide, number, title, subtitle=""):
    add_bg(slide, BG_DARK)
    # Large number
    add_text_box(slide, Inches(0.8), Inches(1.5), Inches(3), Inches(3),
                 f"{number:02d}", font_size=120, color=RGBColor(0x1B, 0x2A, 0x41),
                 bold=True, font_name="Segoe UI")
    # Accent line
    line = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,
                                   Inches(0.8), Inches(3.5), Inches(4), Inches(0.06))
    line.fill.solid()
    line.fill.fore_color.rgb = ACCENT
    line.line.fill.background()
    # Title
    add_text_box(slide, Inches(0.8), Inches(3.7), Inches(11), Inches(1.2),
                 title, font_size=44, color=WHITE, bold=True)
    if subtitle:
        add_text_box(slide, Inches(0.8), Inches(4.8), Inches(11), Inches(0.8),
                     subtitle, font_size=22, color=LIGHT_GRAY)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 1 — Title
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank
add_bg(slide, BG_DARK)

# Decorative accent strip at top
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

# Title block
add_text_box(slide, Inches(0.8), Inches(1.8), Inches(11), Inches(1.2),
             "Automated Intelligence Preparation\nof the Battlefield",
             font_size=48, color=WHITE, bold=True)

# Accent line
line = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,
                               Inches(0.8), Inches(3.4), Inches(3), Inches(0.06))
line.fill.solid()
line.fill.fore_color.rgb = ACCENT
line.line.fill.background()

add_text_box(slide, Inches(0.8), Inches(3.7), Inches(10), Inches(0.6),
             "Open-Source Situational Awareness at Machine Speed",
             font_size=26, color=ACCENT)

add_text_box(slide, Inches(0.8), Inches(4.7), Inches(10), Inches(0.5),
             "61N Defence Hackathon  ·  Junction 2025",
             font_size=20, color=LIGHT_GRAY)

# Badge row
x = Inches(0.8)
for badge_text in ["IPB Automation", "13 Data Sources", "Real-Time", "Any Region Worldwide"]:
    w = add_badge(slide, x, Inches(5.5), badge_text, ACCENT)
    x += w + Inches(0.15)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 2 — The Problem
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "The Problem", font_size=40, color=WHITE, bold=True)

# Problem cards
problems = [
    ("2–4 Weeks", "Current manual IPB process\ntakes weeks to complete"),
    ("Inconsistent", "Results vary by analyst,\narea, and available resources"),
    ("Outdated", "Data is stale by the time\nanalysis is complete"),
    ("Resource-Heavy", "Analysts focus on data collection\ninstead of analysis & evaluation"),
]

for i, (title, desc) in enumerate(problems):
    x = Inches(0.6 + i * 3.1)
    y = Inches(1.8)
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, Inches(2.8), Inches(2.2))
    card.fill.solid()
    card.fill.fore_color.rgb = BG_MID
    card.line.color.rgb = DANGER
    card.line.width = Pt(1.5)
    card.adjustments[0] = 0.08

    add_text_box(slide, x + Inches(0.2), y + Inches(0.3), Inches(2.4), Inches(0.6),
                 title, font_size=28, color=DANGER, bold=True, align=PP_ALIGN.CENTER)
    add_text_box(slide, x + Inches(0.2), y + Inches(1.0), Inches(2.4), Inches(1.0),
                 desc, font_size=16, color=LIGHT_GRAY, align=PP_ALIGN.CENTER)

# Arrow and solution teaser
add_text_box(slide, Inches(0.8), Inches(4.6), Inches(11.5), Inches(0.5),
             "▼", font_size=32, color=ACCENT, align=PP_ALIGN.CENTER)

sol_card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                   Inches(2), Inches(5.2), Inches(9.3), Inches(1.5))
sol_card.fill.solid()
sol_card.fill.fore_color.rgb = BG_MID
sol_card.line.color.rgb = SUCCESS
sol_card.line.width = Pt(2)
sol_card.adjustments[0] = 0.08

add_text_box(slide, Inches(2.3), Inches(5.3), Inches(8.7), Inches(0.5),
             "Our Solution: Automated IPB in Minutes, Not Weeks",
             font_size=24, color=SUCCESS, bold=True, align=PP_ALIGN.CENTER)
add_text_box(slide, Inches(2.3), Inches(5.9), Inches(8.7), Inches(0.6),
             "Define an Area of Operations → Automatically retrieve, process, and visualize\n"
             "all operationally relevant open-source data in a unified interactive dashboard",
             font_size=16, color=LIGHT_GRAY, align=PP_ALIGN.CENTER)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 3 — Architecture Overview
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "System Architecture", font_size=40, color=WHITE, bold=True)

# Three tier boxes
tiers = [
    ("Frontend — React + MapLibre + deck.gl", ACCENT,
     ["MapLibre GL v4 interactive map", "deck.gl geospatial layers (9 layer types)",
      "Zustand state management", "Region presets + custom AO drawing",
      "3D terrain visualization", "Real-time layer toggles"]),
    ("Backend — Node.js + Hono API", ACCENT2,
     ["13 REST endpoints for data layers", "Intelligent caching (TTL per layer)",
      "Fallback chains (primary → secondary sources)", "Graph analysis (chokepoints)",
      "Viewshed ray-casting engine", "Source transparency tracking"]),
    ("Data Sources — 10+ Open APIs", ACCENT3,
     ["OpenStreetMap · Open-Meteo · FMI", "MML Finland · StatFi · Digiroad",
      "OpenCelliD · N2YO · AISStream", "OpenTopoData · WorldPop · SunCalc",
      "Extensible to any region worldwide"]),
]

for i, (title, color, items) in enumerate(tiers):
    x = Inches(0.5 + i * 4.2)
    add_card(slide, x, Inches(1.6), Inches(3.9), Inches(4.8),
             title, items, accent=color, title_size=16, body_size=14)

# Connection arrows between tiers
for i in range(2):
    x = Inches(4.4 + i * 4.2)
    arrow = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, x, Inches(3.8), Inches(0.35), Inches(0.25))
    arrow.fill.solid()
    arrow.fill.fore_color.rgb = DIM_GRAY
    arrow.line.fill.background()
    arrow.rotation = 180.0 if i == 1 else 0.0


# ═══════════════════════════════════════════════════════════════════
# SLIDE 4 — IPB 4-Step Process
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "IPB 4-Step Process → Automated", font_size=40, color=WHITE, bold=True)

steps = [
    ("STEP 1", "Define the\nOperational Environment",
     "15 region presets + custom polygon drawing\nAutomatic AOI buffer extension\nBounding box → triggers all data fetches",
     ACCENT),
    ("STEP 2", "Describe Environmental\nEffects on Operations",
     "MCOO terrain analysis (GO/SLOW/NO-GO)\nWeather impact flagging (drone/ISR thresholds)\nViewshed line-of-sight computation\nOAKOC framework automated",
     ACCENT2),
    ("STEP 3", "Evaluate the\nThreat",
     "AIS maritime vessel tracking\nSatellite overpass schedules\nCell tower coverage mapping\nInfrastructure vulnerability assessment",
     ACCENT3),
    ("STEP 4", "Determine\nCourses of Action",
     "Chokepoint identification (graph centrality)\nMission planning chat interface\nRoute analysis with bridge capacities\nInteractive decision support",
     RGBColor(0xAB, 0x47, 0xBC)),
]

for i, (step_num, title, desc, color) in enumerate(steps):
    x = Inches(0.4 + i * 3.2)
    y = Inches(1.5)

    # Step number circle
    circle = slide.shapes.add_shape(MSO_SHAPE.OVAL, x + Inches(0.9), y, Inches(0.9), Inches(0.9))
    circle.fill.solid()
    circle.fill.fore_color.rgb = color
    circle.line.fill.background()
    tf = circle.text_frame
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = step_num[-1]
    run.font.size = Pt(32)
    run.font.color.rgb = BG_DARK
    run.font.bold = True

    # Card
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                   x, y + Inches(1.1), Inches(3), Inches(4.3))
    card.fill.solid()
    card.fill.fore_color.rgb = BG_MID
    card.line.color.rgb = color
    card.line.width = Pt(1.5)
    card.adjustments[0] = 0.06

    add_text_box(slide, x + Inches(0.15), y + Inches(1.2), Inches(2.7), Inches(0.7),
                 title, font_size=18, color=color, bold=True, align=PP_ALIGN.CENTER)

    # Desc lines
    lines = desc.split("\n")
    desc_box = slide.shapes.add_textbox(x + Inches(0.15), y + Inches(2.0),
                                         Inches(2.7), Inches(3.2))
    dtf = desc_box.text_frame
    dtf.word_wrap = True
    for j, line in enumerate(lines):
        if j == 0:
            p = dtf.paragraphs[0]
        else:
            p = dtf.add_paragraph()
        p.space_after = Pt(4)
        rb = p.add_run()
        rb.text = "✓ "
        rb.font.size = Pt(13)
        rb.font.color.rgb = color
        rb.font.name = "Segoe UI"
        rt = p.add_run()
        rt.text = line
        rt.font.size = Pt(13)
        rt.font.color.rgb = LIGHT_GRAY
        rt.font.name = "Segoe UI"


# ═══════════════════════════════════════════════════════════════════
# SLIDE 5 — Data Sources
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Data Sources Integrated", font_size=40, color=WHITE, bold=True)
add_text_box(slide, Inches(0.8), Inches(1.0), Inches(11), Inches(0.5),
             "13 endpoints pulling from 10+ open-source APIs with intelligent fallback chains",
             font_size=18, color=LIGHT_GRAY)

sources = [
    ("OpenStreetMap", "Terrain, infrastructure,\nland use, waterways", "Overpass API", ACCENT),
    ("Open-Meteo", "Weather forecasts\n5-day hourly", "REST API", ACCENT),
    ("FMI Finland", "Authoritative Finnish\nweather data", "WFS XML", ACCENT),
    ("MML / Digiroad", "Road network, bridges,\ntunnels (Finland)", "WFS/REST", ACCENT2),
    ("OpenTopoData", "Elevation data\nEU-DEM 25m", "REST API", ACCENT2),
    ("StatFi", "Population demographics\nmunicipality level", "PxWeb API", ACCENT2),
    ("OpenCelliD", "Cell tower locations\n2G/3G/4G/5G", "Bulk CSV", ACCENT3),
    ("N2YO", "Satellite tracking\n10 satellites", "REST API", ACCENT3),
    ("AISStream", "Maritime vessel\npositions (real-time)", "WebSocket", ACCENT3),
    ("SunCalc", "Light conditions\nsunrise/sunset/moon", "JS Library", RGBColor(0xAB, 0x47, 0xBC)),
    ("WorldPop", "Population density\n100m raster", "REST API", RGBColor(0xAB, 0x47, 0xBC)),
    ("OpenFreeMap", "Base map tiles\nfor visualization", "Tile Server", RGBColor(0xAB, 0x47, 0xBC)),
]

cols = 4
rows = 3
card_w = Inches(2.9)
card_h = Inches(1.5)
x_start = Inches(0.5)
y_start = Inches(1.7)

for idx, (name, desc, api_type, color) in enumerate(sources):
    col = idx % cols
    row = idx // cols
    x = x_start + col * (card_w + Inches(0.2))
    y = y_start + row * (card_h + Inches(0.2))

    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, card_w, card_h)
    card.fill.solid()
    card.fill.fore_color.rgb = BG_MID
    card.line.color.rgb = color
    card.line.width = Pt(1)
    card.adjustments[0] = 0.08

    # Accent dot
    dot = slide.shapes.add_shape(MSO_SHAPE.OVAL, x + Inches(0.15), y + Inches(0.2),
                                  Inches(0.15), Inches(0.15))
    dot.fill.solid()
    dot.fill.fore_color.rgb = color
    dot.line.fill.background()

    add_text_box(slide, x + Inches(0.4), y + Inches(0.1), Inches(2.3), Inches(0.35),
                 name, font_size=15, color=WHITE, bold=True)
    add_text_box(slide, x + Inches(0.15), y + Inches(0.5), Inches(2.6), Inches(0.7),
                 desc, font_size=12, color=LIGHT_GRAY)
    add_badge(slide, x + Inches(0.15), y + Inches(1.1), api_type, color=color, font_size=9)

# Fallback note
add_text_box(slide, Inches(0.8), Inches(6.8), Inches(11), Inches(0.5),
             "✦ Intelligent fallback chains: Elevation (Open-Meteo → OpenTopo → Open Elevation) · "
             "Population (StatFi → WorldPop) · Roads (MML → OSM)",
             font_size=14, color=DIM_GRAY)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 6 — Terrain Analysis (OAKOC)
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Terrain Analysis — OAKOC Framework", font_size=40, color=WHITE, bold=True)

oakoc = [
    ("O", "Observation &\nFields of Fire",
     ["Viewshed ray-casting engine", "Observer height configurable",
      "Earth curvature correction", "Elevation grid intervisibility"],
     ACCENT),
    ("A", "Avenues of\nApproach",
     ["Road network (MML + OSM)", "Bridge load capacities",
      "Cross-country mobility from MCOO", "Railway infrastructure"],
     ACCENT2),
    ("K", "Key\nTerrain",
     ["Chokepoint identification", "Graph betweenness centrality",
      "Bridge & tunnel criticality", "High-ground detection"],
     ACCENT3),
    ("O", "Obstacles",
     ["MCOO: GO / SLOW / NO-GO cells", "Slope analysis (>20° = NO-GO)",
      "Wetland/water/forest classification", "EU-DEM 25m resolution"],
     WARNING),
    ("C", "Cover &\nConcealment",
     ["Forest density mapping", "Building density (urban areas)",
      "Land-use classification", "Terrain masking from viewshed"],
     RGBColor(0xAB, 0x47, 0xBC)),
]

for i, (letter, title, items, color) in enumerate(oakoc):
    x = Inches(0.3 + i * 2.55)
    y = Inches(1.5)

    # Letter circle
    circle = slide.shapes.add_shape(MSO_SHAPE.OVAL, x + Inches(0.75), y, Inches(0.7), Inches(0.7))
    circle.fill.solid()
    circle.fill.fore_color.rgb = color
    circle.line.fill.background()
    tf = circle.text_frame
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = letter
    run.font.size = Pt(28)
    run.font.color.rgb = BG_DARK
    run.font.bold = True

    # Card
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                   x, y + Inches(0.85), Inches(2.35), Inches(4.5))
    card.fill.solid()
    card.fill.fore_color.rgb = BG_MID
    card.line.color.rgb = color
    card.line.width = Pt(1)
    card.adjustments[0] = 0.06

    add_text_box(slide, x + Inches(0.1), y + Inches(0.95), Inches(2.15), Inches(0.6),
                 title, font_size=15, color=color, bold=True, align=PP_ALIGN.CENTER)

    add_bullet_list(slide, x + Inches(0.1), y + Inches(1.65), Inches(2.15), Inches(3.5),
                    items, font_size=12, color=LIGHT_GRAY, bullet_color=color, spacing=Pt(4))

# MCOO callout
mcoo_box = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                    Inches(0.5), Inches(6.7), Inches(12.3), Inches(0.6))
mcoo_box.fill.solid()
mcoo_box.fill.fore_color.rgb = BG_MID
mcoo_box.line.color.rgb = SUCCESS
mcoo_box.line.width = Pt(2)
mcoo_box.adjustments[0] = 0.15
add_text_box(slide, Inches(0.8), Inches(6.72), Inches(11.8), Inches(0.5),
             "▸ Primary Output: Modified Combined Obstacle Overlay (MCOO) — "
             "automated GO/SLOW/NO-GO terrain classification using slope + land cover",
             font_size=15, color=SUCCESS, bold=True)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 7 — Weather Intelligence
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Weather & Light Intelligence", font_size=40, color=WHITE, bold=True)

# Left: Weather data
add_card(slide, Inches(0.5), Inches(1.5), Inches(5.8), Inches(3.0),
         "5-Day Hourly Weather Forecast", [
             ("Temperature", "Current + forecast, cold injury risk flagging"),
             ("Wind", "Speed, gusts, direction — drone operability thresholds"),
             ("Precipitation", "Rain/snow — mobility degradation assessment"),
             ("Visibility", "ISR effectiveness, direct fire conditions"),
             ("Cloud Cover", "Satellite imaging window assessment"),
             ("Humidity", "Personnel endurance, equipment impact"),
         ], accent=ACCENT, title_size=18, body_size=13)

# Right: Operational impact
add_card(slide, Inches(6.7), Inches(1.5), Inches(6.1), Inches(3.0),
         "Automatic Operational Impact Flags", [
             ("🚁 Wind > threshold", "Drone/aviation operations affected"),
             ("👁 Visibility < 1km", "ISR and direct fire degraded"),
             ("🌡 Temp < -20°C", "Cold weather injury risk HIGH"),
             ("🌧 Heavy precipitation", "Cross-country mobility reduced"),
             ("☁ Cloud > 80%", "Satellite imaging windows blocked"),
             ("❄ Frozen ground", "Enhanced cross-country mobility"),
         ], accent=WARNING, title_size=18, body_size=13)

# Bottom: Light conditions
add_card(slide, Inches(0.5), Inches(4.8), Inches(12.3), Inches(2.2),
         "Light & Illumination Table — 14-Day Forecast", [
             ("Sunrise / Sunset / Civil Twilight (BMCT/EECT)", "Critical for night operations planning"),
             ("Moon Phase & Illumination", "Affects night vision goggle effectiveness and covert movement"),
             ("Seasonal Daylight Extremes", "Polar night / midnight sun considerations for Finnish Lapland"),
             ("Data Sources", "SunCalc astronomical computation + FMI Harmonie weather model + Open-Meteo global forecast"),
         ], accent=ACCENT2, title_size=18, body_size=13)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 8 — Infrastructure & Logistics
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Infrastructure & Logistics", font_size=40, color=WHITE, bold=True)

# Cards grid
infra_cards = [
    ("Road Network", [
        "MML authoritative Finnish data + OSM worldwide",
        "Road classes: motorway → forest road",
        "Bridge load capacity & dimensions",
        "Tunnel height/width/weight limits",
        "Railway segments and stations",
    ], ACCENT, Inches(0.4), Inches(1.5)),
    ("Chokepoints", [
        "Betweenness centrality algorithm",
        "Critical intersections auto-detected",
        "Bottleneck ranking by flow impact",
        "Bridge & tunnel vulnerability scoring",
        "Logistics route risk assessment",
    ], ACCENT3, Inches(4.6), Inches(1.5)),
    ("Critical Facilities", [
        "🏥 Hospitals & medical facilities",
        "⛽ Fuel depots & supply points",
        "⚡ Power plants & grid nodes",
        "💧 Water supply infrastructure",
        "🛫 Airports & aerodromes",
        "📡 Communication towers",
        "🏛 Military installations",
    ], ACCENT2, Inches(8.8), Inches(1.5)),
    ("Telecom Coverage", [
        "OpenCelliD: 2G / 3G / 4G / 5G towers",
        "Operators: Elisa, DNA, Telia (Finland)",
        "Coverage radius & signal strength",
        "Clustered visualization at zoom levels",
        "Communication dead-zone identification",
    ], RGBColor(0xAB, 0x47, 0xBC), Inches(0.4), Inches(4.6)),
    ("Source Transparency", [
        "Real-time API status monitoring",
        "Success / Failure / Fallback indicators",
        "Data freshness timestamps",
        "Explainable analysis for decision-makers",
        "Which sources available vs. unavailable",
    ], DIM_GRAY, Inches(4.6), Inches(4.6)),
]

for title, items, color, x, y in infra_cards:
    add_card(slide, x, y, Inches(3.9), Inches(2.8),
             title, items, accent=color, title_size=16, body_size=12)

# Finland note
add_text_box(slide, Inches(8.8), Inches(4.7), Inches(4.0), Inches(1.2),
             "Finland-specific:\nMML + Digiroad authoritative data\nwith worldwide OSM fallback",
             font_size=15, color=LIGHT_GRAY, align=PP_ALIGN.CENTER)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 9 — Population & Civil Considerations
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Population & Civil Considerations", font_size=40, color=WHITE, bold=True)

add_text_box(slide, Inches(0.8), Inches(1.1), Inches(11), Inches(0.5),
             "ASCOPE Framework — Areas, Structures, Capabilities, Organizations, People, Events",
             font_size=20, color=ACCENT)

# Left column
add_card(slide, Inches(0.5), Inches(1.8), Inches(5.8), Inches(3.0),
         "Population Data Sources", [
             ("StatFi", "Municipality-level population (Finland authoritative)"),
             ("WorldPop", "100m raster population density (worldwide)"),
             ("OSM Places", "Named settlements: city / town / village / hamlet"),
             ("Aggregation", "Urban vs. rural distribution automatically classified"),
         ], accent=ACCENT, title_size=18, body_size=14)

# Right column
add_card(slide, Inches(6.7), Inches(1.8), Inches(6.1), Inches(3.0),
         "Civil Infrastructure (ASCOPE Mapping)", [
             ("Areas", "Administrative boundaries, land-use zones"),
             ("Structures", "Bridges, hospitals, power plants, airports, comm towers"),
             ("Capabilities", "Medical capacity, transport network, utilities"),
             ("People", "Population density, settlement distribution, demographics"),
         ], accent=ACCENT2, title_size=18, body_size=14)

# Bottom
add_card(slide, Inches(0.5), Inches(5.1), Inches(12.3), Inches(2.0),
         "Operational Questions Answered", [
             "What are the non-military components in the area, in quantity and quality?",
             "Where are civilians present and in what capacity?",
             "What medical and logistics support infrastructure exists?",
             "What administrative boundaries and key institutions are present?",
         ], accent=ACCENT3, title_size=18, body_size=14)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 10 — Space & Maritime Intelligence
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Space & Maritime Intelligence", font_size=40, color=WHITE, bold=True)

# Satellite
add_card(slide, Inches(0.5), Inches(1.5), Inches(6.0), Inches(5.2),
         "Satellite Overpass Schedules (N2YO)", [
             "10 tracked satellites including:",
             ("ISS", "International Space Station"),
             ("Sentinel-2B / 3B", "ESA Earth observation"),
             ("NOAA 19 / MetOp-A", "Weather satellites"),
             ("COSMOS series", "Military reconnaissance satellites"),
             "",
             "Data provided per pass:",
             "Azimuth, elevation, duration of radio passes",
             "Ground track positions from TLE propagation",
             "Observation window scheduling",
             "Cloud cover cross-reference for imaging viability",
         ], accent=ACCENT, title_size=18, body_size=13)

# Maritime
add_card(slide, Inches(6.8), Inches(1.5), Inches(6.0), Inches(5.2),
         "Maritime Vessel Tracking (AIS)", [
             "Real-time AIS vessel positions via WebSocket",
             "",
             "Data per vessel:",
             ("MMSI", "Unique vessel identifier"),
             ("Position", "Latitude, longitude (real-time)"),
             ("Kinematics", "Speed, course, heading"),
             ("History", "15-minute track visualization"),
             "",
             "Operational value:",
             "Archipelago Sea traffic monitoring",
             "Maritime chokepoint awareness",
             "Vessel movement pattern analysis",
             "15-second polling with server-side proxy",
         ], accent=ACCENT2, title_size=18, body_size=13)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 11 — Interactive Visualization
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Interactive Map Dashboard", font_size=40, color=WHITE, bold=True)

# Main feature description
add_text_box(slide, Inches(0.8), Inches(1.1), Inches(11), Inches(0.5),
             "All IPB layers unified in a single interactive visualization — toggleable, zoomable, 3D-capable",
             font_size=18, color=LIGHT_GRAY)

# Layer categories
layer_cats = [
    ("Map Layers", [
        "MCOO terrain (GO/SLOW/NO-GO)",
        "Road network & bridges",
        "Land use classification",
        "Waterways & water bodies",
        "Cell tower coverage",
        "Population density",
    ], ACCENT),
    ("Live Data", [
        "AIS vessel positions",
        "Satellite ground tracks",
        "Weather conditions",
        "Light/illumination status",
        "Source status indicators",
    ], ACCENT2),
    ("Analysis Tools", [
        "Viewshed / line-of-sight",
        "Chokepoint identification",
        "Custom AO polygon drawing",
        "3D terrain visualization",
        "Layer opacity controls",
    ], ACCENT3),
    ("Statistics Panels", [
        "Weather effects matrix",
        "MCOO mobility breakdown",
        "Terrain effects summary",
        "Infrastructure inventory",
        "Population demographics",
        "Satellite windows",
        "Data source status",
    ], RGBColor(0xAB, 0x47, 0xBC)),
]

for i, (title, items, color) in enumerate(layer_cats):
    x = Inches(0.3 + i * 3.2)
    add_card(slide, x, Inches(1.8), Inches(3.0), Inches(4.0),
             title, items, accent=color, title_size=16, body_size=13)

# Tech stack bar
tech_bar = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                    Inches(0.5), Inches(6.2), Inches(12.3), Inches(0.9))
tech_bar.fill.solid()
tech_bar.fill.fore_color.rgb = BG_MID
tech_bar.line.color.rgb = DIM_GRAY
tech_bar.line.width = Pt(1)
tech_bar.adjustments[0] = 0.15

add_text_box(slide, Inches(0.8), Inches(6.3), Inches(11.8), Inches(0.7),
             "Tech: MapLibre GL v4  ·  deck.gl v9 (9 layer types)  ·  "
             "Mapbox Draw  ·  Turf.js  ·  Supercluster  ·  3D Raster DEM Terrain",
             font_size=15, color=DIM_GRAY, align=PP_ALIGN.CENTER)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 12 — Generalization
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Generalization — Any Region Worldwide", font_size=40, color=WHITE, bold=True)

# Two columns
add_card(slide, Inches(0.5), Inches(1.5), Inches(6.0), Inches(3.2),
         "15 Pre-configured Regions", [
             "🇫🇮  Archipelago Sea, North Karelia, Lapland (challenge areas)",
             "🇫🇮  Helsinki, Åland Islands, Oulu",
             "🇪🇪  Tallinn, Tartu, Narva",
             "🇸🇪  Stockholm, Gotland, Luleå",
             "🇷🇺  St. Petersburg, Kaliningrad, Murmansk",
             "",
             "Custom AO: draw any polygon on the map",
         ], accent=ACCENT, title_size=18, body_size=13)

add_card(slide, Inches(6.8), Inches(1.5), Inches(6.0), Inches(3.2),
         "Worldwide Fallback Architecture", [
             ("Elevation", "Open-Meteo → OpenTopo → Open Elevation"),
             ("Roads", "MML (Finland) → OSM (worldwide)"),
             ("Population", "StatFi (Finland) → WorldPop (global)"),
             ("Weather", "FMI (Finland) → Open-Meteo (global)"),
             ("Infrastructure", "OSM: available globally"),
             ("Satellites / AIS", "Global coverage by design"),
         ], accent=ACCENT2, title_size=18, body_size=13)

# Bottom callout
callout = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE,
                                   Inches(0.5), Inches(5.0), Inches(12.3), Inches(2.0))
callout.fill.solid()
callout.fill.fore_color.rgb = BG_MID
callout.line.color.rgb = SUCCESS
callout.line.width = Pt(2)
callout.adjustments[0] = 0.06

add_text_box(slide, Inches(0.8), Inches(5.1), Inches(11.8), Inches(0.5),
             "Source Transparency: The UI Shows What's Available", font_size=22, color=SUCCESS, bold=True)
add_text_box(slide, Inches(0.8), Inches(5.7), Inches(11.8), Inches(1.0),
             "When applied to a new region, the system automatically reports which data sources "
             "succeeded, which failed, and which required fallbacks — making the analysis "
             "explainable and transparent for analysts and decision-makers. "
             "This directly addresses the challenge requirement for source transparency.",
             font_size=16, color=LIGHT_GRAY)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 13 — Mission Planning
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Mission Planning Interface", font_size=40, color=WHITE, bold=True)

# Chat interface description
add_card(slide, Inches(0.5), Inches(1.5), Inches(6.0), Inches(5.0),
         "Interactive Mission Brief Collector", [
             "Conversational interface guiding planners through:",
             "",
             ("1. Objective", "What is the mission goal?"),
             ("2. End State", "What does success look like?"),
             ("3. Forces", "What units/assets are available?"),
             ("4. Constraints", "Rules of engagement, boundaries"),
             ("5. Timeline", "When must objectives be achieved?"),
             "",
             "Server-Sent Events (SSE) for real-time streaming",
             "Status updates during plan synthesis",
             "Generated Course of Action (COA) with risks",
         ], accent=ACCENT, title_size=18, body_size=13)

# Map integration
add_card(slide, Inches(6.8), Inches(1.5), Inches(6.0), Inches(5.0),
         "Map-Integrated Actions", [
             "Mission planning outputs directly on the map:",
             "",
             "Route planning with terrain awareness",
             "Named Areas of Interest (NAI) markers",
             "Phase lines and boundaries",
             "Decision points based on terrain analysis",
             "",
             "Connects IPB data to operational planning:",
             "Terrain → mobility corridors",
             "Weather → timing windows",
             "Infrastructure → logistics routes",
             "Chokepoints → decision points",
         ], accent=ACCENT2, title_size=18, body_size=13)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 14 — Judging Criteria
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Judging Criteria — How We Deliver", font_size=40, color=WHITE, bold=True)

criteria = [
    ("Uniqueness (25%)", ACCENT, [
        "Doctrine-informed automation (OAKOC + ASCOPE frameworks)",
        "Graph-theory chokepoint detection (betweenness centrality)",
        "Viewshed ray-casting with earth curvature correction",
        "Automatic operational impact flagging (not just data display)",
        "Mission planning conversation → map actions pipeline",
    ]),
    ("Visualization (25%)", ACCENT2, [
        "Interactive MapLibre + deck.gl map with 9 geospatial layer types",
        "3D terrain visualization with raster DEM",
        "Comprehensive statistics panels (9 accordion sections)",
        "Real-time AIS vessel tracking with trajectory history",
        "Layer toggles with sub-layer granularity",
    ]),
    ("Generalization (25%)", ACCENT3, [
        "15 region presets across 4 countries + custom polygon AO",
        "Worldwide fallback chains for every data category",
        "Source transparency dashboard shows data availability",
        "Architecture: add a region = add coordinates (no code change)",
        "OSM + Open-Meteo ensure global baseline coverage",
    ]),
    ("Data Sources (25%)", RGBColor(0xAB, 0x47, 0xBC), [
        "10+ open-source APIs integrated across 13 endpoints",
        "Authoritative Finland data (MML, FMI, StatFi, Digiroad)",
        "Real-time feeds: AIS maritime + N2YO satellite",
        "Derived insights: MCOO, chokepoints, viewshed, weather impact",
        "Intelligent caching with TTL per data freshness requirements",
    ]),
]

for i, (title, color, items) in enumerate(criteria):
    x = Inches(0.3 + (i % 2) * 6.5)
    y = Inches(1.4 + (i // 2) * 2.9)
    add_card(slide, x, y, Inches(6.2), Inches(2.6),
             title, items, accent=color, title_size=18, body_size=13)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 15 — Finnish Target Areas
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(0.4), Inches(11), Inches(0.8),
             "Challenge Target Areas — Finland", font_size=40, color=WHITE, bold=True)

areas = [
    ("1. Archipelago Sea", ACCENT, [
        "Littoral environment analysis",
        "Island-to-island lines of sight",
        "Maritime chokepoints between islands",
        "AIS vessel traffic monitoring",
        "Port capacities & amphibious approaches",
        "Sea state effects on movement",
    ]),
    ("2. North Karelia", ACCENT2, [
        "Dense forest — dominant concealment factor",
        "Limited road network → predictable corridors",
        "River crossings as critical chokepoints",
        "Cross-country mobility analysis",
        "Bridge load capacity assessment",
        "Eastern border proximity considerations",
    ]),
    ("3. Lapland (Käsivarren)", ACCENT3, [
        "Seasonal daylight extremes (polar night/midnight sun)",
        "Frozen ground: enhanced winter mobility",
        "Extremely limited road networks",
        "Arctic weather impact (cold injury thresholds)",
        "Mountain/fell terrain obstacles",
        "Remote area communication challenges",
    ]),
]

for i, (title, color, items) in enumerate(areas):
    x = Inches(0.4 + i * 4.2)
    add_card(slide, x, Inches(1.5), Inches(4.0), Inches(5.2),
             title, items, accent=color, title_size=20, body_size=14)


# ═══════════════════════════════════════════════════════════════════
# SLIDE 16 — Summary / Thank You
# ═══════════════════════════════════════════════════════════════════
slide = prs.slides.add_slide(prs.slide_layouts[6])
add_bg(slide, BG_DARK)
add_shape_bg(slide, 0, 0, W, Inches(0.08), ACCENT)

add_text_box(slide, Inches(0.8), Inches(1.0), Inches(11.5), Inches(1.0),
             "From Weeks to Minutes", font_size=52, color=WHITE, bold=True,
             align=PP_ALIGN.CENTER)

line = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE,
                               Inches(5.5), Inches(2.2), Inches(2.3), Inches(0.06))
line.fill.solid()
line.fill.fore_color.rgb = ACCENT
line.line.fill.background()

summary_items = [
    "Fully automated IPB process — define AO, get instant situational awareness",
    "10+ open-source data APIs integrated with intelligent fallback chains",
    "Doctrine-informed analysis: OAKOC terrain, ASCOPE civil, MCOO obstacles",
    "Interactive map + statistics dashboard — immediately actionable intelligence",
    "Generalizable worldwide with transparent source reporting",
    "Real-time feeds: maritime AIS, satellite overpasses, weather conditions",
]

for i, item in enumerate(summary_items):
    y = Inches(2.7 + i * 0.55)
    # Checkmark
    add_text_box(slide, Inches(2.5), y, Inches(0.4), Inches(0.4),
                 "✓", font_size=20, color=ACCENT, bold=True)
    add_text_box(slide, Inches(3.0), y, Inches(8), Inches(0.4),
                 item, font_size=18, color=LIGHT_GRAY)

add_text_box(slide, Inches(0.8), Inches(6.2), Inches(11.5), Inches(0.8),
             "61N Defence Hackathon  ·  Junction 2025",
             font_size=24, color=ACCENT, align=PP_ALIGN.CENTER, bold=True)


# ── Save ────────────────────────────────────────────────────────
output_path = "/home/liberman/hackaton/61N-defence-hackathon-project/output/61N_IPB_Presentation.pptx"
prs.save(output_path)
print(f"✅ Presentation saved to {output_path}")
print(f"   {len(prs.slides)} slides created")
