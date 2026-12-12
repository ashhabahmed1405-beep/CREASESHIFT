#!/usr/bin/env python3
"""Build a printable 2015–2026 IPL player card deck from the bundled data."""

from __future__ import annotations

import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

import duckdb
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parent
DATA = ROOT / "source" / "ipl-analytics-data"
MASTER = ROOT / "source" / "ipl_players_master_2008_2025.csv"
PHOTO_MANIFEST = ROOT / "source" / "player-photos" / "manifest.json"
OUT = ROOT / "output"
OUT.mkdir(parents=True, exist_ok=True)

FIRST_SEASON, LAST_SEASON = 2015, 2026
CARD_W, CARD_H = 180.0, 252.0  # 2.5 x 3.5 inches at 72 points per inch
GAP = 10.0
COLS, ROWS = 3, 3
PER_PAGE = COLS * ROWS
PAGE_W, PAGE_H = A4

INK = "#08121F"
INK_2 = "#0D1D2C"
PAPER = "#F4F0E8"
MUTED = "#A7B4C2"
GOLD = "#DDBB75"
WHITE = "#FFFFFF"

TEAM = {
    "Chennai Super Kings": ("CSK", "#FDB913", "#10243B"),
    "Delhi Capitals": ("DC", "#0078BC", "#E51B3E"),
    "Delhi Daredevils": ("DD", "#17479E", "#D71920"),
    "Gujarat Lions": ("GL", "#F15B2A", "#1B3764"),
    "Gujarat Titans": ("GT", "#1C2C5B", "#1AB8D6"),
    "Kings XI Punjab": ("KXIP", "#D7193F", "#B4B9C3"),
    "Kolkata Knight Riders": ("KKR", "#3B1B67", "#D8B466"),
    "Lucknow Super Giants": ("LSG", "#00A6A6", "#27346A"),
    "Mumbai Indians": ("MI", "#045093", "#D6AA4F"),
    "Punjab Kings": ("PBKS", "#D51E32", "#D9DDE4"),
    "Rajasthan Royals": ("RR", "#EA1A85", "#163D8A"),
    "Rising Pune Supergiant": ("RPS", "#D31E46", "#311C5A"),
    "Rising Pune Supergiants": ("RPS", "#D31E46", "#311C5A"),
    "Royal Challengers Bangalore": ("RCB", "#DA1F26", "#D1AA58"),
    "Royal Challengers Bengaluru": ("RCB", "#DA1F26", "#D1AA58"),
    "Sunrisers Hyderabad": ("SRH", "#F26522", "#1D2028"),
}
TEAM_FIX = {
    "Rising Pune Supergiants": "Rising Pune Supergiant",
    "Royal Challengers Bangalore": "Royal Challengers Bengaluru",
}

MANUAL_NAMES = {
    "d8b2f218": "Barinder Singh Sran",
    "1cb14aa4": "Junior Dala",
    "de7d833e": "Dilshan Madushanka",
    "f708a0bc": "Brad Hogg",
    "a316d663": "Hardus Viljoen",
    "e5437608": "George Linde",
    "94253925": "Hanuma Vihari",
    "9948e262": "Rassie van der Dussen",
    "4125d931": "Jagadeesha Suchith",
    "c3d35165": "Albie Morkel",
    "90de905a": "Krishnappa Gowtham",
    "f6d8a7ab": "Kumar Kartikeya",
    "c03f1114": "Dinesh Karthik",
    "798cc28e": "KM Asif",
    "ae78bc32": "Manpreet Gony",
    "0f12f9df": "Thisara Perera",
    "56ab442f": "Nathan Coulter-Nile",
    "c96f6ac5": "Wiaan Mulder",
    "41eb4a4f": "R Vinay Kumar",
    "957532de": "Sreenath Aravind",
    "ade90de7": "S Midhun",
    "a12e1d51": "Lasith Malinga",
    "b51f72a5": "Shubham Agarwal",
    "926c7443": "Sahil Parakh",
    "f12fe2a1": "Tejasvi Dahiya",
    "19b9f399": "Chris Green",
    "87e562a9": "Dwayne Bravo",
    "14b14cd8": "Darren Bravo",
    "119678fd": "Karn Sharma",
    "11061889": "Saurabh Dubey",
}

FEATURED_FIRST = [
    "Virat Kohli", "MS Dhoni", "Rohit Sharma", "Jasprit Bumrah", "AB de Villiers",
    "Chris Gayle", "David Warner", "Suryakumar Yadav", "Shubman Gill",
]


def register_fonts() -> tuple[str, str, str]:
    regular = Path("/System/Library/Fonts/Supplemental/Arial.ttf")
    bold = Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf")
    black = Path("/System/Library/Fonts/Supplemental/Arial Black.ttf")
    if regular.exists() and bold.exists():
        pdfmetrics.registerFont(TTFont("DeckRegular", str(regular)))
        pdfmetrics.registerFont(TTFont("DeckBold", str(bold)))
        if black.exists():
            pdfmetrics.registerFont(TTFont("DeckBlack", str(black)))
            return "DeckRegular", "DeckBold", "DeckBlack"
        return "DeckRegular", "DeckBold", "DeckBold"
    return "Helvetica", "Helvetica-Bold", "Helvetica-Bold"


REGULAR, BOLD, BLACK = register_fonts()


def shade(hex_color: str, other: str, amount: float) -> str:
    a, b = HexColor(hex_color), HexColor(other)
    values = [getattr(a, channel) * (1 - amount) + getattr(b, channel) * amount for channel in ("red", "green", "blue")]
    return "#%02X%02X%02X" % tuple(round(value * 255) for value in values)


def tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def clean_key(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.lower())


