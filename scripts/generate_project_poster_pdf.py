#!/usr/bin/env python3
"""
generate_project_poster_pdf.py
Generates a 1-page A3 Landscape academic/project poster PDF for SHOPZY
matching the structured multi-panel poster format.
"""

import argparse
import math
import os
import sys
from fpdf import FPDF

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Editable academic header metadata (matches repo metadata; customize if needed)
POSTER_META = {
    "kicker": "MAJOR PROJECT (STPJ2303) | SEMESTER - VII",
    "title": "SHOPZY: Local Business Discovery & Real-Time Price Comparison Platform",
    "institution_lines": [
        "JAGRAN SCHOOL OF ENGINEERING (JSEN)",
        "JAGRAN LAKECITY UNIVERSITY, BHOPAL (M.P.)",
        "BACHELOR OF TECHNOLOGY (CSE), JSEN, JLU",
    ],
    "supervisor_heading": "Under the Supervision of:",
    "supervisor_line": "Dr. Dileep Kumar Singh Professor & Head JSEN",
    "author_bullets": [
        "By Sanket Raikwar (2023BTCSE022)",
        "Arendra Singh Rajput (2023BTCSE003)",
    ],
}

# Colors
BG_CREAM = (243, 242, 238)
NAVY = (29, 53, 87)
NAVY_TEXT = (15, 23, 42)
BODY_TEXT = (30, 41, 59)
MUTED_TEXT = (71, 85, 105)
CARD_BG = (255, 255, 255)
CARD_BORDER = (100, 116, 139)
LIGHT_BORDER = (203, 213, 225)
MINT_FILL = (220, 242, 234)
MINT_BORDER = (71, 85, 105)
ARCH_BLUE = (214, 228, 251)
ARCH_BORDER = (71, 85, 105)
ACCENT_BLUE = (2, 132, 199)
WHITE = (255, 255, 255)


