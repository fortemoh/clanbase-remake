#!/usr/bin/env python3
"""Export the scraped ClanBase MOHAA dataset into small JSON files for the archive pages.

Reads  data/clanbase-mohaa/clanbase-mohaa.sqlite  (built by scraper/build.py)
Writes mockups/data/  (served next to the pages; the pages fetch only what they show)

    index.json            totals, matches per year, every ladder and cup
    l/<lid>.json          one ladder or cup: info, rules, ranking snapshots, latest matches
    lm/<lid>-<year>.json  a ladder's matches for one year
    c/<cid % 500>.json    clans, sharded: profile, standings, roster, matches
    m/<wid % 1000>.json   matches, sharded
    p/<n % 200>.json      players, sharded by person or membership id
    search-clans.json     [cid, name, tag, country, matches, other names?] for the search page
    search-players.json   [player id, nick, country, clans]

Left out on purpose: game-server addresses (match pages, and IPs clans typed into the maps,
homepage or IRC fields), and anything the scraper already skipped (real names, e-mail,
IM numbers, clan notes).
"""
import json
import re
import shutil
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / 'data' / 'clanbase-mohaa' / 'clanbase-mohaa.sqlite'
OUT = ROOT / 'mockups' / 'data'

CLAN_SHARDS, MATCH_SHARDS, PLAYER_SHARDS = 500, 1000, 200
RECENT = 50
JUNK_NAMES = {'Non-Existent Domain', 'www.clanbase.com'}


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


IP = re.compile(r'\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b')


def maps_text(m):
    """Clans sometimes typed the game server's address into the maps field: drop it."""
    return re.sub(r'\s*/\s*$', '', IP.sub('', m or '')).strip(' ,/')


def no_ip(v):
    return None if v and IP.search(v) else v


def player_shard(player_id):
    return int(player_id.split(':')[1]) % PLAYER_SHARDS


def wayback(sources, sid):
    s = sources.get(sid)
    return s['url'] if s else None


def ladder_name(row, extra):
    """Some captures gave the browser's error title instead of the ladder's name."""
    name, short = row['name'] or '', extra.get('short_name')
    year = (row['first_capture'] or '')[:4]
    if name in JUNK_NAMES:
        intro = ((extra.get('rules') or {}).get('chapters') or {}).get('Introduction') or ['']
        m = re.search(r'apply to (MoH:?AA [^,]+?) but', intro[0])
        return m.group(1).replace('MoH:AA', 'MoHAA') if m else f'MoHAA ladder #{row["lid"]}'
    if name.startswith('None - '):
        return f'{short or name[7:]} ({year})' if year else (short or name[7:])
    return name


MAP_ALIASES = [
    (r'^(the )?(bridge|brigde|brige|brdge|bridg|bridhe|birdge|breidge|brdige)$', 'The Bridge'),
    (r'^(the )?hunt$', 'The Hunt'),
    (r'^v2( rocket( facil(ity)?)?| base| facility)?$', 'V2 Rocket Facility'),
    (r'^(st\.? ?renan)$', 'St. Renan'),
    (r'^omaha( beach)?$', 'Omaha Beach'),
    (r'^crossroads?$', 'Crossroads'),
    (r'^v2 ?shelter$', 'V2 Shelter'),
    (r'^(vsuk-)?abbey$', 'VSUK Abbey'),
    (r'^remagen$', 'Remagen'),
    (r'^stalingrad$', 'Stalingrad'),
]


def norm_map(m):
    m = m.strip().lower()
    for pat, name in MAP_ALIASES:
        if re.match(pat, m):
            return name
    return None


def top_maps(map_counts):
    total = Counter()
    for m, n in (map_counts or {}).items():
        name = norm_map(m)
        if name:
            total[name] += n
    return total.most_common(8)


def when(t):
    return datetime.fromisoformat(t.replace('Z', '+00:00')).timestamp()