def load_name_data(conn: duckdb.DuckDBPyConnection) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    master_rows = list(csv.DictReader(MASTER.open(newline="", encoding="utf-8")))
    exact_master = {clean_key(row["player_name"]): row["player_name"] for row in master_rows}
    squad_rows = conn.execute(
        f"SELECT cricsheet_player_id, name, role FROM read_parquet('{DATA / 'dim_squads.parquet'}') WHERE cricsheet_player_id IS NOT NULL"
    ).fetchall()
    squad_names = {pid: name for pid, name, _ in squad_rows if name}
    roles = {pid: role for pid, _, role in squad_rows if role}

    def master_match(alias: str) -> str | None:
        if clean_key(alias) in exact_master:
            return exact_master[clean_key(alias)]
        raw_parts = alias.split()
        alias_parts = tokens(alias)
        if len(alias_parts) < 2:
            return None
        surname = alias_parts[-1]
        initial_parts = []
        for raw, lower in zip(raw_parts[:-1], alias_parts[:-1]):
            if raw.isupper():
                initial_parts.extend(lower)
            else:
                initial_parts.append(lower[0])
        alias_initials = "".join(initial_parts)
        candidates = []
        for row in master_rows:
            full_parts = tokens(row["player_name"])
            if not full_parts or full_parts[-1] != surname:
                continue
            full_initials = "".join(part[0] for part in full_parts[:-1])
            if alias_initials and (full_initials.startswith(alias_initials) or alias_initials.startswith(full_initials)):
                candidates.append(row["player_name"])
        candidates = sorted(set(candidates))
        return candidates[0] if len(candidates) == 1 else None

    canonical = {
        pid: name
        for pid, name in conn.execute(
            f"SELECT player_id, player_name FROM read_parquet('{DATA / 'dim_players.parquet'}')"
        ).fetchall()
    }
    ids = conn.execute(
        f"SELECT DISTINCT mp.player_id FROM read_parquet('{DATA / 'match_players.parquet'}') mp "
        f"JOIN read_parquet('{DATA / 'matches.parquet'}') m USING(filename) "
        f"WHERE try_cast(regexp_extract(m.season, '^(\\d{{4}})', 1) AS INTEGER) BETWEEN {FIRST_SEASON} AND {LAST_SEASON} "
        "AND mp.player_id IS NOT NULL"
    ).fetchall()
    all_ids = {pid for (pid,) in ids}
    display: dict[str, str] = {}
    for pid in all_ids:
        alias = canonical.get(pid, pid)
        display[pid] = MANUAL_NAMES.get(pid) or squad_names.get(pid) or master_match(alias) or alias
    return display, roles, squad_names


