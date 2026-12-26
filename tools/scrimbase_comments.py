#!/usr/bin/env python3
"""The comments ScrimBase's match pages had, on those matches' pages, by request: tools/scrimbase_comments.json, match id here ->
[nick, player's page here or null, country, date, text]. tools/export_archive.py calls add() at the end of every export."""
import json
import sys
from pathlib import Path

from merge_players import now

ROOT = Path(__file__).resolve().parent.parent
MATCHES = 1000  # as in export_archive.py


def add(out):
    texts = json.loads((ROOT / 'tools' / 'scrimbase_comments.json').read_text(encoding='utf-8'))
    n = 0
    for mid, said in texts.items():
        f = out / 'm' / f'{int(mid) % MATCHES}.json'
        shard = json.loads(f.read_text(encoding='utf-8'))
        if mid not in shard:
            continue
        rows = [[nick, now(out, pl) if pl else None, land, None, None, when, html] for nick, pl, land, when, html in said]
        shard[mid].setdefault('cup', {'lineups': [], 'report': None, 'comments': []})['comments'] = rows
        f.write_text(json.dumps(shard, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        n += 1
    print(f'ScrimBase comments: on {n} matches')
    return n


if __name__ == '__main__':
    add(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'mockups' / 'data')
