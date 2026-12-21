#!/usr/bin/env python3
"""Merge player pages of the same person in the exported archive (mockups/data), by request.

To merge two more: add a line to PLAYER_MERGES and run this. tools/export_archive.py calls merge() at the
end of every export; players merged already are skipped, so running it again changes nothing.

The kept page gets the other's nicknames, clans and games. Member lists, forum posts and clan logs link to
it, a clan lists the person once, and the other page becomes {"moved": id}, which the pages and the backend
follow. If someone holds the other page on the live site, move their row in the claims table too.
"""
import json
import re
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
# page that goes -> page that stays
PLAYER_MERGES = {
    'hid:3273584': 'hid:2363860',  # Reyalz (illskillz^, GHANDI) into reyalz (scotty)
    # Four Swedes who played together in SCRiNiUM and luRkisar!, each with a page per clan
    'pid:4144602': 'hid:1495430', 'pid:1707257': 'hid:1495430',  # OrSLA
    'pid:4084903': 'pid:4159146', 'pid:1878464': 'pid:4159146',  # Zahn
    'pid:1707244': 'pid:3026323',  # kavlevpuppelarn
    'pid:3024852': 'hid:1351673', 'pid:1483975': 'hid:1351673',  # ironphoenix
    'hid:3014732': 'hid:2914420',  # #aKa.SnideR (2008) into SnideR
    # eU Gaming's members known by their nick only (its log), by request: into their page from European Unit
    'pid:9000157': 'hid:1495430',  # OrSLA
    'pid:9000159': 'hid:1011719',  # TiTaN
    'pid:2373202': 'hid:1011719', 'pid:2710853': 'hid:1011719',  # TiTaN in #reality (2004) and #|R->| Reloaded ™ (2004-2005), by request
    # MoffenMoller, also mrcl and MRCL, by request: into the page with both nicks (piet friet)
    'pid:1737676': 'hid:2729922', 'pid:2708533': 'hid:2729922',  # #|R->| Reloaded ™ (2003, 2004-2005)
    'pid:4875703': 'hid:2729922', 'pid:5135379': 'hid:2729922',  # MyGspot Gaming (2006)
    'pid:5422915': 'hid:2729922',  # [DF] Dutch Fubar (2007), and Forte's mrcl
    'pid:5708866': 'hid:2729922',  # MRCL in wouew (2007)
    'pid:9000162': 'hid:2729922',  # mrcl in eU Gaming
    'pid:9000178': 'hid:1274995',  # Rammstein, the British one (pid:4555244 is Hungarian)
    'pid:6031391': 'hid:2551240', 'pid:2599280': 'hid:2551240', 'pid:6011068': 'hid:2551240',  # ZaZu
    'hid:3085060': 'hid:2680556',  # [ rem1x.pk3 ] into remix
}


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def shard(out, player):
    return out / 'p' / f'{int(player.split(":")[1]) % 200}.json'


def one_player(out, gone, kept):
    pages = {f: load(f) for f in {shard(out, gone), shard(out, kept)}}
    A, B = pages[shard(out, kept)].get(kept), pages[shard(out, gone)].get(gone)
    if not A or not B:
        sys.exit(f'no page for {kept if not A else gone}')
    if 'moved' in B:
        return False
    both = set(A.get('games') or []) & set(B.get('games') or [])
    seen = {A['nick'].lower()}
    nicks = []
    for n in [*A['nicks'], B['nick'], *B['nicks']]:
        if n.lower() not in seen:
            seen.add(n.lower())
            nicks.append(n)
    A['nicks'] = nicks
    A['country'] = A['country'] or B['country']
    A['games'] = [g for g in ('aa', 'sh') if g in (A.get('games') or []) + (B.get('games') or [])]
    clans = {c['cid']: c for c in A['clans']}
    for c in B['clans']:
        if c['cid'] in clans:  # in both: once, from the first to the last time seen
            mine = clans[c['cid']]
            mine['first'] = min(filter(None, (mine['first'], c['first'])), default=None)
            mine['last'] = max(filter(None, (mine['last'], c['last'])), default=None)
        else:
            A['clans'].append(c)
    pages[shard(out, gone)][gone] = {'moved': kept}
    for f, page in pages.items():
        dump(f, page)

    rows = load(out / 'search-players.json')  # [player id, nick, country, clans, other nicks?]
    for r in rows:
        if r[0] == kept:
            r[2], r[3] = r[2] or A['country'], len(A['clans'])
    dump(out / 'search-players.json', [r for r in rows if r[0] != gone])

    for f in (out / 'c').glob('*.json'):  # member lists: the person once, under the kept page's nick if listed so
        text = f.read_text(encoding='utf-8')
        if f'"{gone}"' not in text and f'"{kept}"' not in text:
            continue
        clans = load(f)
        for C in clans.values():
            roster = C.get('roster') or []
            for r in roster:
                r[0] = kept if r[0] == gone else r[0]
                if r[0] == kept and not r[2]:
                    r[2] = A['country']  # a list without flags (a clan's log) gets the kept page's
            mine = [r for r in roster if r[0] == kept]
            if not mine:
                continue
            stays = next((r for r in mine if r[1].lower() == A['nick'].lower()), mine[0])
            C['roster'] = [r for r in roster if r[0] != kept or r is stays]
        dump(f, clans)

    for f in [*(out / 'forum').glob('*.json'), *(out / 'log').glob('*.json'), *(out / 'm').glob('*.json'), *out.glob('forum-index*.json')]:
        text = f.read_text(encoding='utf-8')
        if re.search(rf'{gone}(?!\d)', text):
            f.write_text(re.sub(rf'{gone}(?!\d)', kept, text), encoding='utf-8')

    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):  # one player fewer
        if g in both and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] -= 1
            dump(out / name, idx)
    print(f"{gone} into {kept}: {A['nick']}, {len(A['clans'])} clans, also known as {', '.join(A['nicks'])}")
    return True


def merge(out=DATA):
    for gone, kept in PLAYER_MERGES.items():
        one_player(out, gone, kept)


if __name__ == '__main__':
    merge(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