def collect_players() -> list[dict]:
    conn = duckdb.connect()
    names, roles, squad_names = load_name_data(conn)
    season_sql = f"try_cast(regexp_extract(m.season, '^(\\d{{4}})', 1) AS INTEGER) BETWEEN {FIRST_SEASON} AND {LAST_SEASON}"
    base = conn.execute(
        f"""
        SELECT mp.player_id,
               min(try_cast(regexp_extract(m.season, '^(\\d{{4}})', 1) AS INTEGER)) AS first_year,
               max(try_cast(regexp_extract(m.season, '^(\\d{{4}})', 1) AS INTEGER)) AS last_year,
               count(DISTINCT try_cast(regexp_extract(m.season, '^(\\d{{4}})', 1) AS INTEGER)) AS seasons,
               count(DISTINCT mp.filename) AS matches
        FROM read_parquet('{DATA / 'match_players.parquet'}') mp
        JOIN read_parquet('{DATA / 'matches.parquet'}') m USING(filename)
        WHERE {season_sql} AND mp.player_id IS NOT NULL
        GROUP BY mp.player_id
        """
    ).fetchall()

    team_rows = conn.execute(
        f"""
        SELECT mp.player_id, mp.team, count(DISTINCT mp.filename) AS matches
        FROM read_parquet('{DATA / 'match_players.parquet'}') mp
        JOIN read_parquet('{DATA / 'matches.parquet'}') m USING(filename)
        WHERE {season_sql} AND mp.player_id IS NOT NULL
        GROUP BY mp.player_id, mp.team
        """
    ).fetchall()
    teams_by_player: dict[str, list[tuple[str, int]]] = defaultdict(list)
    for pid, team, matches in team_rows:
        teams_by_player[pid].append((team, matches))

    batter_rows = conn.execute(
        f"""
        SELECT player_id, sum(total_runs), sum(total_balls), sum(sixes), sum(fifties), sum(hundreds), max(highest_score)
        FROM read_parquet('{DATA / 'mart_batter_season_stats.parquet'}')
        WHERE try_cast(regexp_extract(season, '^(\\d{{4}})', 1) AS INTEGER) BETWEEN {FIRST_SEASON} AND {LAST_SEASON}
        GROUP BY player_id
        """
    ).fetchall()
    batting = {
        pid: {"runs": int(runs or 0), "balls": int(balls or 0), "sixes": int(sixes or 0), "fifties": int(fifties or 0),
              "hundreds": int(hundreds or 0), "high_score": int(high_score or 0)}
        for pid, runs, balls, sixes, fifties, hundreds, high_score in batter_rows
    }

    bowling_rows = conn.execute(
        f"""
        SELECT player_id, sum(wickets) AS wickets,
               sum(balls_bowled) AS balls_bowled, sum(runs_conceded) AS runs_conceded
        FROM read_parquet('{DATA / 'mart_bowler_season_stats.parquet'}')
        WHERE try_cast(regexp_extract(season, '^(\\d{{4}})', 1) AS INTEGER) BETWEEN {FIRST_SEASON} AND {LAST_SEASON}
        GROUP BY player_id
        """
    ).fetchall()
    bowling = {
        pid: {
            "wickets": int(wickets or 0),
            "economy": (6 * float(runs_conceded or 0) / int(balls_bowled)) if balls_bowled else 0.0,
        }
        for pid, wickets, balls_bowled, runs_conceded in bowling_rows
    }
    best_rows = conn.execute(
        f"""
        SELECT player_id, best_figures_wickets, best_figures_runs
        FROM read_parquet('{DATA / 'mart_bowler_season_stats.parquet'}')
        WHERE try_cast(regexp_extract(season, '^(\\d{{4}})', 1) AS INTEGER) BETWEEN {FIRST_SEASON} AND {LAST_SEASON}
        QUALIFY row_number() OVER(PARTITION BY player_id ORDER BY best_figures_wickets DESC, best_figures_runs ASC) = 1
        """
    ).fetchall()
    best_bowling = {pid: (int(w or 0), int(r or 0)) for pid, w, r in best_rows}

    players = []
    for pid, first, last, seasons, matches in base:
        team_counts = sorted(teams_by_player[pid], key=lambda item: (-item[1], item[0]))
        canonical_team_names = []
        for team_name, _ in team_counts:
            normalized = TEAM_FIX.get(team_name, team_name)
            if normalized not in canonical_team_names:
                canonical_team_names.append(normalized)
        primary = canonical_team_names[0]
        code = TEAM.get(primary, ("IPL", "#65778C", "#A9B3C0"))[0]
        bat = batting.get(pid, {"runs": 0, "balls": 0, "sixes": 0, "fifties": 0, "hundreds": 0, "high_score": 0})
        strike_rate = 100 * bat["runs"] / bat["balls"] if bat["balls"] else 0.0
        bowl = bowling.get(pid, {"wickets": 0, "economy": 0.0})
        bwkts = bowl["wickets"]
        best_w, best_r = best_bowling.get(pid, (0, 0))
        photo = {}
        if PHOTO_MANIFEST.exists():
            # The manifest is small enough to read once, then cached for the rest of this build.
            if not hasattr(collect_players, "photo_manifest"):
                collect_players.photo_manifest = json.loads(PHOTO_MANIFEST.read_text(encoding="utf-8"))
            photo = collect_players.photo_manifest.get(pid, {})
        players.append({
            "player_id": pid,
            "name": names.get(pid, pid),
            "name_source": "manual" if pid in MANUAL_NAMES else ("2026 squad profile" if pid in squad_names else "career name mapping / Cricsheet registry"),
            "primary_team": primary,
            "primary_code": code,
            "teams": canonical_team_names,
            "team_codes": [TEAM.get(t, ("IPL", "#65778C", "#A9B3C0"))[0] for t in canonical_team_names],
            "first_year": int(first),
            "last_year": int(last),
            "seasons": int(seasons),
            "matches": int(matches),
            "runs": bat["runs"],
            "strike_rate": strike_rate,
            "sixes": bat["sixes"],
            "fifties": bat["fifties"],
            "hundreds": bat["hundreds"],
            "high_score": bat["high_score"],
            "wickets": bwkts,
            "economy": bowl["economy"],
            "best_wickets": best_w,
            "best_runs": best_r,
            "portrait_path": str(ROOT / photo["photo"]) if photo.get("photo") else "",
            "portrait_source": photo.get("source", "missing"),
            "portrait_source_url": photo.get("source_url", ""),
            "portrait_source_page": photo.get("source_page", ""),
            "role_2026": roles.get(pid, ""),
        })
    featured_rank = {name.casefold(): i for i, name in enumerate(FEATURED_FIRST)}
    players.sort(key=lambda p: (
        0 if p["name"].casefold() in featured_rank else 1,
        featured_rank.get(p["name"].casefold(), 999),
        p["name"].casefold(), p["primary_code"], p["player_id"],
    ))
    return players


def fit_size(text: str, font: str, max_width: float, initial: float, minimum: float = 6.0) -> float:
    size = initial
    while size > minimum and pdfmetrics.stringWidth(text, font, size) > max_width:
        size -= 0.4
    return max(minimum, size)


def centered_text(c: canvas.Canvas, text: str, cx: float, y: float, font: str, size: float, color: str) -> None:
    c.setFillColor(HexColor(color))
    c.setFont(font, size)
    c.drawCentredString(cx, y, text)


def draw_crop_marks(c: canvas.Canvas, x: float, y: float, w: float, h: float) -> None:
    c.saveState()
    c.setStrokeColor(HexColor("#7A8591"))
    c.setLineWidth(0.35)
    off, length = 2.3, 4.2
    for xx in (x, x + w):
        for yy in (y, y + h):
            side = -1 if xx == x else 1
            vertical = -1 if yy == y else 1
            c.line(xx + side * off, yy + vertical * off, xx + side * (off + length), yy + vertical * off)
            c.line(xx + side * off, yy + vertical * off, xx + side * off, yy + vertical * (off + length))
    c.restoreState()


