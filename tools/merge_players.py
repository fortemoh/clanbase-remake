#!/usr/bin/env python3
"""Merge player pages of the same person in the exported archive (mockups/data), by request.

To merge two more: add a line to PLAYER_MERGES and run this. tools/export_archive.py calls merge() at the
end of every export; players merged already are skipped, so running it again changes nothing.

MEMBERSHIP_MOVES moves some clans of one page to another instead. The kept page gets the other's nicknames, clans and games. Member lists, forum posts and clan logs link to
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
    'pid:4698795': 'hid:2694596',  # Linkie in sCREW (2006), Finnish like him, by request
    'pid:9000155': 'hid:2694596',  # Linkie in eU Gaming (2005, from its log), by request
    # eU Gaming's other members (known from its log by nick only), by request: into their page with the same nick and,
    # where one person had several pages, the others with the same nick and flag, often in the same clans as other eU players
    'pid:9000161': 'hid:1379368',  # lolindir
    'pid:9000163': 'hid:1817367', 'pid:2134716': 'hid:1817367',  # Appel007, also in Reloaded (2003)
    'pid:9000166': 'hid:2817701', 'pid:5871644': 'hid:2817701',  # raKa-, also #UnforGiven Multigaming (2007)
    'pid:9000168': 'hid:2372500', 'pid:3672935': 'hid:2372500', 'pid:5557981': 'hid:2372500',  # DruliStankovic: High Five, tactical mechanism
    'pid:9000181': 'hid:2881386', 'pid:5436647': 'hid:2881386',  # ThUg-, also [DF] Dutch Fubar (2007)
    'pid:9000183': 'hid:2615839', 'pid:5110788': 'hid:2615839', 'pid:5744777': 'hid:2615839', 'pid:6044769': 'hid:2615839',  # maniak (Italy)
    'pid:9000184': 'hid:2182364',  # stekhousE
    'pid:9000185': 'hid:1273988',  # Kimosabe*
    'pid:9000158': 'hid:2937509', 'pid:3211069': 'hid:2937509', 'pid:5136695': 'hid:2937509',  # MasterM (Germany), later JIMMY
    'pid:9000176': 'pid:3639903',  # Bull^
    'pid:9000180': 'hid:1626935', 'pid:2449034': 'hid:1626935',  # Thompson (UK), also in Reloaded (2003)
    'pid:9000189': 'pid:2754647',  # Woima (Finland)
    'pid:9000172': 'pid:3753196',  # RaCheEnGeL!, also in Reloaded (2004)
    'pid:9000179': 'hid:2104143', 'pid:2926297': 'hid:2104143',  # Sleepy (zoOky), also in Demolition Recon Squad (2004) with MasterM
    'pid:9000187': 'hid:2181583',  # uK.Synergy: Synergy
    # illusioN (Portugal), by request: his smaller pages from 2006-2008 into his main one
    'hid:1476116': 'hid:2041916',  # dead (2008)
    'pid:4967502': 'hid:2041916',  # Old Skool (2006)
    'pid:5174131': 'hid:2041916',  # Los Hermanos (2006)
    'pid:5341708': 'hid:2041916',  # mb|illusioN in OWNED BY INSPECTOR GADGET! (2006)
    'pid:9000178': 'hid:1274995',  # Rammstein, the British one (pid:4555244 is Hungarian)
    'pid:6031391': 'hid:2551240', 'pid:2599280': 'hid:2551240', 'pid:6011068': 'hid:2551240',  # ZaZu
    'hid:3085060': 'hid:2680556',  # [ rem1x.pk3 ] into remix
    # daNny, British, by request: into the page his account on the site holds
    'pid:3731477': 'pid:3491955', 'pid:3437040': 'pid:3491955', 'pid:3725985': 'pid:3491955', 'hid:3051566': 'pid:3491955',
    # Same nick, written the same, in the same clan and the same country: one person with a page per membership.
    # Found by search, merged by request (69 sets); a page someone holds on the site, or a ClanBase account, stays.
    'hid:3289616': 'hid:2500633',  # $eba
    'hid:3399817': 'hid:2894207',  # $n@ke
    'hid:3174453': 'hid:2745712',  # *BOBO*
    'pid:2361639': 'pid:2361636',  # -[FPS]-Pvt.Winstoned
    'pid:2342302': 'pid:2342300',  # <{ABC}> DutcHFusioN
    'pid:2202819': 'pid:2202817', 'pid:2202820': 'pid:2202817',  # [LRRP] Buck Wild
    'pid:2202759': 'pid:2202757', 'pid:2202762': 'pid:2202757',  # [LRRP] Courage
    'pid:2202733': 'pid:2202732', 'pid:2202736': 'pid:2202732', 'pid:2202739': 'pid:2202732',  # [LRRP] Falco
    'pid:2202795': 'pid:2202794', 'pid:2202796': 'pid:2202794',  # [LRRP] MAc
    'pid:4565362': 'hid:2274453', 'pid:5124912': 'hid:2274453',  # [O]rb!t@|
    'pid:4529972': 'pid:4346380',  # [SAS] Kaloz
    'pid:2339571': 'hid:2881536',  # Aquiles
    'pid:3839617': 'pid:3638473',  # b[!]ertje.oX
    'pid:4667527': 'hid:2612756',  # Blood@ngel - zZz
    'pid:4124083': 'pid:4025030',  # boerke
    'pid:2191770': 'pid:2191766', 'pid:2191771': 'pid:2191766', 'pid:2191772': 'pid:2191766',  # Bosko_Buha
    'pid:3152258': 'pid:3043520',  # Burr
    'pid:2221300': 'hid:1677931', 'pid:2707509': 'hid:1677931',  # D-M@nic
    'pid:5618628': 'pid:5597845',  # drypek
    'hid:2971634': 'hid:2776426',  # Eddy*
    'hid:2850762': 'hid:2735236',  # FDCP_Brandweer
    'hid:3037452': 'hid:2686448',  # FDCP_Skelet-NL
    'hid:3083044': 'hid:2944209',  # FDCP_tofastl
    'pid:5118663': 'hid:2430460',  # fum4n
    'pid:3507921': 'pid:3498187',  # GaUcHe
    'hid:2937854': 'hid:2525259',  # gifty
    'pid:3087965': 'pid:2499996',  # GraVeDigGer
    'pid:4531028': 'pid:3088090',  # GreyZ
    'pid:3992759': 'pid:3992757',  # HansKlossLublin
    'pid:5203303': 'pid:4692588',  # Hatebreed
    'pid:5021884': 'hid:2137636',  # I3uNnY^
    'pid:5419564': 'hid:2041916',  # illusioN
    'hid:2629299': 'hid:2751689',  # insaNe! >
    'pid:4501889': 'hid:2398005',  # jjwTje^
    'pid:5160415': 'hid:2270096',  # Killer_Vedder
    'hid:3399815': 'hid:2899125',  # Kopersky
    'pid:2045679': 'hid:2092618', 'pid:2729245': 'hid:2092618',  # lt.w00x
    'pid:1737683': 'hid:1520683', 'pid:2707365': 'hid:1520683', 'pid:3438182': 'hid:1520683',  # muSSolini
    'pid:5839164': 'pid:4827755',  # Nacho
    'pid:3549116': 'pid:3549113',  # Ninja- (>)
    'pid:9000029': 'pid:3146612',  # nOnline
    'hid:16711713': 'hid:2965005', 'pid:5804644': 'hid:2965005',  # ofeR^
    'pid:1932436': 'hid:2323395',  # PikkOn
    'pid:3372991': 'pid:2531074',  # pMaN^
    'pid:9000038': 'pid:5305671',  # Pris0wneR!
    'hid:3100444': 'hid:2313983',  # Pulse
    'pid:5806245': 'pid:5494032',  # record
    'pid:4689154': 'hid:1956380',  # RelaX
    'hid:3427716': 'hid:3146012',  # rolex
    'pid:2735950': 'hid:2400337', 'pid:3812071': 'hid:2400337',  # Sco)2pioN
    'pid:6014414': 'pid:5914385',  # Silence^
    'pid:2920214': 'pid:2302088',  # Sparkles
    'pid:5890751': 'pid:5890749',  # SugarComa*
    'pid:4664712': 'pid:2707481',  # Superman3000
    'pid:2775674': 'hid:1759743', 'pid:2024748': 'hid:1759743',  # Supervision
    'pid:9000035': 'pid:5170157',  # Survivant
    'pid:3833383': 'pid:3833382',  # Timo
    'pid:3604807': 'pid:3551374',  # Tony Montana
    'hid:2944732': 'hid:2784157',  # torrente
    # not toxiside in The pers0wnages Clan at the end of 2005 (pid:9000033): pid:5283347 (2006-2007) proved to be illusioN's
    # account, and both were in the clan in 2005
    'pid:5118664': 'hid:2396635',  # toxjee
    'pid:5933000': 'pid:5442924',  # tut1stRuKt
    'pid:4581345': 'hid:2606441',  # vitunhullu
    'pid:2239722': 'pid:2221293',  # WATERDOG
    'hid:3117588': 'hid:2830230',  # Wolfwood
    'hid:3418168': 'hid:2602440',  # zyzi3k^
    'pid:1737652': 'hid:2154478', 'pid:2707404': 'hid:2154478',  # |=BHC=|Ubermensch
    'hid:2517104': 'hid:1459620',  # |AoW| AEROX
    'pid:3538988': 'hid:2309017',  # |I| quick^
    # Named by request after the data cleanup
    'pid:4681229': 'hid:2647486',  # mchn > XPl@yer in Machinae Supremacy (2005): pstN
    'pid:5114074': 'hid:2033314',  # spurgu in Machinae Supremacy (2006, listed as Dutch): the Finnish one
    'pid:5807117': 'hid:2937806',  # Sir HaGi.uK^ in No_OBs Fa(c)tory (2007, listed as Faroese): the British one
    # SuN (Dutch) and Sleepy (German) of eU Gaming: both were in "I see a?" together in 2004, under these flags
    'pid:9000169': 'pid:2643728', 'pid:2998751': 'hid:2104143',
    # eU Gaming's members and the players with their nick and flag in other clans
    'pid:4421855': 'hid:1949834', 'hid:2245109': 'hid:1949834',  # MaXI (Sweden)
    'pid:4783335': 'pid:3551374', 'pid:3530570': 'pid:3551374', 'pid:5346307': 'pid:3551374', 'pid:3825539': 'pid:3551374',  # Tony Montana (Netherlands)
    'pid:5052938': 'hid:2583621', 'pid:4335946': 'hid:2583621',  # Loke (Finland)
    'pid:4925862': 'hid:2544644',  # chuck norris (UK)
    'pid:5974635': 'hid:2937806', 'pid:3815299': 'hid:2937806',  # Sir HaGi.uK^ in #UnforGiven (2007) and XL (2005)
    'pid:2069890': 'hid:2033314',  # Spurgu in Extreme Hippies (2003)
    'pid:3696109': 'hid:2979034',  # tr4st` in non' ReaLiTy (2005): Thor (Germany), by request
    # Members of national teams who had a page for each of the team's accounts, by request
    'pid:4779787': 'hid:2402441',  # Best.de (Germany)
    'pid:4864261': 'hid:2391468',  # DuecE (Germany)
    'pid:4102922': 'hid:2576244',  # freestyler (Germany), as Freestyler
    'pid:4109762': 'hid:2290858',  # Hartkecks (Germany), as Hartkecks.de
    'pid:4952208': 'pid:5063221',  # HonK (Germany), as HONK
    'pid:4815270': 'hid:2425113',  # gzuz^ (Germany), as Korupted >
    'pid:4962193': 'hid:2490212',  # locdog.de (Germany)
    'pid:4851837': 'pid:4109767',  # RoyaL.de (Germany)
    'pid:4813296': 'hid:2268483',  # schmahlhans (Germany)
    'pid:4148386': 'pid:4827687',  # uNdue (Germany), as undue
    'pid:3348011': 'hid:1957809',  # brazilero (Israel), as -isR.brazilero-
    'pid:4693256': 'hid:2309811',  # coolY^ (Israel)
    'pid:3348019': 'hid:2382044',  # killer inc. :O! (Israel), as killer inc.
    'pid:4518779': 'hid:2560976',  # Rasheed (Israel)
    'pid:4690918': 'hid:2397491',  # Royi (Israel)
    'pid:3664854': 'hid:2071656',  # ShooT (Israel)
    'pid:3352653': 'hid:2140189',  # Yoav (Israel), as -isR.Yoav-
    'pid:4838922': 'hid:2809205',  # anaphel (France)
    'pid:4789452': 'hid:2323634',  # Vash (France)
    'pid:4837938': 'hid:2830230',  # Wolfwood (France), as Wolfwood!
    'pid:4773694': 'hid:2713766',  # Granny (Switzerland)
    'pid:3203885': 'hid:2442510',  # kn0x^ (Switzerland), as -kn0X.[+]
    'pid:4861981': 'hid:2939479',  # S@rdos (Switzerland), as S@rDoS
    'pid:4152737': 'hid:2324198',  # BeTa (Sweden)
    'pid:3058488': 'hid:1351673',  # ironphoenix (Sweden)
    'pid:4153969': 'hid:2051202',  # zoorz (Sweden)
    'pid:4179522': 'hid:2465145',  # -Assasin.! (Romania), as Assasin
    'pid:3648291': 'hid:2486035',  # Euu (Romania)
    'pid:3649797': 'hid:2514812',  # sa7te (Romania)
    'pid:3647694': 'hid:2488799',  # Sogard (Romania)
    'pid:3648429': 'hid:2485330',  # tyler (Romania)
    'pid:3043056': 'hid:3106938',  # jebacina (Slovenia), as jebacina...
    'hid:2612809': 'hid:3100718',  # Hunter (Germany)
    'pid:4147960': 'hid:2578917',  # mr.morpheus! (Germany), as morpheus
    'pid:4102904': 'pid:4836169',  # shaa (Germany), as sha
    'pid:4693643': 'hid:3024045',  # Shorty (Israel), as Shorty's^
    'hid:2482355': 'hid:2898489',  # RaGnAr (Belgium)
    'hid:2126324': 'hid:2743646',  # alkic1 (Slovenia), as alki¢1
    'pid:1028486': 'hid:908589',  # ..::*ToAsStEr*::.. [FOH] into [FSC] To@sStEr, both on one account on the live site, by request
    'pid:2005181': 'hid:908589', 'pid:1936555': 'hid:908589',  # ... and *To@sster* (FOH, 2003) and *To@sStEr* (Eat Shit And Die, 2004), Belgian too
    # Players of FORCES OF HONOR with a page for each of the clan's two accounts, by request: Zi69ion, Miller, SiLLy KiLLeR, Vinnie
    'pid:1982294': 'pid:1088381', 'pid:2006073': 'pid:1097248', 'pid:2575086': 'pid:1517561', 'pid:2524022': 'pid:1340243',
    # Gr1m- (Belgium), by request: into the page back on the live site; not 'stb. grim' and Grim Reaper
    'pid:3344415': 'hid:2206564', 'pid:5460912': 'hid:2206564', 'pid:5708977': 'hid:2206564', 'pid:5465882': 'hid:2206564',
    'pid:5061029': 'hid:2532270',  # Princey ^ into eo.frog, both on one account on the live site, by request
    'pid:5080670': 'hid:2833549',  # Code ^ into Code^: twice in Blackened once its two accounts are one
    # Twice in #UnforGiven Multigaming once its accounts are one, with the same nick and country: Texas.nl, Daan, Knightey-,
    # snelle basis (rp), reno (KEES), mato-
    'pid:5029790': 'hid:2592706', 'pid:6022423': 'hid:2458935', 'pid:4996422': 'hid:2616358', 'pid:5561149': 'hid:2930424',
    'pid:6000554': 'hid:2976775', 'pid:5542622': 'hid:2422680',
    'hid:2103378': 'hid:1500922',  # bassie (RavenstijN, 2004-2008) into bassie, both on one account on the live site, by request
    'pid:6007425': 'hid:2735754',  # snizzle (Sexy Generation Gaming, 2007), both on one account on the live site, by request
    'hid:2170329': 'hid:3126776',  # Extrakt^|PuK=- into extract^, both on one account on the live site, by request
    'pid:5226054': 'hid:2145575', 'pid:5056428': 'hid:2781576',  # shin and Toffs^: twice in Old Skool once its two accounts are one
    'pid:1028549': 'pid:3940900', 'pid:3969387': 'pid:3940900',  # Hornblower, all three on one account on the live site, by request
    'hid:3017547': 'hid:2314918',  # <|UfC|> z3rOoTje into iB || z3rO, both on one account on the live site, by request
    'hid:2650623': 'pid:3167860',  # ouch into stuey, likewise
    'pid:4020827': 'hid:3111232',  # Dictator, his page from inviziblemoh (2005), by request
    # listed twice in Old Skool or MyGspot Gaming, by request: the same nick and country in the same clan, or renamed in the clan's log
    'pid:5178816': 'hid:2200913',  # PiNGU
    'pid:5209719': 'hid:2955906', 'pid:5136656': 'hid:2955906', 'pid:3260302': 'hid:2955906',  # JimmaH, with a British flag in 2004 and a Brazilian one in 2006
    'pid:4367197': 'hid:2096517', 'pid:3100702': 'hid:2096517',  # CurZed
    'pid:2908743': 'hid:2274453',  # [O]rb!t@|
    'pid:3438388': 'hid:2270096',  # Killer Vedder
    'pid:2816277': 'hid:2253081',  # NoiseMaker
    'pid:4999150': 'hid:2409511',  # Tay (France)
    'hid:2501271': 'hid:1956380',  # RelaX, both also in Reality
    'pid:3758628': 'hid:2400337',  # Sco)2pioN
    'pid:3356181': 'pid:3638473',  # b[!]ertje
    'pid:3799783': 'pid:5062201',  # Threshy, a page from each of the two
    'pid:2834689': 'pid:3279628',  # Ub4h$l3t^, taken off and put back on 25 May 2004
    'pid:2735077': 'hid:1500922',  # H@ppY^BuLLeT, renamed Balou and put back as Balou on 11 June 2004: bassie
}
# Some clans of one page belong to another person's page: page they leave -> (page they go to, clan ids)
MEMBERSHIP_MOVES = {
    # Ubermensch's ClanBase account was MoffenMoller's where it went by YOUSSEF, MoffenMoller or mr (c) l, by request
    # (prjkt uk and mindcontrollers by the clan their account was merged into)
    'hid:2154478': ('hid:2729922', [1417238, 1207493, 1379840, 1165349, 1546782, 1747718, 1053189, 1014743, 1598958,
                                    2079723, 349361, 1771341, 164499, 1446997]),
}

# One nick of a player shown as another, on their page and in their clans, by request: {page: [(nick, nick it becomes,
# clans where it stays)]}
NICK_RENAMES = {'hid:2729922': [('piet friet', 'mrcl', ()),  # MoffenMoller; the other Piet Friet (hid:2893130) is someone else
                                ('YOUSSEF', 'mrcl', (1747718,))]}  # not in WoeNSeL


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def shard(out, player):
    return out / 'p' / f'{int(player.split(":")[1]) % 200}.json'


def now(out, player):
    """The page this id leads to: its own, or the one it moved to (merged already, or found to be that player's)."""
    page = load(shard(out, player)).get(player)
    return now(out, page['moved']) if page and 'moved' in page else player


def one_player(out, gone, kept, one_nick=False):
    asked, (gone, kept) = (gone, kept), (now(out, gone), now(out, kept))
    if gone == kept:
        return False
    if asked != (gone, kept):
        print(f'{asked[0]} into {asked[1]}: their pages are {gone} and {kept} now')
    pages = {f: load(f) for f in {shard(out, gone), shard(out, kept)}}
    A, B = pages[shard(out, kept)].get(kept), pages[shard(out, gone)].get(gone)
    if not A and not B:  # joined before, and taken off since (tools/clan_requests.py)
        return False
    if not A or not B:
        sys.exit(f'no page for {kept if not A else gone}')
    both = set(A.get('games') or []) & set(B.get('games') or [])
    seen = {A['nick'].lower()}
    nicks = []
    for n in [*A['nicks'], B['nick'], *B['nicks']]:
        if n.lower() not in seen:
            seen.add(n.lower())
            nicks.append(n)
    A['nicks'] = A['nicks'] if one_nick else nicks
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


def move_clans(out, src, dst, cids):
    """Moves these clans from page src to page dst: its member lists and their logs then link the person there."""
    pages = {f: load(f) for f in {shard(out, src), shard(out, dst)}}
    S, T = pages[shard(out, src)][src], pages[shard(out, dst)][dst]
    moving = [c for c in S['clans'] if c['cid'] in cids]
    if not moving:
        return False
    games_of = {}
    for c in S['clans'] + T['clans']:
        f = out / 'c' / f'{c["cid"] % 500}.json'
        games_of[c['cid']] = (load(f).get(str(c['cid'])) or {}).get('games') or []
    before = {id(P): set(P['games']) for P in (S, T)}
    S['clans'] = [c for c in S['clans'] if c['cid'] not in cids]
    mine = {c['cid']: c for c in T['clans']}
    for c in moving:
        if c['cid'] in mine:  # in both: once, from the first to the last time seen
            m = mine[c['cid']]
            m['first'] = min(filter(None, (m['first'], c['first'])), default=None)
            m['last'] = max(filter(None, (m['last'], c['last'])), default=None)
        else:
            T['clans'].append(c)
    names = {n.lower() for n in [T['nick'], *T['nicks']]}
    T['nicks'] += [n for n in dict.fromkeys(c['nick'] for c in moving) if n and n.lower() not in names]
    left = {c['nick'] for c in S['clans']} | {S['nick']}
    S['nicks'] = [n for n in S['nicks'] if n not in {c['nick'] for c in moving} or n in left]
    more = {}
    for P, sign in ((S, -1), (T, 1)):
        P['games'] = [g for g in ('aa', 'sh') if any(g in games_of.get(c['cid'], []) for c in P['clans'])]
        for g in set(P['games']) ^ before[id(P)]:
            more[g] = more.get(g, 0) + (1 if g in P['games'] else -1)
    for f, page in pages.items():
        dump(f, page)

    rows = load(out / 'search-players.json')
    for row in rows:
        if row[0] in (src, dst):
            row[3] = len((S if row[0] == src else T)['clans'])
    rows.sort(key=lambda x: (-x[3], (x[1] or '').lower()))
    dump(out / 'search-players.json', rows)
    for cid in cids:  # the member list: the person once, under their page's nick if listed so
        f = out / 'c' / f'{cid % 500}.json'
        clans = load(f)
        C = clans.get(str(cid))
        if not C or 'roster' not in C:
            continue
        for row in C['roster']:
            row[0] = dst if row[0] == src else row[0]
        his = sorted((row for row in C['roster'] if row[0] == dst), key=lambda row: (-row[11], row[1].lower() != T['nick'].lower()))
        C['roster'] = [row for row in C['roster'] if row[0] != dst or row is his[0]]
        dump(f, clans)
        log = out / 'log' / f'{cid}.json'
        if log.exists() and re.search(rf'{src}(?!\d)', log.read_text(encoding='utf-8')):
            log.write_text(re.sub(rf'{src}(?!\d)', dst, log.read_text(encoding='utf-8')), encoding='utf-8')
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):
        if more.get(g) and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] += more[g]
            dump(out / name, idx)
    print(f"{len(moving)} clans of {src} moved to {dst}: {', '.join(c['clan'] for c in moving)}")
    return True


