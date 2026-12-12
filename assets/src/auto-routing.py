#!/usr/bin/env python3
"""Render assets/auto-routing.png: the Risk-Based Routing diagram.

Source of truth: skills/my-orchestration/SKILL.md, Sections 2-3.
Run from anywhere:  python assets/src/auto-routing.py
Requires only the standard library and Pillow. Output is deterministic.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "auto-routing.png"
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")

W = 1600          # final width in px
S = 2             # supersampling factor
MARGIN = 56       # left/right edge of the content column
GAP = 24          # gap between cards in a row

# ---------------------------------------------------------------- palette
NAVY = (15, 23, 42)
SLATE = (51, 65, 85)
MUTED = (71, 85, 105)
LINE = (137, 152, 174)
FRAME = (232, 238, 245)
BAND_FILL = (251, 252, 254)
BAND_LINE = (226, 232, 240)

# name: (fill, border, accent)
TONES = {
    "slate":  ((244, 246, 249), (214, 221, 231), (64, 80, 104)),
    "sky":    ((240, 249, 255), (167, 222, 245), (2, 105, 140)),
    "amber":  ((255, 248, 235), (247, 205, 130), (140, 70, 5)),
    "violet": ((245, 243, 255), (212, 205, 250), (67, 56, 202)),
    "green":  ((238, 249, 243), (160, 222, 190), (4, 120, 87)),
    "red":    ((255, 243, 241), (248, 190, 185), (185, 28, 28)),
    "navy":   ((243, 246, 252), (196, 208, 228), (30, 41, 80)),
}


def font(name, size):
    return ImageFont.truetype(str(FONT_DIR / name), size * S)


F_HERO = font("DejaVuSans-Bold.ttf", 34)
F_SUB = font("DejaVuSans.ttf", 19)
F_TITLE = font("DejaVuSans-Bold.ttf", 23)
F_BODY = font("DejaVuSans.ttf", 17)
F_BODY_B = font("DejaVuSans-Bold.ttf", 17)
F_CHIP = font("DejaVuSansMono-Bold.ttf", 15)
F_LABEL = font("DejaVuSansMono-Bold.ttf", 14)
F_PLAY = font("DejaVuSans-Bold.ttf", 18)

_measure = ImageDraw.Draw(Image.new("RGB", (1, 1)))


def tw(text, f):
    """Text width in 1x px."""
    return _measure.textlength(text, font=f) / S


def line_h(f):
    return round(f.size / S * 1.38)


def wrap(text, f, width):
    words, lines, cur = text.split(), [], ""
    for w in words:
        trial = f"{cur} {w}".strip()
        if tw(trial, f) <= width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


# ---------------------------------------------------------------- drawing
class Canvas:
    def __init__(self, height):
        self.h = height
        self.img = Image.new("RGB", (W * S, height * S), (255, 255, 255))
        self.d = ImageDraw.Draw(self.img)

    def rrect(self, x0, y0, x1, y1, fill, outline, r=14, width=2):
        self.d.rounded_rectangle(
            [x0 * S, y0 * S, x1 * S, y1 * S], radius=r * S,
            fill=fill, outline=outline, width=width * S // 2 + 1)

    def text(self, x, y, s, f, color, anchor="la"):
        self.d.text((x * S, y * S), s, font=f, fill=color, anchor=anchor)

    def line(self, pts, color=LINE, width=2.5):
        self.d.line([(x * S, y * S) for x, y in pts], fill=color,
                    width=round(width * S), joint="curve")

    def arrow(self, x, y0, y1, color=LINE):
        self.line([(x, y0), (x, y1 - 9)], color)
        self.d.polygon([(x * S, y1 * S), ((x - 7) * S, (y1 - 12) * S),
                        ((x + 7) * S, (y1 - 12) * S)], fill=color)

    def dot(self, x, y, color=LINE, r=4.5):
        self.d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S],
                       fill=color)

    def chip(self, x, y, label, tone, f=F_CHIP, pad=11, h=30, solid=True):
        fill, border, accent = TONES[tone]
        w = tw(label, f) + 2 * pad
        if solid:
            self.rrect(x, y, x + w, y + h, accent, accent, r=6)
            self.text(x + w / 2, y + h / 2, label, f, (255, 255, 255), "mm")
        else:
            self.rrect(x, y, x + w, y + h, fill, border, r=8)
            self.text(x + w / 2, y + h / 2, label, f, accent, "mm")
        return w

    def paragraph(self, x, y, lines, f, color):
        for ln in lines:
            self.text(x, y, ln, f, color)
            y += line_h(f)
        return y


# ---------------------------------------------------------------- content
ENTRY = [
    ("Question", "slate", "Answer directly. Heavy reads go to a read-only Scout."),
    ("Micro edit", "sky", "One value in one place: file:line snippet and its Risk. "
                          "Asked to apply it? Classify it."),
    ("Everything else", "amber", "Classify on Risk and Uncertainty before any edit."),
]
OUTCOMES = [("Fast path", "small Known R0, or small Known R1 with a test, no delegate: "
                          "Director edits, then Verify", "green"),
            ("Else", "open the triggered gates and run a playbook", "violet")]
RISK = [
    ("R0", "slate", "No behavior change (docs, copy, labels)"),
    ("R1", "sky", "Local behavior (one function or module)"),
    ("R2", "amber", "Shared behavior (API, CLI flags, config schema, agent rules, 2+ modules)"),
    ("R3", "red", "Irreversible / sensitive (migrations, deploy/CI, secrets, force push)"),
]
UNCERTAINTY = [
    ("Known", "green", "location and fix are clear"),
    ("Unknown", "violet", "cause or scope unclear"),
]
GATES = [
    ("Scout", "slate", "Unknown + heavy reading. Otherwise the Director searches."),
    ("Design", "violet", "R2+ with several viable designs. Prototype forks a run can settle."),
    ("Review", "sky", "Cross-family vs the author. R2+ xhigh, untested R1 medium."),
    ("Ask the user", "red", "R3, intent changes to your rules, and forks no run can settle."),
]
PLAYBOOKS = ["Feature", "Bug fix", "Refactor", "Docs & Chore", "Deliver"]
CAPTION = ("Re-classify after every step · fix until checks pass or no approach remains · "
           "delegate only for context isolation or independent review")

PAD = 22          # inner card padding
BAND_PAD = 16     # band padding around its cards
LABEL_H = 30      # section label chip height
ARROW = 38        # vertical gap holding an arrow between blocks


def columns(n, x0=MARGIN, x1=W - MARGIN, gap=GAP):
    cw = (x1 - x0 - gap * (n - 1)) / n
    return [(x0 + i * (cw + gap), x0 + i * (cw + gap) + cw) for i in range(n)]


def layout():
    """Compute every block's geometry in 1x px; returns (blocks, height)."""
    g = {}
    y = 32
    g["hero"] = (400, y, 1200, y + 104)
    y += 104 + ARROW

    # entry band
    band_top = y
    cards_top = band_top + BAND_PAD + LABEL_H + 12
    cols = columns(3, MARGIN + BAND_PAD, W - MARGIN - BAND_PAD)
    inner = cols[0][1] - cols[0][0] - 2 * PAD
    bodies = [wrap(b, F_BODY, inner) for _, _, b in ENTRY]
    base = PAD + line_h(F_TITLE) + 10
    ch = max(base + len(b) * line_h(F_BODY) + PAD for b in bodies)
    g["entry"] = dict(band=(MARGIN, band_top, W - MARGIN, cards_top + ch + BAND_PAD),
                      cols=cols, top=cards_top, h=ch, bodies=bodies)
    y = cards_top + ch + BAND_PAD + ARROW

    # classify band
    band_top = y
    cards_top = band_top + BAND_PAD + LABEL_H + 12
    x0, x1 = MARGIN + BAND_PAD, W - MARGIN - BAND_PAD
    split = x0 + (x1 - x0 - GAP) * 0.62
    row = 37
    ch = PAD + line_h(F_TITLE) + 14 + len(RISK) * row + PAD - 8
    routes_top = cards_top + ch + 16
    routes_h = len(OUTCOMES) * 30 + (len(OUTCOMES) - 1) * 10
    bottom = routes_top + routes_h + BAND_PAD
    g["classify"] = dict(band=(MARGIN, band_top, W - MARGIN, bottom),
                         risk=(x0, split), unc=(split + GAP, x1),
                         top=cards_top, h=ch, row=row, routes_top=routes_top)
    y = bottom + ARROW

    # gates band
    band_top = y
    cards_top = band_top + BAND_PAD + LABEL_H + 12
    cols = columns(4, MARGIN + BAND_PAD, W - MARGIN - BAND_PAD)
    inner = cols[0][1] - cols[0][0] - 2 * PAD
    bodies = [wrap(b, F_BODY, inner) for _, _, b in GATES]
    ch = PAD + 12 + line_h(F_TITLE) + 8 + max(map(len, bodies)) * line_h(F_BODY) + PAD
    g["gates"] = dict(band=(MARGIN, band_top, W - MARGIN, cards_top + ch + BAND_PAD),
                      cols=cols, top=cards_top, h=ch, bodies=bodies)
    y = cards_top + ch + BAND_PAD + ARROW

    # playbooks band
    band_top = y
    chips_top = band_top + BAND_PAD + LABEL_H + 12
    g["play"] = dict(band=(MARGIN, band_top, W - MARGIN,
                           chips_top + 40 + 16 + line_h(F_BODY) + BAND_PAD),
                     chips_top=chips_top)
    height = g["play"]["band"][3] + 30
    return g, height