def draw_background(c: canvas.Canvas, x: float, y: float, team_color: str, accent: str) -> None:
    c.setFillColor(HexColor(INK))
    c.roundRect(x, y, CARD_W, CARD_H, 10, fill=1, stroke=0)
    c.saveState()
    c.setStrokeColor(HexColor(shade(team_color, INK, 0.30)))
    c.setLineWidth(0.45)
    # Tight stadium rings and the fine yard-line grid build a quiet, tactile texture.
    for i in range(5):
        inset = 12 + i * 8
        c.arc(x + inset, y + 99 + inset * 0.45, x + CARD_W - inset, y + 211 + inset * 0.45, 5, 173)
    c.setStrokeColor(HexColor(shade(accent, INK, 0.63)))
    for i in range(7):
        c.line(x + 8 + i * 28, y + 94, x + 43 + i * 28, y + 172)
    c.restoreState()

    c.saveState()
    try:
        c.setFillAlpha(0.045)
    except Exception:
        pass
    c.setFillColor(HexColor(team_color))
    c.circle(x + CARD_W * 0.5, y + 146, 48, fill=1, stroke=0)
    try:
        c.setFillAlpha(0.025)
    except Exception:
        pass
    c.setFillColor(HexColor(accent))
    c.circle(x + CARD_W * 0.5, y + 146, 33, fill=1, stroke=0)
    c.restoreState()

    c.setStrokeColor(HexColor(shade(team_color, WHITE, 0.05)))
    c.setLineWidth(0.8)
    c.roundRect(x + 4, y + 4, CARD_W - 8, CARD_H - 8, 8, fill=0, stroke=1)
    c.setFillColor(HexColor(team_color))
    c.roundRect(x + 5, y + CARD_H - 12, CARD_W - 10, 4, 2, fill=1, stroke=0)


def draw_batter(c: canvas.Canvas, x: float, y: float, team_color: str, accent: str) -> None:
    """Original geometric batter silhouette, intentionally not a real player's likeness."""
    cx, base = x + CARD_W / 2 - 3, y + 97
    c.saveState()
    c.setLineCap(1)
    c.setLineJoin(1)
    # Pitch/stumps sit behind the figure.
    c.setStrokeColor(HexColor(shade(team_color, PAPER, 0.35)))
    c.setLineWidth(1.1)
    c.line(x + 124, base - 1, x + 153, base - 1)
    for sx in (x + 130, x + 137, x + 144):
        c.line(sx, base, sx, base + 17)
    # A single highlight ring implies motion without using a photograph.
    c.setStrokeColor(HexColor(shade(accent, INK, 0.18)))
    c.setLineWidth(0.75)
    c.arc(x + 35, base + 14, x + 142, base + 91, 205, 245)
    c.arc(x + 28, base + 7, x + 152, base + 102, 12, 110)
    # Bat and hands.
    c.setStrokeColor(HexColor(accent))
    c.setLineWidth(7)
    c.line(cx + 20, base + 51, cx + 49, base + 81)
    c.setStrokeColor(HexColor(PAPER))
    c.setLineWidth(2.2)
    c.line(cx + 19, base + 50, cx + 24, base + 55)
    c.setStrokeColor(HexColor(shade(accent, PAPER, 0.35)))
    c.setLineWidth(0.8)
    for i in range(4):
        c.line(cx + 43 + i * 1.5, base + 75 + i * 1.5, cx + 48 + i * 1.5, base + 70 + i * 1.5)
    # Head, helmet and face guard.
    c.setFillColor(HexColor(PAPER))
    c.circle(cx - 8, base + 66, 8, fill=1, stroke=0)
    c.setFillColor(HexColor(team_color))
    c.wedge(cx - 17, base + 65, cx + 1, base + 84, 12, 164, fill=1, stroke=0)
    c.setStrokeColor(HexColor(PAPER))
    c.setLineWidth(1.5)
    c.line(cx - 1, base + 65, cx + 5, base + 58)
    c.line(cx + 2, base + 65, cx + 8, base + 59)
    # Torso is cut from a few confident polygons.
    p = c.beginPath()
    p.moveTo(cx - 14, base + 55)
    p.lineTo(cx + 2, base + 58)
    p.lineTo(cx + 18, base + 48)
    p.lineTo(cx + 14, base + 26)
    p.lineTo(cx - 9, base + 22)
    p.lineTo(cx - 20, base + 39)
    p.close()
    c.setFillColor(HexColor(PAPER))
    c.drawPath(p, fill=1, stroke=0)
    # Arms crossing into the swing.
    c.setStrokeColor(HexColor(PAPER))
    c.setLineWidth(8.2)
    c.line(cx - 12, base + 50, cx + 12, base + 46)
    c.line(cx + 12, base + 46, cx + 21, base + 51)
    c.setStrokeColor(HexColor(team_color))
    c.setLineWidth(2.0)
    c.line(cx - 11, base + 48, cx + 10, base + 44)
    # Leg guards and stride.
    c.setStrokeColor(HexColor(PAPER))
    c.setLineWidth(10)
    c.line(cx - 4, base + 24, cx - 21, base + 7)
    c.line(cx + 8, base + 25, cx + 24, base + 7)
    c.setLineWidth(4.5)
    c.line(cx - 23, base + 6, cx - 11, base + 6)
    c.line(cx + 20, base + 6, cx + 32, base + 6)
    c.setStrokeColor(HexColor(shade(team_color, PAPER, 0.15)))
    c.setLineWidth(2)
    c.line(cx - 8, base + 20, cx - 18, base + 9)
    c.line(cx + 5, base + 20, cx + 18, base + 9)
    # Ball and short motion trails.
    c.setStrokeColor(HexColor(accent))
    c.setLineWidth(1.1)
    c.line(x + 129, base + 76, x + 144, base + 84)
    c.line(x + 126, base + 72, x + 141, base + 80)
    c.setFillColor(HexColor(accent))
    c.circle(x + 148, base + 86, 3.3, fill=1, stroke=0)
    c.restoreState()