class PosterPDF(FPDF):
    def __init__(self):
        super().__init__(orientation="L", unit="mm", format="A3")
        self.set_auto_page_break(auto=False)
        self.set_margins(0, 0, 0)
        self._register_fonts()

    def _register_fonts(self):
        fonts_dir = r"C:\Windows\Fonts"
        self.add_font("Georgia", "", os.path.join(fonts_dir, "georgia.ttf"))
        self.add_font("Georgia", "B", os.path.join(fonts_dir, "georgiab.ttf"))
        self.add_font("Georgia", "I", os.path.join(fonts_dir, "georgiai.ttf"))
        self.add_font("TimesNewRoman", "", os.path.join(fonts_dir, "times.ttf"))
        self.add_font("TimesNewRoman", "B", os.path.join(fonts_dir, "timesbd.ttf"))
        self.add_font("TimesNewRoman", "I", os.path.join(fonts_dir, "timesi.ttf"))
        self.add_font("SegoeUI", "", os.path.join(fonts_dir, "segoeui.ttf"))
        self.add_font("SegoeUI", "B", os.path.join(fonts_dir, "segoeuib.ttf"))

    def rounded_rect(self, x, y, w, h, r=3.0, style="DF", corners=True):
        """Draws a rounded rectangle with selective corners."""
        self.rect(x, y, w, h, style=style, round_corners=corners, corner_radius=r)

    def draw_card(self, x, y, w, h, title):
        # Soft subtle drop shadow
        self.set_fill_color(224, 224, 220)
        self.rounded_rect(x + 0.7, y + 0.7, w, h, r=3.2, style="F")

        # Main white card
        self.set_fill_color(*CARD_BG)
        self.set_draw_color(*CARD_BORDER)
        self.set_line_width(0.32)
        self.rounded_rect(x, y, w, h, r=3.2, style="DF")

        # Card heading
        self.set_xy(x + 4.5, y + 3.8)
        self.set_font("Georgia", "B", 11.5)
        self.set_text_color(*NAVY_TEXT)
        self.cell(w - 9, 5.5, title)

        # Subtle title underline accent
        self.set_draw_color(226, 232, 240)
        self.set_line_width(0.25)
        self.line(x + 4.5, y + 10.2, x + w - 4.5, y + 10.2)

    def draw_bullets(self, x, y, w, items, font_size=9.4, line_h=4.6, gap=2.2):
        curr_y = y
        for text in items:
            # Bullet dot
            self.set_fill_color(*NAVY_TEXT)
            self.circle(x + 1.4, curr_y + line_h / 2 - 0.1, 0.75, style="F")

            self.set_xy(x + 4.2, curr_y)
            self.set_font("Georgia", "", font_size)
            self.set_text_color(*BODY_TEXT)
            self.multi_cell(w - 4.5, line_h, text)
            curr_y = self.get_y() + gap
        return curr_y

    def draw_arrow(self, x1, y1, x2, y2, head=1.7):
        self.set_draw_color(51, 65, 85)
        self.set_fill_color(51, 65, 85)
        self.set_line_width(0.38)
        self.line(x1, y1, x2, y2)

        angle = math.atan2(y2 - y1, x2 - x1)
        p1 = (x2, y2)
        p2 = (x2 - head * math.cos(angle - 0.45), y2 - head * math.sin(angle - 0.45))
        p3 = (x2 - head * math.cos(angle + 0.45), y2 - head * math.sin(angle + 0.45))
        self.polygon([p1, p2, p3], style="F")

    def draw_flow_box(self, cx, y, w, h, label):
        x = cx - w / 2
        self.set_fill_color(*MINT_FILL)
        self.set_draw_color(*MINT_BORDER)
        self.set_line_width(0.32)
        self.rounded_rect(x, y, w, h, r=2.6, style="DF")

        self.set_xy(x + 1.5, y + (h - 4.2) / 2)
        self.set_font("SegoeUI", "B", 8.2)
        self.set_text_color(*NAVY_TEXT)
        self.cell(w - 3, 4.2, label, align="C")

    def draw_diamond(self, cx, cy, w, h, label):
        pts = [
            (cx, cy - h / 2),
            (cx + w / 2, cy),
            (cx, cy + h / 2),
            (cx - w / 2, cy),
        ]
        self.set_fill_color(*MINT_FILL)
        self.set_draw_color(*MINT_BORDER)
        self.set_line_width(0.32)
        self.polygon(pts, style="DF")

        self.set_xy(cx - w / 2 + 2, cy - 2.1)
        self.set_font("SegoeUI", "B", 7.8)
        self.set_text_color(*NAVY_TEXT)
        self.cell(w - 4, 4.2, label, align="C")


