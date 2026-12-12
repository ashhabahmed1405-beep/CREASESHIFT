"""Aggregate regulation IPL innings by Cricsheet person ID and calendar year."""
import csv
import json
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
import duckdb

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "source"
INDEX = ROOT / "output/IPL_Player_Card_Index_2008-2026.csv"


def build():
    legacy = json.loads((ROOT / "game/data/legacy-player-ids.json").read_text())
    old = {r["card_no"]: r for r in csv.DictReader((ROOT / "output/IPL_Player_Card_Index_2015-2026.csv").open(encoding="utf-8-sig"))}
    people = dict(duckdb.connect().execute("select identifier,name from read_parquet(?)", [str(SOURCE / "ipl-analytics-data/people.parquet")]).fetchall())
    totals = defaultdict(Counter)
    teams = defaultdict(Counter)
    seasons = defaultdict(set)
    highest, best, aliases = {}, {}, {}
    with zipfile.ZipFile(SOURCE / "ipl_json.zip") as archive:
        for file in archive.namelist():
            if not file.endswith(".json"):
                continue
            match = json.loads(archive.read(file))
            info = match["info"]
            year = int(info["dates"][0][:4])
            if not 2008 <= year <= 2026:
                continue
            registry = info["registry"]["people"]
            lineup = {registry[n]: t for t, names in info["players"].items() for n in names}
            aliases.update({v:k for k,v in registry.items()})
            for innings in match["innings"]:
                if innings.get("super_over"):
                    continue
                batting = innings["team"]
                fielding = next(t for t in info["teams"] if t != batting)
                scores, spells = Counter(), defaultdict(Counter)
                for over in innings["overs"]:
                    for d in over["deliveries"]:
                        batter, bowler = registry[d["batter"]], registry[d["bowler"]]
                        lineup.update({batter:batting, registry[d["non_striker"]]:batting, bowler:fielding})
                        runs, extras = d["runs"], d.get("extras", {})
                        scores[batter] += runs["batter"]
                        totals[batter]["runs"] += runs["batter"]
                        totals[batter]["faced"] += "wides" not in extras
                        totals[batter]["sixes"] += runs["batter"] == 6 and not d.get("non_boundary") and not runs.get("non_boundary")
                        spell = spells[bowler]
                        spell["balls"] += not ("wides" in extras or "noballs" in extras)
                        spell["conceded"] += runs["batter"] + extras.get("noballs",0) + extras.get("wides",0)
                        spell["wickets"] += sum(w["kind"] in {"bowled","caught","caught and bowled","lbw","stumped","hit wicket"} for w in d.get("wickets",[]))
                for pid, score in scores.items():
                    highest[pid] = max(highest.get(pid,0), score)
                    totals[pid]["fifties"] += 50 <= score < 100
                    totals[pid]["hundreds"] += score >= 100
                for pid, spell in spells.items():
                    totals[pid].update(spell)
                    best[pid] = max(best.get(pid,(-1,0)), (spell["wickets"], -spell["conceded"]))
            for pid, team in lineup.items():
                teams[pid][team] += 1
                seasons[pid].add(year)
    ids = dict(legacy)
    for pid in sorted(teams.keys()-ids.keys()):
        ids[pid] = f"{len(ids)+1:03}"
    fields = list(next(iter(old.values())))
    historical_names = defaultdict(list)
    with (SOURCE / "ipl_players_master_2008_2025.csv").open() as master:
        for row in csv.DictReader(master):
            key = (row["player_name"].split()[-1].casefold(), int(float(row["career_runs"] or 0)), int(float(row["career_wickets"] or 0)))
            historical_names[key].append(row["player_name"])
    photos = json.loads((SOURCE / "player-photos/manifest.json").read_text())
    with INDEX.open("w",newline="",encoding="utf-8-sig") as out:
        writer = csv.DictWriter(out,fields)
        writer.writeheader()
        for pid in sorted(teams,key=ids.get):
            card = old.get(ids[pid],{}).copy()
            stats, years = totals[pid], seasons[pid]
            franchises = [t for t,_ in teams[pid].most_common()]
            name = card.get("player") or people.get(pid) or aliases[pid]
            if pid not in legacy and max(years) < 2015:
                key = (name.split()[-1].casefold(), stats["runs"], stats["wickets"])
                matches = [n for n in historical_names[key] if n[0].casefold() == name[0].casefold()]
                if len(matches) == 1:
                    name = matches[0]
            photo = photos.get(pid,{})
            card.update(card_no=ids[pid],player=name, primary_franchise=franchises[0],franchise_history=", ".join(franchises),first_season=min(years),last_season=max(years),seasons=len(years),matches=sum(teams[pid].values()),runs=stats["runs"],sixes=stats["sixes"],wickets=stats["wickets"],high_score=highest.get(pid,""),strike_rate=100*stats["runs"]/stats["faced"] if stats["faced"] else "",economy=6*stats["conceded"]/stats["balls"] if stats["balls"] else "",best_bowling=f"{best[pid][0]}/{-best[pid][1]}" if pid in best else "",fifties=stats["fifties"],hundreds=stats["hundreds"])
            if not card.get("portrait_file") and photo.get("photo"):
                card.update(portrait_file=photo["photo"],portrait_source_page=photo.get("source_page") or photo.get("source_url"))
            writer.writerow(card)
    return INDEX