def draw_card(c: canvas.Canvas, x: float, y: float, player: dict, serial: int, total: int) -> None:
    team = player["primary_team"]
    code, team_color, accent = TEAM.get(team, ("IPL", "#65778C", "#A9B3C0"))
    draw_background(c, x, y, team_color, accent)
    cx = x + CARD_W / 2

    # Header stamp and edition.
    c.setFillColor(HexColor(team_color))
    c.circle(x + 19, y + CARD_H - 23, 10.5, fill=1, stroke=0)
    centered_text(c, "B", x + 19, y + CARD_H - 26.2, BLACK, 10, PAPER)
    c.setFillColor(HexColor(PAPER))
    c.setFont(BOLD, 6.6)
    c.drawString(x + 34, y + CARD_H - 21, "BOUNDARY  /  IPL ARCHIVE")
    c.setFillColor(HexColor(MUTED))
    c.setFont(REGULAR, 5.6)
    c.drawString(x + 34, y + CARD_H - 31, "2015-2026   •   PLAYER CARD")
    c.setFont(BOLD, 6.1)
    c.drawRightString(x + CARD_W - 10, y + CARD_H - 21, f"{serial:03d} / {total}")

    # Name gets a dedicated high-contrast plaque.
    name = player["name"].upper()
    name = name.replace("’", "'")
    max_w = CARD_W - 24
    if pdfmetrics.stringWidth(name, BLACK, 17) <= max_w:
        centered_text(c, name, cx, y + CARD_H - 58, BLACK, 17, PAPER)
    else:
        words = name.split()
        if len(words) >= 2:
            lines = []
            current = ""
            for word in words:
                test = f"{current} {word}".strip()
                if current and pdfmetrics.stringWidth(test, BLACK, 13.5) > max_w:
                    lines.append(current)
                    current = word
                else:
                    current = test
            if current:
                lines.append(current)
            lines = lines[:2]
            for i, line in enumerate(lines):
                size = fit_size(line, BLACK, max_w, 13.5, 10.0)
                centered_text(c, line, cx, y + CARD_H - 52 - i * 15, BLACK, size, PAPER)
        else:
            size = fit_size(name, BLACK, max_w, 17, 8.5)
            centered_text(c, name, cx, y + CARD_H - 58, BLACK, size, PAPER)

    # Franchise title.
    display_team = team.upper()
    size = fit_size(display_team, BOLD, CARD_W - 30, 7.4, 5.6)
    c.setFillColor(HexColor(INK_2))
    c.roundRect(x + 12, y + CARD_H - 88, CARD_W - 24, 15, 4, fill=1, stroke=0)
    c.setStrokeColor(HexColor(shade(team_color, INK, 0.18)))
    c.setLineWidth(0.45)
    c.roundRect(x + 12, y + CARD_H - 88, CARD_W - 24, 15, 4, fill=0, stroke=1)
    centered_text(c, display_team, cx, y + CARD_H - 81, BOLD, size, shade(team_color, PAPER, 0.38))
    codes = player["team_codes"]
    visible_codes = codes[:4]
    if len(codes) > 4:
        visible_codes = visible_codes[:3] + [f"+{len(codes)-3}"]
    history = "  /  ".join(visible_codes)

    # Player portrait sits inside a framed broadcast-style window.
    photo_x, photo_y, photo_w, photo_h = x + 30, y + 84, 120, 76
    c.setFillColor(HexColor("#02070D"))
    c.roundRect(photo_x - 2, photo_y - 2, photo_w + 4, photo_h + 4, 6, fill=1, stroke=0)
    if player.get("portrait_path") and Path(player["portrait_path"]).is_file():
        c.drawImage(player["portrait_path"], photo_x, photo_y, width=photo_w, height=photo_h, mask="auto")
    else:
        c.setFillColor(HexColor("#0A1421"))
        c.rect(photo_x, photo_y, photo_w, photo_h, fill=1, stroke=0)
        # On cards without a sourced portrait, retain the original vector player icon.
        c.saveState()
        c.translate(photo_x - 20, photo_y - 77)
        c.scale(0.8, 0.8)
        draw_batter(c, 0, 0, team_color, accent)
        c.restoreState()
    c.saveState()
    try:
        c.setFillAlpha(0.78)
    except Exception:
        pass
    c.setFillColor(HexColor(INK))
    c.rect(photo_x + 1, photo_y + 1, photo_w - 2, 12, fill=1, stroke=0)
    c.rect(photo_x + 1, photo_y + photo_h - 9, photo_w - 2, 8, fill=1, stroke=0)
    c.restoreState()
    c.setStrokeColor(HexColor(shade(team_color, WHITE, 0.35)))
    c.setLineWidth(0.8)
    c.roundRect(photo_x, photo_y, photo_w, photo_h, 5, fill=0, stroke=1)
    centered_text(c, f"{player['first_year']}-{player['last_year']}  ·  {player['seasons']} SEASONS", cx, photo_y + 4, BOLD, 5.4, PAPER)
    history_size = fit_size(f"FRANCHISES  {history}", REGULAR, photo_w - 8, 5.2, 4.0)
    centered_text(c, f"FRANCHISES  {history}", cx, photo_y + photo_h - 7, REGULAR, history_size, PAPER)

    # Eight season-window stats in a compact two-row scoreboard.
    px, py, pw, ph = x + 9, y + 8, CARD_W - 18, 72
    c.setFillColor(HexColor(INK_2))
    c.roundRect(px, py, pw, ph, 7, fill=1, stroke=0)
    c.setStrokeColor(HexColor(shade(team_color, WHITE, 0.30)))
    c.setLineWidth(0.45)
    c.roundRect(px + 0.5, py + 0.5, pw - 1, ph - 1, 6.5, fill=0, stroke=1)
    for column in range(1, 4):
        c.line(px + pw * column / 4, py + 5, px + pw * column / 4, py + ph - 5)
    c.line(px + 6, py + ph / 2, px + pw - 6, py + ph / 2)
    stat_rows = [
        [("MATCHES", f"{player['matches']:,}"), ("RUNS", f"{player['runs']:,}"),
         ("SR", f"{player['strike_rate']:.1f}" if player["strike_rate"] else "-"), ("SIXES", f"{player['sixes']:,}")],
        [("WICKETS", f"{player['wickets']:,}"), ("ECON", f"{player['economy']:.2f}" if player["economy"] else "-"),
         ("HIGH SCORE", f"{player['high_score']}" if player["high_score"] else "-"),
         ("BEST BOWL", f"{player['best_wickets']}/{player['best_runs']}" if player["best_wickets"] else "-")],
    ]
    for row, values in enumerate(stat_rows):
        label_y = py + (ph - 11 if row == 0 else 26)
        value_y = py + (43 if row == 0 else 8)
        for column, (label, value) in enumerate(values):
            sx = px + pw * (column + 0.5) / 4
            centered_text(c, label, sx, label_y, REGULAR, 4.6, MUTED)
            size = fit_size(value, BLACK, pw / 4 - 5, 10.2, 6.8)
            centered_text(c, value, sx, value_y, BLACK, size, PAPER)


