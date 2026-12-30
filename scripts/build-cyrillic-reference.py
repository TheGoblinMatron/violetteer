"""Check conversion proposals against a read-only First Class snapshot.

Run with python3 scripts/build-cyrillic-reference.py /path/to/avml.db
The output contains only names already present in the proposal CSV.
"""
from collections import defaultdict
import csv
import json
from pathlib import Path
import sqlite3
import sys

root = Path(__file__).resolve().parents[1]
source = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + "?mode=ro", uri=True)
source.text_factory = lambda value: value.decode("utf-8", "replace")
by_name = defaultdict(list)
for number, name, english in source.execute("SELECT RecNum, Name, EngTrans FROM ml"):
    if name:
        by_name[name.strip().replace("^", "'")].append((number, (english or "").strip().replace("^", "'")))

reference = {}
with (root / "cyrillic_conversion_proposals.csv").open(encoding="utf-8-sig") as proposals:
    for row in csv.DictReader(proposals):
        name = row["Current Name (Latin)"]
        matches = by_name[name]
        # Two pairs have duplicate Latin names. Distinguish the source rows by translation.
        if len(matches) > 1:
            matches = [pair for pair in matches if pair[1] == row["English Translation"]]
        if len(matches) != 1 or matches[0][0] in reference:
            raise ValueError(f"Check source for {name!r} before continuing")
        reference[matches[0][0]] = [name, row["Proposed Name (Cyrillic)"]]

output = root / "server/data/first-class-names.json"
lines = [f'  "{number}": {json.dumps(names, ensure_ascii=False)}'
         for number, names in sorted(reference.items())]
output.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")