def pair_snapshots(by_t):
    """Group a ladder's ranking captures into snapshots.

    The main ranking page (tab "active") makes a snapshot. A page-2 capture (ranks 41+)
    joins the main page saved within 7 days of it; a hibernation list joins the nearest
    ranking within 60 days (one list per snapshot, the closest wins). Captures with
    no partner become snapshots of their own.
    """
    main, page2, hyb = {}, {}, {}
    for t, rows in by_t.items():
        for x in rows:
            (hyb if x['tab'] == 'hibernating' else main if x['tab'] == 'active' else page2).setdefault(t, []).append(x)
    out = {t: {'t': t, 'rows': list(xs), 'hyb': None} for t, xs in main.items()}

    def nearest(t, pool, days):
        best = min(pool, key=lambda m: abs(when(m) - when(t)), default=None)
        return best if best is not None and abs(when(best) - when(t)) <= days * 86400 else None

    for t, xs in sorted(page2.items()):
        m = nearest(t, list(main), 7)
        if m:
            seen = {x['cid'] for x in out[m]['rows']}
            out[m]['rows'] += [x for x in xs if x['cid'] not in seen]
        else:
            out[t] = {'t': t, 'rows': list(xs), 'hyb': None}
    ranked = list(out)  # main pages and page-2 pages that had no main page near them
    claims = sorted(((abs(when(m) - when(t)), t, m) for t in hyb for m in [nearest(t, ranked, 60)] if m), key=lambda c: c[0])
    placed = set()
    for _, t, m in claims:
        if out[m]['hyb'] is None:
            out[m]['hyb'] = {'t': t, 'rows': hyb[t]}
            placed.add(t)
    for t in hyb:
        if t not in placed:
            out[t] = {'t': t, 'rows': [], 'hyb': {'t': t, 'rows': hyb[t]}}
    for snap in out.values():
        snap['rows'].sort(key=lambda x: (x['rank'] is None, x['rank'] or 0))
        if snap['hyb']:
            snap['hyb']['rows'].sort(key=lambda x: -(x['rating'] or 0))
    return [out[t] for t in sorted(out)]


def result_for(m, cid):
    r = (m['result'] or '').split(' ')[0]
    if r == 'draw':
        return 'd'
    if r in ('clan1', 'clan2'):
        won = (r == 'clan1') == (m['clan1_cid'] == cid)
        return 'w' if won else 'l'
    return ''