def draw_card_back(c: canvas.Canvas, x: float, y: float) -> None:
    c.saveState()
    c.setFillColor(HexColor("#0A1726"))
    c.roundRect(x, y, CARD_W, CARD_H, 10, fill=1, stroke=0)
    c.setStrokeColor(HexColor("#A98544"))
    c.setLineWidth(1.0)
    for inset in (8, 13, 19):
        c.roundRect(x + inset, y + inset, CARD_W - 2 * inset, CARD_H - 2 * inset, 7, fill=0, stroke=1)
    cx, cy = x + CARD_W / 2, y + CARD_H / 2
    c.setStrokeColor(HexColor("#D8B76F"))
    c.setLineWidth(0.8)
    for radius in (24, 33, 43, 55):
        c.circle(cx, cy, radius, fill=0, stroke=1)
    # Four-way symmetric ball-and-seam insignia.
    c.setFillColor(HexColor("#B62031"))
    c.circle(cx, cy + 1, 27, fill=1, stroke=0)
    c.setStrokeColor(HexColor("#F4F0E8"))
    c.setLineWidth(1.5)
    c.arc(cx - 18, cy - 20, cx + 18, cy + 22, 48, 84)
    c.arc(cx - 18, cy - 20, cx + 18, cy + 22, 228, 84)
    c.arc(cx - 20, cy - 18, cx + 22, cy + 18, 138, 84)
    c.arc(cx - 20, cy - 18, cx + 22, cy + 18, 318, 84)
    centered_text(c, "BOUNDARY", cx, cy + 67, BLACK, 13, PAPER)
    centered_text(c, "IPL PLAYER ARCHIVE", cx, cy - 68, BOLD, 7, "#D8B76F")
    centered_text(c, "2015  -  2026", cx, cy - 81, REGULAR, 6, MUTED)
    c.setFillColor(HexColor("#D8B76F"))
    for dx, dy in ((0, 94), (0, -94), (66, 0), (-66, 0)):
        c.saveState()
        c.translate(cx + dx, cy + dy)
        c.rotate(45)
        c.rect(-3, -3, 6, 6, fill=1, stroke=0)
        c.restoreState()
    c.setStrokeColor(HexColor("#A98544"))
    c.roundRect(x + 4, y + 4, CARD_W - 8, CARD_H - 8, 8, fill=0, stroke=1)
    c.restoreState()


def draw_page_grid(c: canvas.Canvas, page_num: int, label: str) -> list[tuple[float, float]]:
    grid_w = COLS * CARD_W + (COLS - 1) * GAP
    grid_h = ROWS * CARD_H + (ROWS - 1) * GAP
    left = (PAGE_W - grid_w) / 2
    bottom = (PAGE_H - grid_h) / 2
    c.setFillColor(HexColor("#485563"))
    c.setFont(BOLD, 6.2)
    c.drawString(left, PAGE_H - 20, "BOUNDARY  /  IPL PLAYER ARCHIVE")
    c.setFont(REGULAR, 5.8)
    c.drawRightString(PAGE_W - left, PAGE_H - 20, label)
    c.setStrokeColor(HexColor("#C8CDD2"))
    c.setLineWidth(0.45)
    c.line(left, PAGE_H - 27, PAGE_W - left, PAGE_H - 27)
    c.setFont(REGULAR, 5.7)
    c.setFillColor(HexColor("#6D7882"))
    c.drawString(left, 17, "PRINT AT 100%  ·  CARD SIZE 2.5 × 3.5 IN  ·  TRIM ON OUTER EDGE")
    c.drawRightString(PAGE_W - left, 17, f"SHEET {page_num:02d}")
    coords = []
    for row in range(ROWS):
        for col in range(COLS):
            xx = left + col * (CARD_W + GAP)
            yy = PAGE_H - bottom - CARD_H - row * (CARD_H + GAP)
            coords.append((xx, yy))
    return coords