def elbow(c, anchor, band_bottom, target_top, tone):
    """Drop from anchor through the band edge, then jog to x=800 and arrow down."""
    ax, ay = anchor
    mid = band_bottom + ARROW / 2
    c.line([(ax, ay), (ax, mid)])
    c.dot(ax, ay + 1, TONES[tone][2])
    c.line([(ax, mid), (800, mid)])
    c.arrow(800, mid - 1, target_top)


def band(c, box, label):
    x0, y0, x1, y1 = box
    c.rrect(x0, y0, x1, y1, BAND_FILL, BAND_LINE, r=18)
    c.chip(x0 + BAND_PAD, y0 + BAND_PAD, label, "navy", f=F_LABEL, h=LABEL_H,
           solid=False)


def render():
    g, height = layout()
    assert height <= 1300, f"diagram too tall: {height}px"
    c = Canvas(height)
    c.rrect(2, 2, W - 2, height - 2, (255, 255, 255), FRAME, r=26)

    # 1. user request
    x0, y0, x1, y1 = g["hero"]
    fill, border, _ = TONES["navy"]
    c.rrect(x0, y0, x1, y1, fill, border, r=14)
    c.text(800, y0 + 38, "User Request", F_HERO, NAVY, "mm")
    c.text(800, y0 + 78, "Director routes every request · no keyword required",
           F_SUB, MUTED, "mm")
    c.arrow(800, y1, g["entry"]["band"][1])

    # 2. entry gate
    e = g["entry"]
    band(c, e["band"], "ENTRY GATE")
    for (title, tone, _), (cx0, cx1), body in zip(ENTRY, e["cols"], e["bodies"]):
        fill, border, accent = TONES[tone]
        c.rrect(cx0, e["top"], cx1, e["top"] + e["h"], fill, border)
        c.text(cx0 + PAD, e["top"] + PAD, title, F_TITLE, NAVY)
        c.paragraph(cx0 + PAD, e["top"] + PAD + line_h(F_TITLE) + 10,
                    body, F_BODY, SLATE)
    # Everything else -> classify: drop from the last entry card.
    cl = g["classify"]
    lx0, lx1 = e["cols"][-1]
    elbow(c, ((lx0 + lx1) / 2, e["top"] + e["h"]), e["band"][3], cl["band"][1],
          ENTRY[-1][1])

    # 3. classify
    band(c, cl["band"], "CLASSIFY")
    top, h, row = cl["top"], cl["h"], cl["row"]
    for (cx0, cx1), title, items in ((cl["risk"], "Risk", RISK),
                                     (cl["unc"], "Uncertainty", UNCERTAINTY)):
        fill, border, _ = TONES["navy"]
        c.rrect(cx0, top, cx1, top + h, fill, border)
        c.text(cx0 + PAD, top + PAD, title, F_TITLE, NAVY)
        iy = top + PAD + line_h(F_TITLE) + 14
        bw = max(tw(k, F_CHIP) for k, _, _ in items) + 22
        for key, tone, text in items:
            accent = TONES[tone][2]
            c.rrect(cx0 + PAD, iy, cx0 + PAD + bw, iy + 28, accent, accent, r=6)
            c.text(cx0 + PAD + bw / 2, iy + 14, key, F_CHIP, (255, 255, 255), "mm")
            if title == "Uncertainty":
                text = "— " + text
            c.text(cx0 + PAD + bw + 12, iy + 14, text, F_BODY, SLATE, "lm")
            assert cx0 + PAD + bw + 12 + tw(text, F_BODY) + 20 < cx1, text
            iy += row
    # Routes after classification: fast path, or gates and a playbook.
    rx, ry = cl["risk"][0] + PAD, cl["routes_top"]
    kw = max(tw(k, F_CHIP) for k, _, _ in OUTCOMES) + 22
    else_anchor = None
    for key, rest, otone in OUTCOMES:
        accent = TONES[otone][2]
        c.rrect(rx, ry, rx + kw, ry + 30, accent, accent, r=6)
        c.text(rx + kw / 2, ry + 15, key, F_CHIP, (255, 255, 255), "mm")
        c.text(rx + kw + 12, ry + 15, "→ " + rest, F_BODY_B, accent, "lm")
        assert rx + kw + 12 + tw("→ " + rest, F_BODY_B) + 20 < W - MARGIN, rest
        else_anchor = (rx + kw / 2, ry + 30)
        ry += 30 + 10
    elbow(c, else_anchor, cl["band"][3], g["gates"]["band"][1], OUTCOMES[-1][2])

    # 4. gates
    gt = g["gates"]
    band(c, gt["band"], "GATES  (open only when triggered)")
    for (title, tone, _), (cx0, cx1), body in zip(GATES, gt["cols"], gt["bodies"]):
        fill, border, accent = TONES[tone]
        c.rrect(cx0, gt["top"], cx1, gt["top"] + gt["h"], fill, border)
        c.rrect(cx0 + PAD, gt["top"] + PAD - 4, cx0 + PAD + 30,
                gt["top"] + PAD + 1, accent, accent, r=3)
        ty = gt["top"] + PAD + 12
        c.text(cx0 + PAD, ty, title, F_TITLE, NAVY)
        c.paragraph(cx0 + PAD, ty + line_h(F_TITLE) + 8, body, F_BODY, SLATE)
    c.arrow(800, gt["band"][3], g["play"]["band"][1])

    # 5. playbooks
    p = g["play"]
    band(c, p["band"], "PLAYBOOKS")
    tones = ["violet", "red", "sky", "slate", "green"]
    widths = [tw(n, F_PLAY) + 44 for n in PLAYBOOKS]
    total = sum(widths) + 18 * (len(widths) - 1)
    x = 800 - total / 2
    for name, tone, w in zip(PLAYBOOKS, tones, widths):
        fill, border, accent = TONES[tone]
        c.rrect(x, p["chips_top"], x + w, p["chips_top"] + 40, fill, border, r=10)
        c.text(x + w / 2, p["chips_top"] + 20, name, F_PLAY, accent, "mm")
        x += w + 18
    c.text(800, p["chips_top"] + 40 + 16 + line_h(F_BODY) / 2, CAPTION,
           F_BODY, MUTED, "mm")

    img = c.img.resize((W, height), Image.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, format="PNG", optimize=False)
    print(f"wrote {OUT} ({W}x{height})")


if __name__ == "__main__":
    render()