def main():
    if not DB.exists():
        sys.exit(f'missing {DB}: run scraper/build.py first')
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    q = lambda sql, *a: db.execute(sql, a).fetchall()

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    sources = {r['id']: {'t': r['timestamp'], 'url': r['url']} for r in q('select * from sources')}

    # --- clans: names first, every other table refers to them
    clan_rows = {r['cid']: r for r in q('select * from clans')}
    clan_extra = {cid: json.loads(r['extra'] or '{}') for cid, r in clan_rows.items()}

    # A few captures were error pages whose title the scraper took as the clan name:
    # use the name other clans' match lists gave that clan most often instead.
    listed = defaultdict(Counter)
    for r in q('select clan1_cid, clan1_name, clan2_cid, clan2_name from matches'):
        for cid, name in ((r[0], r[1]), (r[2], r[3])):
            if name and name not in JUNK_NAMES:
                listed[cid][name] += 1
    fixed = {}
    for cid, r in clan_rows.items():
        if r['name'] in JUNK_NAMES:
            fixed[cid] = listed[cid].most_common(1)[0][0] if listed[cid] else (r['tag'] or f'Clan #{cid}')

    def clan_label(cid, fallback=None):
        if cid in fixed:
            return fixed[cid]
        if fallback in JUNK_NAMES:
            fallback = None
        r = clan_rows.get(cid)
        if r is not None:
            return r['name'] or fallback or r['tag'] or f'Clan #{cid}'
        return fallback or f'Clan #{cid}'

    # --- ladders
    ladders = {}
    for r in q('select * from ladders'):
        e = json.loads(r['extra'] or '{}')
        ladders[r['lid']] = (r, e, ladder_name(r, e))

    matches = q('select * from matches order by date is null, date, wid')
    by_ladder = defaultdict(list)
    by_clan = defaultdict(list)
    years = Counter()
    for m in matches:
        by_ladder[m['lid']].append(m)
        by_clan[m['clan1_cid']].append(m)
        by_clan[m['clan2_cid']].append(m)
        if m['date']:
            years[m['date'][:4]] += 1

    rankings = defaultdict(lambda: defaultdict(list))
    hibernating = defaultdict(dict)  # cid -> lid -> latest hibernation-list row
    for r in q('select * from rankings order by lid, snapshot, rank'):
        rankings[r['lid']][r['snapshot']].append(r)
        if r['tab'] == 'hibernating':
            hibernating[r['cid']][r['lid']] = r
    snapshots = {lid: pair_snapshots(by_t) for lid, by_t in rankings.items()}

    def rank_row(x):
        return [x['rank'], x['cid'], clan_label(x['cid'], x['clan_name']), x['tag'], x['country'],
                x['rating'], x['wins'], x['losses'], x['draws'], x['streak'], x['activity_30d'],
                x['nr1_since'] if x['rank'] == 1 else None,  # page-2 parses put another date here
                x['cup_group'], x['rounds']]

    def snap_src(rows):
        return wayback(sources, rows[0]['source_id']) if rows else None

    def match_row(m):
        """Compact row for match lists: [wid, date, c1, n1, c2, n2, s1, s2, result, maps, detail]."""
        detail = 1 if m['extra'] and '"detail"' in m['extra'] else 0
        return [m['wid'], m['date'], m['clan1_cid'], clan_label(m['clan1_cid'], m['clan1_name']),
                m['clan2_cid'], clan_label(m['clan2_cid'], m['clan2_name']),
                m['score1_raw'] if m['score1'] is None else m['score1'],
                m['score2_raw'] if m['score2'] is None else m['score2'],
                (m['result'] or ''), maps_text(m['maps']), detail]

    index_ladders = []
    for lid, (r, e, name) in sorted(ladders.items()):
        lm = by_ladder.get(lid, [])
        my = Counter(m['date'][:4] for m in lm if m['date'])
        snaps = snapshots.get(lid, [])
        span = sorted(set(my) | {s['t'][:4] for s in snaps})
        region = r['region'] or ('International' if r['kind'] == 'cup' else None)
        index_ladders.append({
            'id': lid, 'name': name, 'kind': r['kind'], 'region': region,
            'series': r['cup_series'], 'size': r['team_size'],
            'from': span[0] if span else (r['first_capture'] or '')[:4] or None,
            'to': span[-1] if span else (r['last_capture'] or '')[:4] or None,
            'matches': len(lm), 'snaps': len(snaps), 'clans': r['clans_total'],
        })

        snap_out = [{'t': sn['t'], 'src': snap_src(sn['rows']), 'rows': [rank_row(x) for x in sn['rows']],
                     'hyb': {'t': sn['hyb']['t'], 'src': snap_src(sn['hyb']['rows']),
                             'rows': [rank_row(x) for x in sn['hyb']['rows']]} if sn['hyb'] else None}
                    for sn in snaps]

        sups = {}
        for s in q('select * from ladder_supervisors where lid=? order by seen', lid):
            sups[s['nick']] = s['role']
        rules = e.get('rules') or {}
        holder = r['record_holder_cid']
        dump(OUT / 'l' / f'{lid}.json', {
            'id': lid, 'name': name, 'kind': r['kind'], 'region': region, 'series': r['cup_series'],
            'size': r['team_size'], 'platform': r['platform'], 'started': r['started'], 'irc': r['irc'],
            'record': r['rank1_record'],
            'holder': {'cid': holder, 'name': clan_label(holder, e.get('record_holder_name'))} if holder else None,
            'clans': r['clans_total'], 'active': r['active_clans'],
            'first': r['first_capture'], 'last': r['last_capture'],
            'sups': [{'nick': n, 'role': role} for n, role in sups.items()],
            'map_pool': rules.get('map_pool') or [], 'settings': rules.get('server_settings') or [],
            'chapters': {k: v for k, v in (rules.get('chapters') or {}).items() if k != 'Introduction'},
            'map_pools': e.get('map_pools') or [], 'top_maps': top_maps(e.get('map_counts')),
            'match_years': dict(sorted(my.items())), 'match_total': len(lm),
            'recent': [match_row(m) for m in sorted((m for m in lm if m['date']), key=lambda m: m['date'], reverse=True)[:RECENT]],
            'snaps': snap_out, 'src': wayback(sources, r['source_id']),
        })
        per_year = defaultdict(list)
        for m in lm:
            per_year[m['date'][:4] if m['date'] else 'undated'].append(match_row(m))
        for y, rows in per_year.items():
            dump(OUT / 'lm' / f'{lid}-{y}.json', rows[::-1])

    # --- clans
    roster = defaultdict(list)
    for r in q('select * from roster order by leader desc, nick collate nocase'):
        roster[r['cid']].append(r)
    clan_ladders = defaultdict(set)
    for r in q('select cid, lid from clan_ladders'):
        clan_ladders[r['cid']].add(r['lid'])

    shards = defaultdict(dict)
    search_clans = []
    for cid, r in clan_rows.items():
        e = clan_extra[cid]
        standings = defaultdict(list)
        for s in e.get('standings', []):
            standings[s['lid']].append(s)
        ladders_out = []
        hib = hibernating.get(cid, {})
        for lid in set(standings) | clan_ladders[cid] | set(hib):
            ss = sorted(standings.get(lid, []), key=lambda s: s['snapshot'])
            last = ss[-1] if ss else {}
            best = min((s['rank'] for s in ss if s.get('rank')), default=None)
            name = ladders[lid][2] if lid in ladders else f'Ladder #{lid}'
            h = hib.get(lid)
            if h is not None and (h['snapshot'] > (last.get('snapshot') or '')):
                # last seen in the hibernation list: show that rating and record
                last = {'rank': None, 'rating': h['rating'], 'wins': h['wins'], 'losses': h['losses'],
                        'draws': h['draws'], 'snapshot': last.get('snapshot')}
            ladders_out.append([lid, name, best, last.get('rank'), last.get('rating'), last.get('wins'),
                                last.get('losses'), last.get('draws'), len(ss),
                                (ss[0]['snapshot'][:10] if ss else None), (last.get('snapshot') or '')[:10] or None,
                                h['snapshot'][:10] if h is not None else None])
        ladders_out.sort(key=lambda x: (x[2] is None, x[2] or 0, -(x[8])))

        ms = []
        for m in sorted(by_clan.get(cid, []), key=lambda m: (m['date'] or '', m['wid']), reverse=True):
            mine = m['clan1_cid'] == cid
            opp = m['clan2_cid'] if mine else m['clan1_cid']
            oname = m['clan2_name'] if mine else m['clan1_name']
            s1 = m['score1'] if m['score1'] is not None else m['score1_raw']
            s2 = m['score2'] if m['score2'] is not None else m['score2_raw']
            ms.append([m['wid'], m['date'], m['lid'], opp, clan_label(opp, oname),
                       s1 if mine else s2, s2 if mine else s1, result_for(m, cid), maps_text(m['maps'])])

        # ClanBase wrapped outside links in its own redirect (cvs.php?url=...).
        homepage = re.sub(r'^https?://(www\.)?clanbase(\.ggl)?\.com/cvs\.php\?url=', '', r['homepage'] or '').strip()
        if not homepage or re.match(r'^(https?://)?(www\.)?clanbase(\.ggl)?\.com/?$', homepage):
            homepage = None
        shards[cid % CLAN_SHARDS][cid] = {
            'name': clan_label(cid), 'tag': r['tag'], 'country': r['country'], 'irc': no_ip(r['irc']),
            'home': no_ip(homepage), 'founded': r['founded'], 'modified': r['last_modified'],
            'profile': bool(r['profile_captured']),
            'names': [n for n in e.get('names_seen', []) if n not in (clan_label(cid), r['tag']) and n not in JUNK_NAMES],
            'awards': e.get('awards', []),
            'ladders': ladders_out,
            'roster': [[x['hid'] and f'hid:{x["hid"]}' or (x['pid'] and f'pid:{x["pid"]}'), x['nick'], x['country'],
                        x['squad'], x['leader'], x['status'], (x['first_seen'] or '')[:10], (x['last_seen'] or '')[:10]]
                       for x in roster.get(cid, [])],
            'matches': ms,
            'src': wayback(sources, r['source_id']),
            'archived': (sources.get(r['source_id']) or {}).get('t') if r['profile_captured'] else None,
        }
        aka = ' | '.join(shards[cid % CLAN_SHARDS][cid]['names'])
        search_clans.append([cid, clan_label(cid), r['tag'], r['country'], len(ms)] + ([aka] if aka else []))
    for n, d in shards.items():
        dump(OUT / 'c' / f'{n}.json', d)
    search_clans.sort(key=lambda x: -x[4])
    dump(OUT / 'search-clans.json', search_clans)

    # --- matches
    mshards = defaultdict(dict)
    for m in matches:
        e = json.loads(m['extra'] or '{}')
        d = e.get('detail') or {}
        res = d.get('result') or {}
        media = []
        for u in json.loads(m['media'] or '[]'):
            u = re.sub(r'^https?://www\.clanbase\.com/cvs\.php\?url=www\.clanbase\.com/img\.php\?url=', '', u)
            if not u.startswith('http'):
                u = 'http://www.clanbase.com/' + u.lstrip('/')
            media.append(u)
        mshards[m['wid'] % MATCH_SHARDS][m['wid']] = {
            'lid': m['lid'], 'lname': ladders[m['lid']][2] if m['lid'] in ladders else None,
            'date': m['date'], 'date_raw': e.get('date_raw'),
            'c1': m['clan1_cid'], 'n1': clan_label(m['clan1_cid'], m['clan1_name']),
            'c2': m['clan2_cid'], 'n2': clan_label(m['clan2_cid'], m['clan2_name']),
            's1': m['score1'] if m['score1'] is not None else m['score1_raw'],
            's2': m['score2'] if m['score2'] is not None else m['score2_raw'],
            'result': m['result'], 'p1': m['points1'], 'p2': m['points2'], 'maps': maps_text(m['maps']),
            'media': media,
            'detail': {'time': d.get('date'), 'size': d.get('team_size'), 'rules': d.get('rules') or {},
                       'text': res.get('text')} if d else None,
            'src': wayback(sources, m['source_id']),
        }
    for n, d in mshards.items():
        dump(OUT / 'm' / f'{n}.json', d)

    # --- players
    pshards = defaultdict(dict)
    search_players = []
    for r in q('select * from players'):
        e = json.loads(r['extra'] or '{}')
        mem = [{'cid': x['cid'], 'clan': clan_label(x['cid'], x.get('clan_name')), 'nick': x.get('nick'),
                'squad': x.get('squad'), 'status': x.get('status'),
                'first': (x.get('first_seen') or '')[:10], 'last': (x.get('last_seen') or '')[:10]}
               for x in e.get('memberships', [])]
        pshards[player_shard(r['player_id'])][r['player_id']] = {
            'nick': r['nick'], 'country': r['country'],
            'nicks': [n for n in e.get('nicks', []) if n != r['nick']], 'clans': mem,
            'src': wayback(sources, r['source_id']),
        }
        search_players.append([r['player_id'], r['nick'], r['country'], len(mem)])
    for n, d in pshards.items():
        dump(OUT / 'p' / f'{n}.json', d)
    search_players.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(OUT / 'search-players.json', search_players)

    snaps_total = sum(len(v) for v in snapshots.values())
    dates = [m['date'] for m in matches if m['date']]
    dump(OUT / 'index.json', {
        'totals': {'ladders': sum(1 for x in index_ladders if x['kind'] == 'ladder'),
                   'cups': sum(1 for x in index_ladders if x['kind'] == 'cup'),
                   'clans': len(clan_rows), 'profiles': sum(1 for r in clan_rows.values() if r['profile_captured']),
                   'matches': len(matches), 'match_pages': sum(1 for m in matches if m['extra'] and '"detail"' in m['extra']),
                   'players': len(search_players), 'snapshots': snaps_total,
                   'first': min(dates)[:10], 'last': max(dates)[:10]},
        'years': dict(sorted(years.items())),
        'ladders': index_ladders,
        'top_clans': search_clans[:12],
    })

    files = list(OUT.rglob('*.json'))
    size = sum(f.stat().st_size for f in files)
    print(f'wrote {len(files)} files, {size / 1e6:.1f} MB, to {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