def draw_cover(c: canvas.Canvas, total: int, seasons: int, franchise_count: int) -> None:
    c.setFillColor(HexColor("#07111E"))
    c.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)
    c.saveState()
    c.setStrokeColor(HexColor("#172A3E"))
    c.setLineWidth(0.7)
    for i in range(9):
        c.arc(-100 + i * 17, 260 + i * 7, PAGE_W + 100 - i * 12, PAGE_H + 170 - i * 13, 196, 160)
    c.restoreState()
    c.setFillColor(HexColor("#D8B76F"))
    c.roundRect(46, PAGE_H - 82, 47, 3, 1.5, fill=1, stroke=0)
    c.setFillColor(HexColor("#EEEAE1"))
    c.setFont(BOLD, 10)
    c.drawString(46, PAGE_H - 111, "THE BOUNDARY ARCHIVE")
    c.setFont(BLACK, 30)
    c.drawString(43, PAGE_H - 158, "IPL PLAYER")
    c.drawString(43, PAGE_H - 195, "CARDS")
    c.setFillColor(HexColor("#D8B76F"))
    c.setFont(BLACK, 28)
    c.drawString(44, PAGE_H - 239, "2015 - 2026")

    # Hero illustration and stadium disc.
    cx, cy = PAGE_W / 2 + 48, PAGE_H * 0.49
    c.saveState()
    try:
        c.setFillAlpha(0.25)
    except Exception:
        pass
    c.setFillColor(HexColor("#C9213B"))
    c.circle(cx, cy, 126, fill=1, stroke=0)
    try:
        c.setFillAlpha(0.60)
    except Exception:
        pass
    c.setFillColor(HexColor("#091829"))
    c.circle(cx, cy, 101, fill=1, stroke=0)
    c.restoreState()
    for radius in (87, 94, 111, 125):
        c.setStrokeColor(HexColor("#6A5260" if radius != 94 else "#D8B76F"))
        c.setLineWidth(0.8 if radius != 94 else 1.2)
        c.circle(cx, cy, radius, fill=0, stroke=1)
    # Batter icon scaled to cover display.
    c.saveState()
    c.translate(cx - CARD_W / 2, cy - CARD_H / 2)
    c.scale(1.16, 1.16)
    draw_batter(c, 0, 0, "#A9263E", "#D8B76F")
    c.restoreState()

    c.setFillColor(HexColor("#EEEAE1"))
    c.setFont(BLACK, 25)
    c.drawString(46, 200, f"{total}")
    c.setFont(BOLD, 9)
    c.setFillColor(HexColor("#D8B76F"))
    c.drawString(47, 184, "UNIQUE PLAYER CARDS")
    c.setFillColor(HexColor("#A7B4C2"))
    c.setFont(REGULAR, 8)
    c.drawString(47, 164, f"{seasons} seasons  ·  {franchise_count} franchises")
    c.drawString(47, 151, "Season-window stats, franchise history and")
    c.drawString(47, 139, "player portraits in a collector-card format.")
    c.setStrokeColor(HexColor("#304153"))
    c.line(46, 119, PAGE_W - 46, 119)
    c.setFillColor(HexColor("#E6E9EC"))
    c.setFont(REGULAR, 7.2)
    c.drawString(46, 99, "MATCHES  ·  RUNS  ·  SR  ·  SIXES  ·  WICKETS  ·  ECON  ·  HS  ·  BBI")
    c.setFillColor(HexColor("#8291A0"))
    c.setFont(REGULAR, 6.4)
    c.drawString(46, 73, "Standard poker-size fronts. Print the deck duplex on the long edge.")
    c.drawString(46, 60, "Not affiliated with or endorsed by BCCI or the IPL.")
    c.drawString(46, 47, "Data: Cricsheet (ODbL) · Name reference: iplrecords.com (CC BY 4.0).")
    c.showPage()


def write_index(players: list[dict]) -> None:
    path = OUT / "IPL_Player_Card_Index_2015-2026.csv"
    fields = ["card_no", "player", "primary_franchise", "franchise_history", "first_season", "last_season", "seasons", "matches", "runs", "strike_rate", "sixes", "wickets", "economy", "high_score", "best_bowling", "fifties", "hundreds", "portrait_file", "portrait_source_page", "portrait_source_image", "2026_roster_role", "name_source"]
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        for i, p in enumerate(players, 1):
            best = f"{p['best_wickets']}/{p['best_runs']}" if p["best_wickets"] else ""
            writer.writerow({
                "card_no": f"{i:03d}", "player": p["name"], "primary_franchise": p["primary_team"],
                "franchise_history": ", ".join(p["teams"]), "first_season": p["first_year"],
                "last_season": p["last_year"], "seasons": p["seasons"], "matches": p["matches"],
                "runs": p["runs"], "strike_rate": f"{p['strike_rate']:.2f}" if p["strike_rate"] else "",
                "sixes": p["sixes"], "wickets": p["wickets"],
                "economy": f"{p['economy']:.2f}" if p["economy"] else "",
                "high_score": p["high_score"], "best_bowling": best,
                "fifties": p["fifties"], "hundreds": p["hundreds"],
                "portrait_file": p["portrait_path"], "portrait_source_page": p["portrait_source_page"],
                "portrait_source_image": p["portrait_source_url"],
                "2026_roster_role": p["role_2026"], "name_source": p["name_source"],
            })


def write_photo_sources(players: list[dict]) -> None:
    path = OUT / "IPL_Player_Card_Photo_Sources_2015-2026.csv"
    fields = ["card_no", "player", "photo_file", "source_page", "image_url", "source"]
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        for i, p in enumerate(players, 1):
            if p["portrait_path"]:
                writer.writerow({
                    "card_no": f"{i:03d}", "player": p["name"], "photo_file": p["portrait_path"],
                    "source_page": p["portrait_source_page"], "image_url": p["portrait_source_url"],
                    "source": p["portrait_source"],
                })