def build_poster(screen_paths):
    pdf = PosterPDF()
    pdf.add_page()

    # Canvas background
    pdf.set_fill_color(*BG_CREAM)
    pdf.rect(0, 0, 420, 297, style="F")

    # =========================================================================
    # TOP-LEFT DARK NAVY HEADER BANNER (x=0..211, y=0..66)
    # =========================================================================
    pdf.set_fill_color(*NAVY)
    pdf.rounded_rect(0, 0, 211, 66, r=10.0, style="F", corners=("BOTTOM_RIGHT",))

    # Kicker
    pdf.set_xy(8, 5.0)
    pdf.set_font("TimesNewRoman", "", 10.0)
    pdf.set_text_color(241, 245, 249)
    pdf.cell(195, 4.5, POSTER_META["kicker"])

    # Main Title
    pdf.set_xy(8, 11.2)
    pdf.set_font("Georgia", "B", 18.8)
    pdf.set_text_color(*WHITE)
    pdf.multi_cell(196, 8.0, POSTER_META["title"])

    # Horizontal separator
    pdf.set_draw_color(203, 213, 225)
    pdf.set_line_width(0.35)
    pdf.line(8, 36.0, 204, 36.0)

    # Left meta block
    pdf.set_xy(8, 39.2)
    pdf.set_font("TimesNewRoman", "", 8.8)
    pdf.set_text_color(241, 245, 249)
    for line in POSTER_META["institution_lines"]:
        pdf.set_x(8)
        pdf.cell(94, 4.8, line)
        pdf.ln(5.2)

    # Vertical separator
    pdf.set_draw_color(203, 213, 225)
    pdf.line(103.5, 38.5, 103.5, 62.5)

    # Right meta block
    pdf.set_xy(106.5, 38.6)
    pdf.set_font("TimesNewRoman", "B", 9.0)
    pdf.set_text_color(*WHITE)
    pdf.cell(100, 4.6, POSTER_META["supervisor_heading"])

    pdf.set_xy(106.5, 43.7)
    pdf.set_font("TimesNewRoman", "", 8.8)
    pdf.set_text_color(241, 245, 249)
    pdf.cell(100, 4.6, POSTER_META["supervisor_line"])

    pdf.set_font("TimesNewRoman", "", 8.8)
    pdf.set_text_color(241, 245, 249)
    pdf.set_fill_color(*WHITE)
    for idx, b in enumerate(POSTER_META["author_bullets"]):
        by = 49.0 + idx * 5.0
        pdf.circle(109.2, by + 2.3, 0.58, style="F")
        pdf.set_xy(111.5, by)
        pdf.cell(96, 4.6, b)

    # =========================================================================
    # LEFT COLUMN (x=7, w=97) — PROBLEM, OBJECTIVES, CONCLUSION
    # =========================================================================
    col1_x, col1_w = 7, 97

    # PROBLEM
    pdf.draw_card(col1_x, 71, col1_w, 65, "PROBLEM")
    pdf.draw_bullets(
        col1_x + 5,
        84.5,
        col1_w - 10,
        [
            "Local walk-in prices in Tier-2 cities like Bhopal are rarely listed online.",
            "Shoppers cannot compare prices for identical items across nearby stores.",
            "Map directories often show stale hours and unverified merchant info.",
            "Small local shops lack affordable digital storefronts and analytics.",
        ],
        font_size=9.2,
        line_h=4.6,
        gap=2.2,
    )

    # OBJECTIVES
    pdf.draw_card(col1_x, 142, col1_w, 67, "OBJECTIVES")
    pdf.draw_bullets(
        col1_x + 5,
        155.5,
        col1_w - 10,
        [
            "Deliver fast geospatial discovery of nearby verified businesses.",
            "Compare standardized prices fairly by brand, pack size, and unit.",
            "Show live timezone-aware open/closed status and one-tap navigation.",
            "Enforce OWASP security, audit logging, and DPDP compliance.",
        ],
        font_size=9.2,
        line_h=4.6,
        gap=2.4,
    )

    # CONCLUSION
    pdf.draw_card(col1_x, 215, col1_w, 75, "CONCLUSION")
    pdf.draw_bullets(
        col1_x + 5,
        228.5,
        col1_w - 10,
        [
            "Production-grade hyperlocal discovery & price engine for Bhopal.",
            "Fair specification-matched comparison with instant savings math.",
            "Owner price confirmation timestamps and customer price-report loop.",
            "Hardened dual-token JWT rotation, pwc session revocation & RBAC.",
            "Validated by 247 automated unit, integration, and Playwright E2E tests.",
        ],
        font_size=9.0,
        line_h=4.4,
        gap=1.9,
    )

    # =========================================================================
    # MIDDLE COLUMN (x=109, w=102) — OUR SOLUTION & PIPELINE FLOW
    # =========================================================================
    col2_x, col2_w = 109, 102

    # OUR SOLUTION
    pdf.draw_card(col2_x, 71, col2_w, 73, "OUR SOLUTION")
    pdf.draw_bullets(
        col2_x + 5,
        84.5,
        col2_w - 10,
        [
            "Full-stack TypeScript monorepo (React SPA + Express 4 API).",
            "Geospatial $geoNear search backed by MongoDB 2dsphere index.",
            "Reviewed catalog IDs link exact variants across competing stores.",
            "Owner & Super Admin portals for pricing, hours, photos, and approval.",
            "Zero-config dev fallback using in-memory MongoDB & LRU cache.",
        ],
        font_size=9.2,
        line_h=4.5,
        gap=2.0,
    )

    # PIPELINE FLOW
    pdf.draw_card(col2_x, 150, col2_w, 140, "PIPELINE FLOW")

    # Flowchart inside PIPELINE FLOW (center shifted left when branching right)
    fcx = col2_x + 37.5
    box_w, box_h = 56, 8.8

    # Node 1
    y1 = 165
    pdf.draw_flow_box(fcx, y1, box_w, box_h, "User Query & GPS Location")
    pdf.draw_arrow(fcx, y1 + box_h, fcx, y1 + box_h + 6.5)

    # Node 2
    y2 = y1 + box_h + 6.5
    pdf.draw_flow_box(fcx, y2, box_w, box_h, "Security & Zod Validation")
    pdf.draw_arrow(fcx, y2 + box_h, fcx, y2 + box_h + 6.5)

    # Node 3
    y3 = y2 + box_h + 6.5
    pdf.draw_flow_box(fcx, y3, box_w, box_h, "Catalog & $geoNear Match")
    pdf.draw_arrow(fcx, y3 + box_h, fcx, y3 + box_h + 6.5)

    # Decision Diamond
    dy = y3 + box_h + 6.5 + 8.5
    dw, dh = 36, 17
    pdf.draw_diamond(fcx, dy, dw, dh, "Exact Spec ?")

    # Right branch ("no" -> Show Variant Picker)
    right_cx = col2_x + 83
    right_w = 30
    pdf.draw_arrow(fcx + dw / 2, dy, right_cx - right_w / 2, dy)
    pdf.set_xy(fcx + dw / 2 + 1.0, dy - 4.5)
    pdf.set_font("SegoeUI", "B", 7.4)
    pdf.set_text_color(*MUTED_TEXT)
    pdf.cell(8, 4, "no")

    pdf.draw_flow_box(right_cx, dy - box_h / 2, right_w, box_h, "Variant Picker")

    # Downward arrow from Variant Picker -> back into Filter Verified Shops
    y4 = dy + dh / 2 + 7.5
    pdf.draw_arrow(fcx, dy + dh / 2, fcx, y4)
    pdf.set_xy(fcx + 1.8, dy + dh / 2 + 1.5)
    pdf.set_font("SegoeUI", "B", 7.4)
    pdf.set_text_color(*MUTED_TEXT)
    pdf.cell(10, 4, "yes")

    # Connector from Variant Picker bottom to y4 right side
    pdf.set_draw_color(51, 65, 85)
    pdf.set_line_width(0.38)
    pdf.line(right_cx, dy + box_h / 2, right_cx, y4 + box_h / 2)
    pdf.draw_arrow(right_cx, y4 + box_h / 2, fcx + box_w / 2, y4 + box_h / 2)

    # Node 4
    pdf.draw_flow_box(fcx, y4, box_w, box_h, "Filter Verified & Active Shops")
    pdf.draw_arrow(fcx, y4 + box_h, fcx, y4 + box_h + 6.5)

    # Node 5
    y5 = y4 + box_h + 6.5
    pdf.draw_flow_box(fcx, y5, box_w, box_h, "Rank Cheapest & Calc Savings")
    pdf.draw_arrow(fcx, y5 + box_h, fcx, y5 + box_h + 6.5)

    # Node 6
    y6 = y5 + box_h + 6.5
    pdf.draw_flow_box(fcx, y6, box_w, box_h, "Display Trust, Hours & Map")

    # =========================================================================
    # TOP-RIGHT CARD: RESULT (x=217, y=7, w=196, h=152) — 2x2 Desktop Web Grid
    # =========================================================================
    res_x, res_y, res_w, res_h = 217, 7, 196, 152
    pdf.draw_card(res_x, res_y, res_w, res_h, "RESULT")

    screens = [
        ("Home Page", "shopzy.in/", screen_paths["home"]),
        ("Price Comparison", "shopzy.in/compare", screen_paths["compare"]),
        ("Verified Shop, Hours & Price List", "shopzy.in/shop/sagar-gaire", screen_paths["shop"]),
        ("Super Admin", "shopzy.in/admin", screen_paths["admin"]),
    ]
    frame_w = 89.5
    bar_h = 4.0
    img_h = round(frame_w * 760 / 1280, 2)  # 53.14 mm preserving 1280x760 ratio
    frame_h = bar_h + img_h
    gap_x = 6.0
    start_x = res_x + (res_w - (2 * frame_w + gap_x)) / 2
    row_ys = [res_y + 13.5, res_y + 80.5]

    for idx, (caption, url_label, img_path) in enumerate(screens):
        col = idx % 2
        row = idx // 2
        fx = start_x + col * (frame_w + gap_x)
        fy = row_ys[row]

        # Subtle window shadow
        pdf.set_fill_color(218, 224, 232)
        pdf.rounded_rect(fx + 0.7, fy + 0.7, frame_w, frame_h, r=2.2, style="F")

        # Window frame background & top browser bar
        pdf.set_fill_color(241, 245, 249)
        pdf.set_draw_color(100, 116, 139)
        pdf.set_line_width(0.32)
        pdf.rounded_rect(fx, fy, frame_w, frame_h, r=2.2, style="DF")

        # Traffic-light dots + mini URL bar
        dot_y = fy + bar_h / 2
        for d_idx, dot_rgb in enumerate([(239, 68, 68), (245, 158, 11), (34, 197, 94)]):
            pdf.set_fill_color(*dot_rgb)
            pdf.circle(fx + 2.8 + d_idx * 2.2, dot_y, 0.62, style="F")

        pdf.set_fill_color(*WHITE)
        pdf.set_draw_color(203, 213, 225)
        pdf.set_line_width(0.18)
        pdf.rounded_rect(fx + 10.5, fy + 0.75, frame_w - 13.0, bar_h - 1.5, r=1.0, style="DF")
        pdf.set_xy(fx + 11.2, fy + 0.65)
        pdf.set_font("SegoeUI", "", 5.6)
        pdf.set_text_color(100, 116, 139)
        pdf.cell(frame_w - 14.5, bar_h - 1.3, url_label, align="C")

        # Screenshot image clipped neatly inside frame below bar
        pdf.image(img_path, x=fx + 0.15, y=fy + bar_h, w=frame_w - 0.3, h=img_h - 0.15)

        # Outer border crisp overlay
        pdf.set_draw_color(71, 85, 105)
        pdf.set_line_width(0.32)
        pdf.rounded_rect(fx, fy, frame_w, frame_h, r=2.2, style="D")
        pdf.line(fx, fy + bar_h, fx + frame_w, fy + bar_h)

        # Caption under browser frame
        pdf.set_xy(fx, fy + frame_h + 1.5)
        pdf.set_font("SegoeUI", "B", 7.8)
        pdf.set_text_color(*NAVY_TEXT)
        pdf.cell(frame_w, 4.0, caption, align="C")

    # =========================================================================
    # BOTTOM-RIGHT LEFT CARD: SYSTEM ARCHITECTURE (x=217, y=165, w=143, h=125)
    # =========================================================================
    arch_x, arch_y, arch_w, arch_h = 217, 165, 143, 125
    pdf.draw_card(arch_x, arch_y, arch_w, arch_h, "SYSTEM ARCHITECTURE")

    # Left container: Frontend SPA
    fe_x, fe_y, fe_w, fe_h = arch_x + 5, arch_y + 14.5, 61, 79
    pdf.set_fill_color(*ARCH_BLUE)
    pdf.set_draw_color(*ARCH_BORDER)
    pdf.set_line_width(0.3)
    pdf.rounded_rect(fe_x, fe_y, fe_w, fe_h, r=3.0, style="DF")

    pdf.set_xy(fe_x, fe_y + 2.0)
    pdf.set_font("Georgia", "B", 8.8)
    pdf.set_text_color(*NAVY_TEXT)
    pdf.cell(fe_w, 4.5, "Client SPA (React + Vite)", align="C")

    fe_boxes = [
        ("Router & Lazy Views", "Home, Search, Compare, Admin"),
        ("TanStack Query v5", "5m cache, retry & sync"),
        ("Zustand State Stores", "In-memory JWT, Location, Theme"),
        ("Leaflet + Tailwind v4", "Interactive maps & UI"),
    ]
    for i, (t, sub) in enumerate(fe_boxes):
        bx = fe_x + 4
        by = fe_y + 9.0 + i * 17.0
        bw, bh = fe_w - 8, 13.5
        pdf.set_fill_color(*WHITE)
        pdf.set_draw_color(*ARCH_BORDER)
        pdf.rounded_rect(bx, by, bw, bh, r=2.2, style="DF")
        pdf.set_xy(bx + 1, by + 2.0)
        pdf.set_font("SegoeUI", "B", 7.8)
        pdf.set_text_color(*NAVY_TEXT)
        pdf.cell(bw - 2, 4.0, t, align="C")
        pdf.set_xy(bx + 1, by + 6.5)
        pdf.set_font("SegoeUI", "", 6.9)
        pdf.set_text_color(*MUTED_TEXT)
        pdf.cell(bw - 2, 3.8, sub, align="C")

    # Right container: Backend API
    be_x, be_y, be_w, be_h = arch_x + 77, arch_y + 14.5, 61, 79
    pdf.set_fill_color(*ARCH_BLUE)
    pdf.set_draw_color(*ARCH_BORDER)
    pdf.rounded_rect(be_x, be_y, be_w, be_h, r=3.0, style="DF")

    pdf.set_xy(be_x, be_y + 2.0)
    pdf.set_font("Georgia", "B", 8.8)
    pdf.set_text_color(*NAVY_TEXT)
    pdf.cell(be_w, 4.5, "API Server (Express)", align="C")

    be_boxes = [
        ("12-Stage Security", "Helmet, CSRF, Rate limit, Zod"),
        ("Search & Geo Engine", "$geoNear, ranking & compare"),
        ("Auth & RBAC Layer", "JWT rotation, pwc epoch, OTP"),
        ("Audit & DPDP Layer", "AuditLog, export & erasure"),
    ]
    for i, (t, sub) in enumerate(be_boxes):
        bx = be_x + 4
        by = be_y + 9.0 + i * 17.0
        bw, bh = be_w - 8, 13.5
        pdf.set_fill_color(*WHITE)
        pdf.set_draw_color(*ARCH_BORDER)
        pdf.rounded_rect(bx, by, bw, bh, r=2.2, style="DF")
        pdf.set_xy(bx + 1, by + 2.0)
        pdf.set_font("SegoeUI", "B", 7.8)
        pdf.set_text_color(*NAVY_TEXT)
        pdf.cell(bw - 2, 4.0, t, align="C")
        pdf.set_xy(bx + 1, by + 6.5)
        pdf.set_font("SegoeUI", "", 6.9)
        pdf.set_text_color(*MUTED_TEXT)
        pdf.cell(bw - 2, 3.8, sub, align="C")

    # Arrow between Frontend & Backend
    arrow_y = fe_y + 22
    pdf.draw_arrow(fe_x + fe_w, arrow_y, be_x, arrow_y)
    pdf.draw_arrow(be_x, arrow_y + 8, fe_x + fe_w, arrow_y + 8)
    pdf.set_xy(fe_x + fe_w + 0.5, arrow_y - 4.4)
    pdf.set_font("SegoeUI", "B", 6.2)
    pdf.set_text_color(*MUTED_TEXT)
    pdf.cell(be_x - (fe_x + fe_w) - 1.0, 3.5, "REST", align="C")

    # Bottom 3 external/persistence boxes
    ext_boxes = [
        ("MongoDB 7", "2dsphere geo & text index"),
        ("Redis 7 / LRU", "Cache & rate-limit store"),
        ("Cloudinary / Disk", "Signed image storage"),
    ]
    ext_w = 41.0
    ext_h = 15.0
    ext_gap = 5.0
    ext_start_x = arch_x + (arch_w - (3 * ext_w + 2 * ext_gap)) / 2
    ext_y = arch_y + 104.5

    for idx, (t, sub) in enumerate(ext_boxes):
        ex = ext_start_x + idx * (ext_w + ext_gap)
        ecx = ex + ext_w / 2
        pdf.set_fill_color(241, 245, 249)
        pdf.set_draw_color(*ARCH_BORDER)
        pdf.rounded_rect(ex, ext_y, ext_w, ext_h, r=2.5, style="DF")
        pdf.set_xy(ex + 1, ext_y + 2.2)
        pdf.set_font("SegoeUI", "B", 7.8)
        pdf.set_text_color(*NAVY_TEXT)
        pdf.cell(ext_w - 2, 4.2, t, align="C")
        pdf.set_xy(ex + 1, ext_y + 7.2)
        pdf.set_font("SegoeUI", "", 6.8)
        pdf.set_text_color(*MUTED_TEXT)
        pdf.cell(ext_w - 2, 4.0, sub, align="C")

        # Vertical arrows from Backend/Frontend down to Data Tier
        src_x = min(max(ecx, be_x + 8), be_x + be_w - 8) if idx > 0 else fe_x + fe_w - 10
        if idx == 0:
            # From Backend down to MongoDB
            pdf.set_draw_color(51, 65, 85)
            pdf.set_line_width(0.35)
            pdf.line(be_x + 12, be_y + be_h, be_x + 12, ext_y - 5.5)
            pdf.line(be_x + 12, ext_y - 5.5, ecx, ext_y - 5.5)
            pdf.draw_arrow(ecx, ext_y - 5.5, ecx, ext_y)
        else:
            pdf.set_draw_color(51, 65, 85)
            pdf.set_line_width(0.35)
            pdf.line(ecx, be_y + be_h, ecx, ext_y - 5.5)
            pdf.draw_arrow(ecx, ext_y - 5.5, ecx, ext_y)

    # =========================================================================
    # BOTTOM-RIGHT RIGHT CARD: TECH STACK (x=365, y=165, w=48, h=111)
    # =========================================================================
    ts_x, ts_y, ts_w, ts_h = 365, 165, 48, 111
    pdf.draw_card(ts_x, ts_y, ts_w, ts_h, "TECH STACK")

    stack_items = [
        "TypeScript 5.7",
        "React 18 & Router v7",
        "Vite 6 & Tailwind v4",
        "TanStack Query v5",
        "Zustand & Leaflet",
        "Node.js 22 & Express",
        "MongoDB 7 (2dsphere)",
        "Redis 7 & Zod 4",
        "Cloudinary & Multer",
        "Docker & Nginx",
        "Vitest & Playwright",
    ]
    pdf.draw_bullets(ts_x + 4, ts_y + 14.5, ts_w - 8, stack_items, font_size=8.8, line_h=4.3, gap=3.4)

    # Bottom-right Shopzy emblem (mirroring the reference poster's bottom-right icon)
    logo_path = os.path.join(ROOT, "web", "public", "logo.png")
    if os.path.exists(logo_path):
        pdf.image(logo_path, x=402, y=280.5, w=11, h=11)

    # Save outputs
    out_root = os.path.join(ROOT, "SHOPZY_PROJECT_POSTER.pdf")
    out_docs = os.path.join(ROOT, "docs", "SHOPZY_PROJECT_POSTER.pdf")
    os.makedirs(os.path.dirname(out_docs), exist_ok=True)
    pdf.output(out_root)
    pdf.output(out_docs)
    print(f"Generated poster PDF:\n  {out_root}\n  {out_docs}")


if __name__ == "__main__":
    default_screens_dir = os.environ.get(
        "POSTER_SCREENS_DIR",
        os.path.join(ROOT, "docs", "poster-screens"),
    )
    parser = argparse.ArgumentParser(description="Generate the Shopzy A3 landscape project poster PDF.")
    parser.add_argument(
        "--screens-dir",
        default=default_screens_dir,
        help="Directory containing desk_home.png, desk_compare.png, desk_shop.png, desk_admin.png (or set POSTER_SCREENS_DIR).",
    )
    args = parser.parse_args()

    screens = {
        "home": os.path.join(args.screens_dir, "desk_home.png"),
        "compare": os.path.join(args.screens_dir, "desk_compare.png"),
        "shop": os.path.join(args.screens_dir, "desk_shop.png"),
        "admin": os.path.join(args.screens_dir, "desk_admin.png"),
    }
    missing = [path for path in screens.values() if not os.path.exists(path)]
    if missing:
        sys.stderr.write(
            "Missing poster screenshot file(s):\n  "
            + "\n  ".join(missing)
            + "\nPass --screens-dir <path> or set POSTER_SCREENS_DIR.\n"
        )
        raise SystemExit(1)

    build_poster(screens)