def rename_nick(out, player, old, new, stays):
    """Also inside a nick with a clan's decoration (-mQ! piet friet-)."""
    f = shard(out, player)
    page = load(f)
    P = page[player]
    kept = {c['nick'] for c in P['clans'] if c['cid'] in stays}

    def once(nicks):  # each nick once, whatever its capitals
        return list({n.lower(): n for n in reversed([n if n in kept else n.replace(old, new) for n in nicks])}.values())[::-1]
    P['nick'] = P['nick'].replace(old, new)
    P['nicks'] = [n for n in once(P['nicks']) if n.lower() != P['nick'].lower()]
    for c in P['clans']:
        if c['cid'] not in stays:
            c['nick'] = (c['nick'] or '').replace(old, new) or c['nick']
    dump(f, page)
    for c in {c['cid'] % 500 for c in P['clans']}:
        f = out / 'c' / f'{c}.json'
        clans = load(f)
        for cid, C in clans.items():
            for r in C.get('roster') or []:
                if r[0] == player and int(cid) not in stays:
                    r[1] = r[1].replace(old, new)
        dump(f, clans)
    rows = load(out / 'search-players.json')
    for r in rows:
        if r[0] == player:
            r[1] = r[1].replace(old, new)
            if len(r) > 4:
                r[4] = ' | '.join(once(r[4].split(' | ')))
    dump(out / 'search-players.json', rows)


def merge(out=DATA):
    from export_archive import PLAYER_NICKS  # shown under one nick everywhere: a merged page adds no "also known as"
    for gone, kept in PLAYER_MERGES.items():
        one_player(out, gone, kept, now(out, kept) in PLAYER_NICKS)
    for src, (dst, cids) in MEMBERSHIP_MOVES.items():
        move_clans(out, src, dst, cids)
    for player, renames in NICK_RENAMES.items():
        for old, new, stays in renames:
            rename_nick(out, player, old, new, stays)
    pages = {f: load(f) for f in (out / 'p').glob('*.json')}  # an old id leads straight to the page, not over another old one
    moved = {pl: page['moved'] for shard in pages.values() for pl, page in shard.items() if 'moved' in page}
    for f, shard in pages.items():
        before = json.dumps(shard)
        for pl, page in shard.items():
            while page.get('moved') in moved:
                page['moved'] = moved[page['moved']]
        if json.dumps(shard) != before:
            dump(f, shard)


if __name__ == '__main__':
    merge(Path(sys.argv[1]) if len(sys.argv) > 1 else DATA)