def build_pdfs(players: list[dict]) -> None:
    total = len(players)
    franchises = len({team for p in players for team in p["teams"]})
    sheets = (total + PER_PAGE - 1) // PER_PAGE
    cover_path = OUT / "IPL_Player_Cards_2015-2026_Printable.pdf"
    front_path = OUT / "IPL_Player_Cards_2015-2026_Fronts_Only.pdf"
    sample_path = OUT / "IPL_Player_Cards_Sample_Sheet.pdf"

    # Duplex print-ready deck: cover + blank reverse, then matched front/back sheets.
    c = canvas.Canvas(str(cover_path), pagesize=A4, pageCompression=1)
    c.setTitle("IPL Player Cards 2015-2026 - Printable Deck")
    c.setAuthor("Boundary Archive")
    c.setSubject(f"{total} original IPL player cards, one per player in match lineups during 2015-2026")
    draw_cover(c, total, LAST_SEASON - FIRST_SEASON + 1, franchises)
    c.showPage()  # blank back for the cover when printing duplex
    for sheet in range(sheets):
        coords = draw_page_grid(c, sheet + 1, "PLAYER FRONTS")
        start = sheet * PER_PAGE
        for pos, (x, y) in enumerate(coords):
            idx = start + pos
            draw_crop_marks(c, x, y, CARD_W, CARD_H)
            if idx < total:
                draw_card(c, x, y, players[idx], idx + 1, total)
        c.showPage()
        backs = draw_page_grid(c, sheet + 1, "CARD BACKS  ·  FLIP ON LONG EDGE")
        for x, y in backs:
            draw_crop_marks(c, x, y, CARD_W, CARD_H)
            draw_card_back(c, x, y)
        c.showPage()
    c.save()

    # Simple version for front-only printing, with a cover followed by all card fronts.
    c = canvas.Canvas(str(front_path), pagesize=A4, pageCompression=1)
    c.setTitle("IPL Player Cards 2015-2026 - Fronts Only")
    c.setAuthor("Boundary Archive")
    draw_cover(c, total, LAST_SEASON - FIRST_SEASON + 1, franchises)
    for sheet in range(sheets):
        coords = draw_page_grid(c, sheet + 1, "PLAYER FRONTS")
        start = sheet * PER_PAGE
        for pos, (x, y) in enumerate(coords):
            idx = start + pos
            draw_crop_marks(c, x, y, CARD_W, CARD_H)
            if idx < total:
                draw_card(c, x, y, players[idx], idx + 1, total)
        c.showPage()
    c.save()

    # One-page proof sheet for a quick on-screen preview.
    c = canvas.Canvas(str(sample_path), pagesize=A4, pageCompression=1)
    c.setTitle("IPL Player Cards - Sample Sheet")
    coords = draw_page_grid(c, 1, "SAMPLE CARDS")
    for i, (x, y) in enumerate(coords):
        draw_crop_marks(c, x, y, CARD_W, CARD_H)
        if i < total:
            draw_card(c, x, y, players[i], i + 1, total)
    c.save()


def write_readme(players: list[dict]) -> None:
    photo_count = sum(bool(p["portrait_path"]) for p in players)
    (OUT / "README.md").write_text(
        f"""# IPL Player Cards, 2015–2026

Printable collectible-card deck with **{len(players)} unique players**. Each player card uses a 2.5 × 3.5 inch front, laid out 9-up on A4 sheets.

## Files

- `IPL_Player_Cards_2015-2026_Printable.pdf` — cover, then matching front/back pages for duplex printing. Choose **100% / actual size** and **flip on long edge**.
- `IPL_Player_Cards_2015-2026_Fronts_Only.pdf` — cover and front sheets for single-sided printing.
- `IPL_Player_Card_Index_2015-2026.csv` — searchable names, franchise history, and card stats.
- `IPL_Player_Card_Photo_Sources_2015-2026.csv` — portrait source pages and direct image URLs by card.
- `IPL_Player_Cards_Sample_Sheet.pdf` — first nine cards as a preview.

## Scope and method

One card is made per Cricsheet player identifier listed in an IPL match lineup during seasons 2015–2026. The season window is inclusive. The cards show appearances, runs, batting strike rate, sixes, wickets, bowling economy, highest score, and best bowling figures accumulated within that window. Strike rate and economy are calculated from total runs/balls faced and runs conceded/balls bowled respectively. A player who appeared for multiple franchises receives one card; the primary color is based on their most appearances in the window. The first sheet spotlights nine well-known players; the remaining cards follow alphabetically. The CSV index contains the card numbers. A name is expanded from the available player registry/profile sources where possible; when a source only provides a short match name, the registry form is retained rather than guessed.

Player portraits are placed on {photo_count} of {len(players)} cards; cards without an available sourced image retain the vector silhouette. Image source pages and direct URLs are listed in the photo sources CSV. Portrait copyright and usage rights remain with their respective owners; review permissions before commercial reuse. The deck is not an official IPL or BCCI product.

## Data sources and licenses

- Ball-by-ball and lineup data: [Cricsheet IPL data](https://cricsheet.org/downloads/), ODbL 1.0. Attribution: “IPL data from Cricsheet, licensed under the ODbL.” The data used for this deck is a derivative database; see the [ODbL terms](https://opendatacommons.org/licenses/odbl/1-0/).
- Full display-name cross-reference for 2008–2025: [IPL Player Career Progression dataset](https://github.com/amar08007/ipl-career-dataset), CC BY 4.0; attribution to iplrecords.com as specified by its README.
- 2026 profile names and roles: [IPL Analytics Data](https://github.com/aadi-jn/indian-premier-league), sourced from Cricsheet and public ESPNcricinfo squad listings. Cricsheet is the upstream source for player identifiers and match records.
- Player portraits: ESPNcricinfo, team/profile pages, and editorial cricket outlets as individually listed in `IPL_Player_Card_Photo_Sources_2015-2026.csv`.

The source snapshot is static. Check the linked sources for later corrections or updated records.
""",
        encoding="utf-8",
    )


def main() -> None:
    players = collect_players()
    write_index(players)
    write_photo_sources(players)
    build_pdfs(players)
    write_readme(players)
    print(f"players={len(players)}")
    print(f"sheets={(len(players) + PER_PAGE - 1) // PER_PAGE}")
    print(f"first={players[0]['name']} last={players[-1]['name']}")
    print(f"photos={sum(bool(p['portrait_path']) for p in players)}/{len(players)}")
    print(f"sample={[(p['name'],p['matches'],p['runs'],p['strike_rate'],p['wickets'],p['economy']) for p in players[:5]]}")
    for path in sorted(OUT.iterdir()):
        print(f"{path.name}: {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
