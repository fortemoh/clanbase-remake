#!/usr/bin/env python3
"""Merge player pages of the same person in the exported archive (mockups/data), by request.

To merge two more: add a line to PLAYER_MERGES (LATER_MERGES when one of them is ScrimBase's) and run this.
tools/export_archive.py calls merge() at the end of every export, and merge_later() after ScrimBase's players;
players merged already are skipped, so running it again changes nothing.

MEMBERSHIP_MOVES moves some clans of one page to another instead. The kept page gets the other's nicknames, clans and games. Member lists, forum posts and clan logs link to
it, a clan lists the person once, and the other page becomes {"moved": id}, which the pages and the backend
follow. If someone holds the other page on the live site, move their row in the claims table too.
"""
import json
import re
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / 'mockups' / 'data'
PINS = Path(__file__).resolve().parent.parent / 'data' / 'extra' / 'pins-2026-12-25.json'  # as in export_archive.py
TWICE = Path(__file__).resolve().parent / 'same_members.json'  # people a clan listed twice, found by same_members.py: joined after all others
SPLIT = Path(__file__).resolve().parent / 'same_players.json'  # players with a page per clan, found by same_players.py: joined after those
NAMED = Path(__file__).resolve().parent / 'named_players.json'  # pages of one ClanBase account, as its own membership pages say: last
# page that goes -> page that stays
PLAYER_MERGES = {
    # ANGERANT is Medion, Med- and dynamiC, all from the United Kingdom, and )zeyalz is reyalz (their two old pages are in same_players.json)
    **dict.fromkeys(('hid:3293579', 'pid:5936303', 'pid:3776045', 'pid:4031583', 'pid:3578196', 'pid:4031925', 'pid:3389843', 'pid:3949784', 'pid:3594563'), 'hid:2944196'),
    'pid:4545419': 'hid:2363860',
    'pid:4575329': 'hid:2898266',  # 6s.spuD! (2005, in 984805 -> Sixth Sense^) into spud (UK), by request
    'pid:3918777': 'pid:3604629', 'pid:3879804': 'pid:3604629',  # ISS | eowyn^ and Melanie (ISS, 2005) into $toney^ (eowyn^ aka $toney^), by request
    # gimba (2006-2007) is raise, and reaXion (2004-2005) is pscl
    **dict.fromkeys(('pid:5192492', 'pid:5080586', 'pid:5862434', 'pid:5953983', 'pid:5849597', 'pid:5246824', 'pid:5519508'), 'hid:3086536'),
    'pid:3518734': 'pid:5219549', 'pid:4590850': 'pid:5219549',
    'hid:3271557': 'hid:2740888',  # ihqhevonen (SODE!, klaun, pumperniklas; Finland, 2009-2020) into Lutka (LutkahZ; Finland, 2007-2009), by request
    # Diamondback (United Kingdom), by request: their clans of 2004 and 2005, whose old lists name a membership only. The same teammates
    # were in most of them (JimmaH, Cali^, glimma, RaCheEnGeL!), and nobody else there used the nick. The one of the USA (pid:2835084) is someone else
    'pid:3538660': 'hid:2888753', 'pid:3540749': 'hid:2888753',  # between YOUR eyes, D! (Echo7)
    'pid:3708412': 'hid:2888753', 'pid:3779948': 'hid:2888753',  # Soul Reapers, Sixth Sense^
    'pid:4024188': 'hid:2888753', 'pid:4269328': 'hid:2888753',  # Dark Alliance, We don't bite
    # fcuk:'s own old lists (the pages of North America's clans) name two people it already had
    'pid:2709569': 'hid:2881488',  # fcuk:king'moo
    'pid:3120622': 'hid:2240763',  # fcuk:sinister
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
    'pid:4556709': 'hid:2729922', 'pid:5203277': 'hid:2729922',  # mrcl in Defiance! (2005) and -move Quickly!- (2006)
    'pid:4229082': 'hid:2729922',  # mrcl in The MAD DOG Clan (2005)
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
    # T|2aiNee (UK), by request: into the page Forte's member list goes by (t|2aiNee, also in Team KnockOut | Area51)
    'pid:2496248': 'pid:3403420', 'pid:2672977': 'pid:3403420', 'pid:3342539': 'pid:3403420',  # nO! (2003), Kineser (2003), MyGspot Gaming (2004)
    'pid:2375950': 'pid:3403420',  # 4s^T|2ainee in 4s^_-( #4seasons )-_^4s (2005), listed as Albanian
    # V@rj0 (Finland), by request: Vaasa's Shiftys Ambushers (2003) into his Machinae Supremacy page (2005)
    'pid:9000199': 'pid:3975080',
    # Slip (UK), by request: in Style |S| (2003, added by request) and on NpG's 2004 list, the clan made after it
    'pid:9000220': 'pid:9000215',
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
    'pid:6036889': 'hid:1519490', 'hid:3148972': 'hid:1519490',  # petedunham and kryzwaka into MagZ, all three on one account on the live site, by request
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
    # In both accounts of a clan that are one now (tools/export_archive.py, MERGES), with the same nick and flag
    'pid:2773574': 'hid:2302775', 'pid:4349408': 'hid:2555273', 'pid:3429410': 'hid:2374313',  # 3xF: eddie-trooper, Starfish, wapdavi
    'hid:2602129': 'hid:2404895',  # Werewolves: Gaia
    'pid:2305161': 'hid:1506949', 'pid:2211042': 'pid:3239929', 'pid:1712768': 'pid:2306004',  # Veni Vidi Vici: Apocalypse, Cypher, Des
    'pid:1712795': 'pid:2306023', 'pid:1848847': 'pid:2306036',  # Qwiet, Vampire
    'pid:4142646': 'hid:2678641',  # Leaders of the Death Row: Woody^
    'pid:1838669': 'pid:3022960', 'pid:1836025': 'pid:3021818', 'pid:1838668': 'pid:3024119',  # iO: Dakon, Furos, Storm
    # Found by search, by request (345 players): the same name on every page, in the same clan more than once, or a rare one with
    # the same flag in clans that other people were in both as well
    'pid:5136416': 'pid:5208848',  # 'A'gget
    'pid:4097362': 'hid:2390488',  # =(.T.T.B.)= #SteAmpje:)
    'pid:2038311': 'pid:2305993',  # -=(3)V=- Baserunner
    'pid:1712764': 'pid:2305996',  # -=(3)V=- Bertman
    'pid:2470418': 'pid:2470421',  # -=(3)V=- Buddi
    'pid:1712774': 'pid:2306015',  # -=(3)V=- Irritant
    'pid:1735387': 'pid:2306018',  # -=(3)V=- Ivan Sidorenko
    'pid:2214364': 'pid:2306020',  # -=(3)V=- MoDo
    'pid:1712784': 'pid:2306021',  # -=(3)V=- Nederwin
    'pid:1712720': 'pid:2306032',  # -=(3)V=- Surf
    'pid:4693465': 'pid:4316136',  # (V)aXoR
    'pid:5261087': 'hid:2624658',  # [5 x 0 = cha!nz]
    'pid:3543302': 'hid:2701976',  # <=666=>Alexander_SP
    'pid:3427066': 'hid:2934149',  # <=666=>Désosseur
    'pid:3153932': 'hid:2700825',  # <=666=>Matryx
    'pid:3333966': 'hid:2478369',  # <=666=>thab
    'pid:4007284': 'hid:2626119',  # .:tFP:.YourDog
    'pid:3904896': 'hid:2350596',  # @HUNTER@
    'pid:3880980': 'hid:1613139',  # @RtE
    'pid:3585363': 'pid:3599154',  # Abus3^
    'pid:3933231': 'pid:3036782',  # aG|Flugel
    'pid:4522940': 'hid:2728986',  # air_raid
    'pid:4186689': 'pid:4661576',  # Alienbot
    'pid:4578791': 'pid:4518297',  # AnG&lEyE$.rinGhio!
    'pid:1435847': 'pid:1590690',  # anguished
    'pid:952771': 'pid:2231096',  # Anors
    'pid:4509753': 'hid:1357529', 'pid:4068383': 'hid:1357529',  # Ante
    'pid:3848525': 'hid:1768058',  # |AoW| Ghostface
    'pid:4788251': 'hid:2725046',  # Armandyek
    'pid:5980662': 'pid:6036412',  # .aS | AriGatO
    'pid:3719442': 'pid:3570392',  # Atog #6th-Army
    'pid:3279329': 'hid:2572122',  # b0unc4h
    'pid:3598612': 'pid:3638473',  # b[!]ertje.oX
    'pid:2496623': 'hid:1950761',  # Babe^Ruth
    'pid:1275273': 'pid:1446864',  # -=[BAD]=-Judge Dredd
    'pid:3886951': 'hid:2311227',  # BadGanzic
    'hid:2642122': 'hid:2827882',  # balaM
    'pid:3386974': 'hid:2175407',  # BaRbA-PaPpA
    'pid:1355758': 'hid:2422018',  # BattleSmurf
    'pid:3965216': 'pid:4515541', 'pid:4518822': 'pid:4515541',  # BeNdEr.rinGhio!
    'pid:4148434': 'hid:2351943',  # BeniTo
    'pid:1632435': 'pid:3646801',  # Beppo Brehm
    'pid:3851540': 'hid:2429501',  # Black_Bermuda|USA|
    'pid:5655966': 'hid:2735527',  # BlackGhost
    'pid:4144778': 'hid:2684085',  # Blaste
    'pid:4229558': 'hid:1332487',  # [BMF-E]Crash[ACL]
    'pid:4268440': 'pid:1250693',  # [BMF] cg .$limeee |HQ|
    'pid:2496273': 'pid:1707256',  # bM|bullovic
    'pid:2496275': 'pid:1707249',  # bM|horsky
    'pid:2496281': 'pid:1707229',  # bM|kickingshit
    'pid:2496288': 'pid:1707251',  # bM|tail
    'pid:3820373': 'hid:2146095',  # Bocerb'O'
    'pid:3285584': 'pid:3945003',  # =[BOH]= GreyHound |R|
    'pid:3285113': 'pid:3707303',  # =[BOH]= L3cT0r |R|
    'pid:3286072': 'pid:3665929',  # =[BOH]= Pizzaman |R|
    'pid:3285384': 'pid:3668683',  # =[BOH]= Salvator |R|
    'pid:3285716': 'pid:3667928',  # =[BOH]= Silentbobby |R|
    'pid:2105111': 'pid:2191766',  # Bosko_Buha
    'pid:3535516': 'pid:3205340',  # Br0dY
    'pid:6020924': 'hid:2490365',  # Br0k3n-
    'pid:9000039': 'pid:5124909',  # brta
    'pid:3842825': 'pid:3360177',  # Bubbilons
    'hid:2339256': 'hid:3150901',  # <|B|>|GeiL|
    'pid:5557322': 'hid:2428606',  # CaRtel.tr
    'pid:3252349': 'pid:3323984',  # [CCDK]1LT.Lucifer
    'pid:3259246': 'pid:3804839',  # [CCDK]CPL.Frodo
    'pid:3290841': 'pid:3366222',  # [CCDK]CPL.Turbo.DK
    'pid:2857459': 'pid:3325920',  # [CCDK]GOA.Menice
    'pid:2843052': 'pid:3368399',  # [CCDK]MAJ.RedBaron
    'pid:3240029': 'pid:3325402',  # [CC†DK]2LT.BigBang
    'pid:3271158': 'pid:3806095',  # [CC†DK]CPL.DocHolliday
    'pid:3376191': 'pid:3377553',  # [CC†DK]CPL.LordKilla
    'pid:3368667': 'pid:3799921',  # [CC†DK]PFC.KillerPower
    'pid:2846212': 'pid:3264470',  # [CC†DK]SFC.TheKing
    'pid:2879255': 'pid:3334776',  # [CC†DK]SGM.MrFreeze
    'pid:3257375': 'pid:3337115',  # [CC†DK]SGM.SmokingPipe
    'pid:3934216': 'pid:3591165',  # CHU|cLaRkeH^
    'pid:5892835': 'hid:2921981',  # CHU|Ex']['r3me^
    'pid:3959278': 'pid:3569457',  # CHU|Fat Harry White
    'pid:3965741': 'pid:3207207',  # CHU|Flakes
    'pid:3934650': 'pid:3208339',  # CHU|Kima
    'pid:3959607': 'pid:2093772',  # CHU|MaMeLuKo {eSp}
    'hid:1304725': 'hid:3164897',  # CHU|manolete
    'pid:3936568': 'pid:3528659',  # CHU|Porta
    'pid:3934511': 'pid:3777242',  # CHU|SouthGate
    'pid:4384209': 'hid:2600651',  # ClipZe
    'pid:4528912': 'pid:4528925',  # Cochise.rinGhio!
    'pid:1655046': 'pid:1270025',  # CommandoPer
    'pid:5441097': 'hid:2038401',  # Crack3^
    'pid:2238492': 'pid:3787435',  # D-GamerZ| Chappy
    'pid:1631986': 'pid:2292064',  # D-GamerZ| Confusius |R|
    'pid:2469638': 'pid:3986592',  # D-GamerZ| Flits |ROF|
    'pid:2484912': 'pid:3986594', 'pid:1631989': 'pid:3986594',  # D-Gamerz| Jan_Hero |ROF|
    'pid:2000483': 'pid:2766937',  # D-GamerZ| McSteve
    'pid:1400745': 'pid:2732071',  # D-GamerZ| RuleKinG |ROF|
    'pid:2362556': 'pid:3985926',  # D-GamerZ| Scrunch |ROF|
    'pid:2445355': 'pid:3986197',  # |D-GamerZ| Stofnest |ROF|
    'hid:2777909': 'hid:2068215',  # D/S>Squarepush3r
    'hid:2189738': 'hid:2104932',  # Da GoD!
    'pid:1587852': 'pid:1501852',  # DaCrazyBrit
    'pid:3231475': 'hid:1547846',  # DafT-GirL
    'pid:3236703': 'pid:2717896',  # Deathman
    'pid:1294738': 'hid:1139827',  # Deevee Bond
    'hid:2784400': 'hid:3113547',  # demon
    'pid:4877242': 'hid:2319547',  # df.moh | Screamy
    'pid:1542836': 'pid:1959455',  # DHD[FrF] MrHankey
    'pid:1395748': 'pid:1716840',  # DHD[FrF]* Def103
    'pid:4944851': 'hid:2780792',  # #DiCe - Fr3nk.
    'pid:5204668': 'hid:2858158',  # #DiCe - Naskomplex
    'pid:1324591': 'pid:1434883',  # Die Easy
    'pid:4082878': 'pid:4487531',  # DinkyL
    'pid:4801054': 'hid:2751061',  # distortion
    'pid:2496227': 'hid:2132781',  # Doggy-Style
    'pid:2443622': 'pid:2670568',  # |DPG| Final Decision
    'pid:3679857': 'hid:2504341',  # #|DPG| lOsT
    'pid:2600185': 'hid:2210536',  # #|DPG| SaiD
    'pid:3627444': 'hid:2440238',  # #|DPG| The_Vortex
    'pid:4000122': 'hid:2295864',  # #|DPG|^ A l v e g a ( > )
    'hid:3424136': 'hid:2513436',  # drego
    'hid:3050523': 'hid:3129688',  # dynami
    'pid:1429574': 'pid:1692351',  # [e]-EdgeCrusher
    'pid:1429573': 'pid:1644433',  # [e]-El Morte
    'pid:1429533': 'pid:1644106',  # [e]-macgruder
    'pid:1429568': 'pid:1644429',  # [e]-ManOwaR_freak
    'pid:1511614': 'pid:1644439',  # [e]-stoica_dva
    'pid:5930169': 'hid:2616108',  # [E]verdream^
    'pid:4671420': 'hid:2504549',  # EDI
    'pid:1260261': 'hid:1109772',  # Egrezz
    'pid:5896069': 'hid:2488367',  # el_diablo
    'pid:4048055': 'hid:2399444',  # EnZy
    'pid:4254765': 'hid:2866914',  # eo.heartless
    'hid:3126030': 'hid:3126044',  # eo.jonny
    'pid:5114730': 'hid:2477222',  # ermakeas
    'hid:2228560': 'hid:2929343',  # Evil Eagle
    'pid:5833904': 'pid:5863787',  # |e| PraDa
    'pid:4014880': 'hid:2605298', 'pid:4488026': 'hid:2605298',  # fakecrash.nl
    'pid:3283623': 'hid:2070598',  # fcuk:abstraction
    'hid:2761551': 'hid:2207814',  # fcuk:braveheart
    'pid:2435576': 'hid:2088114',  # fcuk:dryzend
    'pid:3545477': 'hid:2117264',  # fcuk:evildonkey
    'pid:2955658': 'pid:3284825',  # fcuk:johnnyhippo
    'pid:2569212': 'hid:2187988',  # fcuk:silver.eye
    'pid:3264678': 'hid:2166689',  # fcuk:technogalen
    'pid:2478692': 'hid:2120687',  # fcuk:venomskie
    'pid:4442659': 'hid:2735236',  # FDCP_Brandweer
    'pid:4047043': 'hid:2659902',  # FDCP_Flakkie
    'pid:3928534': 'hid:2343430',  # FDCP_Raw Meat
    'pid:1156071': 'hid:1019390',  # Fergie
    'pid:5175037': 'hid:2618001',  # FIN|CooLio
    'pid:3229042': 'pid:3751250',  # flak_gordon
    'pid:5493416': 'hid:2649977', 'pid:5474678': 'hid:2649977',  # forasf
    'pid:3930849': 'pid:4655605',  # *Fr33^
    'pid:3386892': 'hid:1516670',  # FredD
    'pid:5588015': 'hid:2941546',  # FRENCHY
    'hid:2382352': 'hid:2430460', 'pid:4011693': 'hid:2430460',  # fum4n
    'hid:3090924': 'hid:3095498',  # |F| bio
    'pid:4834013': 'hid:2974257',  # .F|^ Kumcio ..::PL::..
    'pid:4845112': 'hid:2445207',  # .F|^ magnet ®
    'pid:4845117': 'hid:2387417',  # .F|^ PiT BuLL
    'pid:4325611': 'hid:2212999', 'pid:4252797': 'hid:2212999',  # G-Shock
    'pid:1355771': 'hid:2317643',  # G.I. Jane
    'hid:2651659': 'hid:2572276',  # gather!>
    'pid:3988831': 'hid:2283039',  # GerocK-
    'pid:4220711': 'pid:2740870',  # GgK1!
    'pid:5899026': 'hid:2014055',  # giveup
    'pid:4287083': 'pid:4656497',  # Golden
    'pid:2677636': 'hid:2025952',  # Goof
    'pid:4192880': 'hid:2410728',  # Green.Beret
    'pid:6037769': 'hid:2945160',  # h1thz-
    'pid:2179531': 'hid:1886103',  # Hammerstein
    'hid:3019831': 'hid:3184501',  # Hawk3ye
    'pid:3768887': 'hid:2282994',  # [Hb] tjab0n-
    'pid:3612154': 'hid:2436806',  # He!nr!ch
    'pid:5337196': 'hid:2685247',  # headup
    'pid:952800': 'pid:2230883',  # hedra
    'pid:4304907': 'pid:4660562',  # Hydrogen
    'pid:5601532': 'hid:1552366',  # HyperX
    'pid:1927181': 'pid:1883944',  # -=I*H*C=-1st|Bravo2
    'pid:1817599': 'pid:2462197',  # -=I*H*C=-1st|Charlie3
    'pid:1753468': 'pid:2231091',  # I-MANjuel
    'pid:5439358': 'hid:2071083',  # icK > Xaero!
    'hid:2997259': 'hid:3062692', 'pid:3942286': 'hid:3062692',  # IgNoRe
    'hid:2879730': 'hid:3439122',  # InGram
    'pid:5130885': 'pid:5168158',  # Inquistore
    'pid:4408458': 'pid:4791654',  # insidias.rinGhio!
    'pid:4578296': 'pid:4526485',  # Intrdr.rinGhio!
    'pid:1962844': 'pid:3026290',  # iO.MadMinkeh
    'pid:2848948': 'hid:1513908',  # Jack Staynes
    'pid:3900591': 'hid:2198404',  # JACKASS!!
    'pid:2031489': 'pid:3677216',  # JayDar@
    'pid:3598456': 'hid:2398005',  # jjwTje^
    'pid:4652936': 'pid:4804705',  # John S!
    'hid:3035117': 'hid:3125759',  # Jotta
    'pid:5529652': 'hid:2695946',  # kaisersosa
    'pid:4346380': 'hid:2415136',  # Kaloz
    'pid:5465483': 'pid:5459128',  # Karel
    'hid:1984700': 'hid:2767277',  # Katastrofen^
    'pid:2581920': 'hid:1837276',  # Katiechops
    'pid:2496279': 'pid:3026323',  # kavlevpuppelarn
    'pid:3537968': 'pid:2657508',  # KennyMc #6th-Army
    'pid:3329755': 'pid:2260180',  # Keugelvenger
    'pid:3328342': 'pid:2266732',  # Kevke
    'pid:3414531': 'pid:3550351',  # |kEvOrK|
    'pid:4402975': 'pid:4375736',  # Kheda.rinGhio!
    'pid:3591221': 'hid:1926374',  # KiLLERDiABLO #6th-Army
    'pid:5654348': 'hid:2778054',  # kizeR'
    'pid:3487593': 'pid:3569683',  # <kneckt4r>
    'hid:3161044': 'hid:3080798',  # kosm1c
    'pid:3674425': 'hid:2482835',  # KrautKiller
    'hid:16714332': 'hid:2930314',  # kRiMiNaL
    'pid:4966505': 'pid:5067640',  # kryckan
    'hid:2705277': 'hid:3078923',  # Kzk
    'hid:2921072': 'hid:3025623',  # l1k1dE '
    'hid:3226346': 'hid:3092682',  # L1nk'
    'pid:3602855': 'hid:2308336',  # L:OTn!k^
    'pid:3606941': 'pid:3606945',  # LittleSnipa #6th-Army
    'pid:5183516': 'hid:3151254',  # |LzZ| RaiGeki
    'pid:4708128': 'hid:1783027',  # |LzZ| V0y@g3|2
    'pid:3370853': 'hid:1666119',  # [M!] Klorre
    'pid:5202584': 'hid:2040059',  # m. salem
    'pid:1838664': 'pid:3021872',  # Mangimaru
    'hid:2957023': 'hid:2642159',  # Manky
    'pid:4403108': 'pid:3074072',  # ManoloZ.rinGhio!
    'pid:4520225': 'pid:4515251',  # MaSaNi3lLo.rinGhio!
    'hid:3204159': 'hid:1404539',  # Masenk
    'pid:5515436': 'hid:2422680',  # mato-
    'pid:1447072': 'pid:1842917',  # MelonMob
    'pid:5591355': 'hid:3024271',  # MHR Replica.tr
    'pid:5529661': 'hid:2638743',  # micio micio
    'pid:1000286': 'pid:2231106',  # Mizty
    'pid:3522247': 'pid:3522461',  # mk|Inactive (:F)
    'pid:4403024': 'pid:4368614',  # *mlzr.rinGhio!
    'pid:3478974': 'hid:1832479',  # Moga
    'pid:1626874': 'pid:2983197',  # Mr Xxx
    'pid:3598487': 'pid:3493445',  # Murderer.oX
    'pid:2365179': 'hid:1520683',  # muSSolini
    'pid:3553660': 'hid:2289089',  # [=N3S=]Da DoN MiTTa
    'pid:6020873': 'hid:1896808',  # n@stY
    'pid:2179351': 'hid:2406566',  # NFM #18
    'pid:1277450': 'pid:1244611',  # -=NorthStar=-
    'hid:2945872': 'hid:3084528',  # #nother. ironbacK^
    'pid:4540198': 'pid:4129235',  # Nukkumatti
    'hid:2921774': 'hid:2902785',  # Nun0fskY_
    'pid:5090490': 'pid:5171098',  # O-yama!
    'pid:4136761': 'pid:4668664',  # Oleg
    'pid:2496285': 'hid:1495430',  # oRsla
    'pid:4143391': 'hid:2193339',  # oR|g|NaL^
    'hid:3403778': 'hid:2305784',  # outkast
    'pid:4676653': 'hid:2747854',  # O§iri§
    'pid:4498027': 'hid:2570997',  # p!tufin4
    'pid:3409256': 'pid:1860404',  # Paake
    'pid:1391360': 'pid:1106578',  # Pikkupomo
    'pid:2851611': 'hid:1513913',  # Pinocchio
    'pid:5683698': 'hid:2424170',  # [ pO ] Sprinkler
    'pid:2104756': 'hid:1205268',  # Pottinger
    'pid:5809459': 'pid:5869338',  # powerman5000
    'pid:954359': 'pid:2606981',  # Pr0m0z
    'pid:3327307': 'pid:2260143',  # Preacher
    'pid:5305671': 'hid:2900395',  # Pris0wneR!
    'pid:3530539': 'pid:3530538',  # Project MR #6th-Army
    'pid:3649752': 'pid:4514003', 'pid:4517797': 'pid:4514003',  # Prufessore.rinGhio!
    'pid:3571949': 'pid:3897885',  # Psychowolf
    'pid:4882367': 'pid:5066393',  # quiwi
    'pid:6010481': 'hid:3340655',  # rbn
    'pid:4103800': 'pid:4489976',  # Red Commando
    'pid:5585053': 'pid:5081345',  # Rein Piet
    'pid:5861534': 'hid:2867331',  # rhOdes
    'pid:2655612': 'hid:2577958',  # RipperioN
    'pid:3906967': 'hid:2394752',  # -{RME}-SicknotE
    'pid:4626958': 'hid:2395195',  # -{RME}TotenHosen
    'pid:5977623': 'hid:2397491',  # Royi
    'pid:2773487': 'hid:2302604',  # Rum@NoV
    'pid:3718597': 'pid:3699835',  # R|C$t@ #6th-Army
    'pid:2729945': 'hid:901785',  # Sampy
    'hid:3132724': 'hid:3148758',  # schuLtzy
    'hid:2938482': 'hid:2488502',  # setfree^
    'pid:4245624': 'hid:2589996',  # Sgt. YorK
    'pid:5844815': 'hid:3031709',  # sh4rk-
    'pid:4193508': 'hid:1702348',  # shAbA
    'pid:3631401': 'pid:3639511',  # Shauf.oX
    'pid:3797857': 'hid:2184511',  # SiRoW
    'pid:4845144': 'hid:2541618',  # Siwy...aajt
    'pid:3631396': 'pid:4472204',  # Sk7line
    'pid:2474250': 'hid:2069331',  # Sn3b
    'pid:5955707': 'hid:2961364',  # sniR^
    'pid:3805355': 'pid:3805361',  # SnortingClown1
    'pid:5810503': 'hid:1996271',  # Soder!
    'pid:1793737': 'pid:2204271',  # |-SOE-| Chandos
    'pid:1411503': 'pid:2203964',  # |-SOE-| Dale
    'pid:2098186': 'pid:2264487',  # |-SOE-| One Step Closer
    'pid:1413531': 'pid:2204264',  # |-SOE-| Tefal
    'pid:1529299': 'pid:2203857',  # |-SOE-| Vassili Zaitsev
    'pid:4995608': 'hid:2966114',  # Soldado1970
    'pid:3637236': 'hid:2556895',  # Sotilaspastori
    'pid:5063173': 'pid:5938305',  # speedy'z^
    'pid:3250335': 'hid:2149630',  # SpiOcH
    'pid:3556955': 'pid:2968374',  # Sponehead #6th-Army
    'pid:3266068': 'hid:1484340',  # Spyders
    'pid:3653380': 'hid:2526172',  # sTaSi
    'hid:3125740': 'hid:2667582',  # stErf111
    'pid:2556402': 'hid:1081955',  # Superman3000
    'pid:2962774': 'pid:3986160',  # Swaber
    'pid:2850213': 'hid:3099282',  # SX205
    'pid:4511715': 'pid:2955852',  # Syrius.rinGhio!
    'pid:4250142': 'hid:2072706',  # T-Killer
    'pid:1586606': 'hid:1016344',  # Ta' Bak
    'hid:3111860': 'hid:2609514',  # TalkeR
    'pid:4340975': 'hid:2711886',  # TareJR
    'pid:3948384': 'pid:4948914',  # Taypt
    'pid:1359765': 'pid:1600843',  # {TDB}@rkangel
    'pid:1114616': 'pid:1598314',  # {TDB}__PoGdiN__
    'pid:1444502': 'pid:1728320',  # {TDB}Jonny Sixkiller
    'pid:1263874': 'pid:1723994',  # {TDB}PLOPje
    'pid:1114605': 'pid:1925832',  # {TDB}Poggy{Capt}
    'pid:4517635': 'pid:4513942',  # TeddyBear.rinGhio!
    'pid:2029452': 'hid:2215698',  # Tekkishodan
    'pid:3515250': 'pid:3378983',  # The Emperor
    'pid:3862405': 'hid:2615566',  # The Hitchhiker
    'pid:3911656': 'pid:5760002',  # TheAssassiN
    'pid:2850593': 'hid:2329569',  # Thirsty Peterson
    'hid:3245846': 'hid:2916800',  # ThoT
    'hid:2633758': 'hid:3250281',  # TimmY™'' ZzzzZzz
    'pid:3774876': 'hid:1594478',  # toine^
    'pid:3393423': 'pid:2443730',  # Tong Po
    'pid:4139653': 'pid:9000036',  # Tox!
    'hid:2882495': 'hid:3238557',  # Trabu^
    'pid:3568891': 'hid:1171068',  # Trance_HUN
    'pid:4440574': 'pid:4437237',  # tuna.rinGhio!
    'pid:3331808': 'pid:9000037',  # unreaL^
    'pid:4642944': 'pid:4642952',  # v1toR.rinGhio!
    'pid:5066378': 'hid:2609823',  # V4mP
    'pid:5862281': 'hid:2449451',  # Verhagenjr
    'pid:1533172': 'pid:2211821',  # vM| Floro Flores
    'pid:1563636': 'pid:2044003',  # vM| Quinzinho
    'pid:2519641': 'hid:2713270',  # WasTed
    'pid:3515194': 'pid:3515179',  # wazige|W|
    'hid:2498616': 'hid:2830230',  # Wolfwood
    'pid:1103949': 'hid:1628050',  # XonoX
    'pid:3623288': 'pid:3637582',  # XtremeClanHost.nl
    'pid:3463110': 'pid:3592507',  # Yuri!
    'hid:3197800': 'hid:3010291',  # ZeLa
    'pid:4088592': 'hid:2287181',  # ZeruYa^
    'pid:5069129': 'pid:5093433',  # zHeiZMaN|>
    'pid:5218548': 'hid:2695817',  # Ñg$hZz®™
    'pid:3984425': 'pid:4657574',  # ‡G£ïNÐ€®‡™ >»
    # The same nick on pages in different clans, the same country, nobody of another country with that nick, and at least
    # two teammates in common (from clans of 40 members or fewer; or three for a nick written with a clan tag): one person.
    # Found by search, merged by request (162 sets, 24 Dec 2026); a page someone holds on the site, or with live rows, stays.
    'pid:4813266': 'hid:2356138',  # #DiCe - H@rry (Netherlands): BUB - 3Solutions.NL, DICECREAM, •FM•
    'pid:3898386': 'hid:1968222',  # #eyez on | reccy (United Kingdom): - All Eyez On -, [ =.FH.= FoxHound ] :: Sponsored by #Game-Serve, TeamPing and 1 more
    'hid:2917917': 'hid:3053744',  # #nother. r3ppy (Israel): #cryptic-6 |, #Im, * Mystery™ moh;AA Clan |israel and 9 more
    'hid:3117560': 'hid:2588844',  # mx (France): #duo, .seriaL > 0wneRs in peRfect:on °, @showtime and 14 more
    'pid:3329773': 'hid:1951126',  # (.)(.).nl >Slettebak (Netherlands): [NL]-[MESTREECH] [HQ], iMmortal Fun, NLM
    'pid:6059987': 'hid:1188766',  # (V)aver!ck (Netherlands): D!, Defiance!, Extreme Legends and 9 more
    'pid:3692662': 'hid:2300550', 'pid:4204073': 'hid:2300550',  # -=[BAD]=-Ceddeh (France): =Elite=Bad Mutha Fuckers(SLEEPING), Bad Mutha Fuckers | (SLEEPING), BMFReg3 and 2 more
    'pid:1883972': 'pid:1831239',  # -=I*H*C=-1st|Charlie2 (United Kingdom): IHC1st, IHCF
    'pid:1927182': 'pid:1882327',  # -=I*H*C=-1st|Tango1 (United Kingdom): IHC1st, IHCF
    'pid:4202358': 'hid:2553586',  # -InsanE> (United Kingdom): =Elite=Bad Mutha Fuckers(SLEEPING), [ Murder death kill ] [ NxGaming.co.uk ], Angels of Death and 1 more
    'hid:2761200': 'pid:4924289',  # punG- (Sweden): 666, Blondes ->, infected ™ and 4 more
    'pid:5950996': 'hid:2983550',  # Tita tbh (France): #, #dT, #replay and 29 more
    'pid:4720161': 'pid:3396664',  # -{RME}-Father (Sweden): Red Meat Eaters, Red Meat Eaters [ReBoRn]
    'pid:3906990': 'hid:2397186',  # -{RME}-Pablo (United Kingdom): Red Meat Eaters, Red Meat Eaters [ReBoRn]
    'pid:5028674': 'pid:3488953',  # -|FAT|-Skoedje (Netherlands): clan Pritt, Fuckerz Aus Tirol
    'pid:3557200': 'pid:2784933',  # -|FAT|-|Nintendo| (Netherlands): clan Pritt, Fuckerz Aus Tirol
    'pid:5896113': 'hid:2018597',  # /< mA$E (Portugal): Comandos, k1ck, MadKillers (>) and 4 more
    'pid:3242151': 'hid:2453881',  # <=666=>Rocky (Sweden): <=666=> Triple Six Clan
    'pid:4492131': 'pid:4093739',  # <|SK|> (-)iBB$ (United Kingdom): FO, Spetsnaz Kommandos
    'pid:4490162': 'pid:4056344',  # <|SK|> Sirus (United Kingdom): FO, Spetsnaz Kommandos
    'pid:4145500': 'hid:2213108',  # =CCat= Guti (Spain): Fraktals Klan, Hordas Exterminadoras Listas para Luchar, nextlevel e-Sports Club
    'pid:5921777': 'hid:2743646',  # alkic1 (Slovenia): Lakers, Team Slovenia, The pretty owners ™ and 2 more
    'pid:5922663': 'hid:3127926',  # [ pO ] grave. (Slovenia): Lakers, The pretty owners ™
    'pid:3986014': 'hid:2022644',  # [.:|XTL|:.]HypeRioN[TS] (Netherlands): fcuk:, fight club:united kingdom | Bravo Squad, Xtreme True Legends [TS]
    'pid:2519355': 'hid:1518992', 'pid:4235442': 'hid:1518992',  # [BMF] Cat (United Kingdom): =Elite=Bad Mutha Fuckers(SLEEPING), Bad Mutha Fuckers | (SLEEPING), BMFReg3
    'pid:3805641': 'pid:3257597',  # [CCDK]SGT.BetteAis (Denmark): CombatClanDenmark [P1], CombatClanDenmark [P2]
    'pid:3804052': 'pid:3264360',  # [CCDK]SGT.CyrusTheVirus (Denmark): CombatClanDenmark [P1], CombatClanDenmark [P2]
    'pid:1741283': 'pid:1723592',  # [R]itchie (United Kingdom): Saturdays & Sundays 1st Div, Saturdays & Sundays 2nd Div
    'hid:2833815': 'hid:2916006',  # abk <lfc> (Poland): Death, HEAD HUNTERS, The Fallen Lords and 1 more
    'pid:4648183': 'hid:2791591',  # Alci (France): Angels, Post Tenebras Lux
    'pid:3934601': 'hid:2454444',  # Ali B.. (Brazil): Klima, LeGend Team, MJCOM POLAND since 2005 and 3 more
    'pid:3809932': 'hid:1751682',  # alive (Sweden): Bunch of old Mofos, PhoeniX Clan
    'hid:3317008': 'hid:2792592',  # andrez (Portugal): careless, Friends Clan, no one eSports [MOH Series] and 1 more
    'hid:2367528': 'hid:2944196', 'hid:3060772': 'hid:2944196',  # ANGERANT (United Kingdom): #predator, ., afterShocks and 22 more
    'pid:5911796': 'hid:2948000',  # Artist (Netherlands): Assassins Greed, BaC, cLONES and 11 more
    'pid:5894357': 'pid:5812679',  # bad karma (Netherlands): ape, evolution
    'hid:3045620': 'hid:2722305',  # Balazs (Hungary): [Drunks Old Men], eQ, Her0es of the dark War and 2 more
    'pid:3355832': 'hid:1541188',  # BIG SHOW (Germany): Demolition Recon Squad, eSports Crew, Original and 2 more
    'hid:1801736': 'hid:3095498', 'hid:3168283': 'hid:3095498',  # |F| bio (Portugal): Comandos, Dead, evil nations and 5 more
    'pid:4008857': 'hid:2461865', 'pid:4486318': 'hid:2461865',  # Biz (United Kingdom): FO, Spetsnaz Kommandos, the Fallen Prophets
    'pid:2496270': 'pid:1707246',  # bM|bates (Sweden): bad Mongos, nO!
    'pid:2496284': 'pid:1707250',  # bM|massacre (Sweden): bad Mongos, nO!
    'pid:2496287': 'pid:1707254',  # bM|spook (Sweden): bad Mongos, nO!
    'pid:2496289': 'pid:1707248',  # bM|zune (Sweden): bad Mongos, nO!
    'pid:5865515': 'hid:2118562',  # BOLD1E (Netherlands): #Restricted Team, -move Quickly!-, Anarchy.98 > Mohaa and 14 more
    'hid:2251984': 'hid:2902999',  # |F| boo (Portugal): Comandos, HITMAKERS, KOREA and 8 more
    'hid:2572512': 'hid:2731179',  # riceplokker (Finland): #tbtfi, #UnforGiven Multigaming, 3N and 13 more
    'hid:3105517': 'hid:3084017',  # brta (France): Anarchy.98 > Mohaa, Anarchy98, Team France and 1 more
    'hid:2223177': 'pid:5174208',  # buddha (Netherlands): #|R->| Reloaded ™, biocyte|, DynP and 4 more
    'hid:2852770': 'hid:3306783',  # cabalerO (Portugal): 35 gaming, bl2a1n err0r !, deleters ™ and 5 more
    'pid:5529685': 'hid:2636679',  # Cefario (Italy): Deep Black, Just Friends thanks for these years of fun., Rapid Reaction Force Èlite Team and 2 more
    'pid:5927148': 'pid:5927142',  # celes (Belgium): compLexity Legend, Revers
    'hid:3303648': 'hid:2565925',  # celestials ' Eduard' (Belgium): ^Magi©, downsideup, Pro Gaming Squad and 2 more
    'pid:3933840': 'hid:2552360',  # CHU|Eagle (Belgium): CHUTS, Cool Handjobbing Users
    'pid:3933497': 'hid:2519354',  # CHU|EkkO (United Kingdom): CHUTS, Cool Handjobbing Users
    'hid:2797352': 'hid:2805703',  # DeIkHebVoorrangKid (Netherlands): Frontiers of Freedom, Out of Control, Source of Quality
    'pid:3986202': 'pid:2292064',  # D-GamerZ| Confusius |R| (Netherlands): DGamerzROF, Dutch GamerZ, Dutch Hell Division Fun Rulezzzz Forever
    'hid:3181019': 'hid:2641111',  # dArkrazorr (Netherlands): knockout Gaming !, WE SLAP YOU KNOCKOUT!!!
    'hid:3183317': 'hid:2930132',  # Darrow! (Netherlands): BaC, laddies elation, Out of Control and 5 more
    'pid:2334769': 'hid:2010397',  # |R|duma (Finland): 27th Rifle Regiment, 70s, |R|enegades
    'pid:4188228': 'hid:1819034',  # Elmo^ (Netherlands): Hollowpoint | DWhosting.nl, HollowPoint| Sponserd By Directgameservers.nl
    'pid:5140069': 'hid:2109021',  # Ensong (Denmark): Danes + Taking Over - 2on2 & TDM, Distinguished Service Cross, fca and 2 more
    'pid:4159938': 'hid:2399444',  # EnZy (Netherlands): #LethaL.MoH, >-Faces CoD fun squad-< #faces.clan, blacklight. and 4 more
    'hid:3195922': 'hid:2962770', 'hid:3432738': 'hid:2962770',  # eQ.Infra (Hungary): amnesia gaming zZz, Anape, earthQuake ♥♥♥ and 4 more
    'pid:1542597': 'hid:2325273',  # Errand (Sweden): Regulators, Trained To Kill
    'hid:3390007': 'hid:3077700',  # exe. pussy (Poland): elite, Executable, Executable (2009) and 1 more
    'pid:2363479': 'hid:2756801',  # Extreme (Sweden): AtLeast We Try, Blood & Honour, Bubbles and 8 more
    'hid:2568177': 'hid:3080763',  # superman (United Kingdom): #-Xclusive-Skillz0rz->, murder death kill # mdk gaming, Qmark ? and 3 more
    'pid:3899604': 'hid:1671080',  # eo.fenny (United Kingdom): - All Eyez On -, [ =.FH.= FoxHound ] :: Sponsored by #Game-Serve, TeamPing and 1 more
    'hid:3428861': 'hid:2973308',  # Foober.zZz (Belgium): graphix, mindcontrollers, painless and 8 more
    'hid:3257264': 'hid:2730421',  # Fred (Netherlands): Esq > Gaming, SEAL clan, WE SLAP YOU KNOCKOUT!!! and 1 more
    'hid:3125905': 'hid:2136582',  # vanessa (Belgium): CONTIGO e-Sports, Elite Hunting, fragzone! and 6 more
    'pid:3643671': 'hid:2163477',  # God's Son (United Kingdom): aces, booonz, bulldog and 6 more
    'hid:2074303': 'hid:2508667',  # GodSpeed (Netherlands): BloodPack, Insomnia, Intellect Supremacy and 4 more
    'pid:4539988': 'hid:2429891',  # Grolsch (Netherlands): #A98, .naughtyGirls > 2004 / 2006, Anarchy.98 > Mohaa and 5 more
    'hid:2532562': 'hid:2969886',  # OwNeR! (Poland): # OfensywA, - The Chosens of Destiny -, Army of Rage Elite Soldiers and 10 more
    'hid:3180776': 'hid:878069',  # katzu (United Kingdom): -move Quickly!-, .naughtyGirls > Clan, <*(((-< and 19 more
    'pid:2519758': 'hid:2714911',  # HaraS (United Kingdom): Drunken War Dudes
    'hid:2268965': 'hid:3184501', 'pid:4294494': 'hid:3184501',  # Hawk3ye (Hungary): _, Anape, dltsq and 7 more
    'hid:2971367': 'hid:2900757',  # stb. mindooor (United Kingdom): #my-frag gaming | Legends |, Agility* >, BaC and 11 more
    'pid:4897650': 'hid:2568215',  # I X U S J E U H (Sweden): [Heartbreakers], brainless, is gone in 60 seconds and 8 more
    'pid:2709028': 'hid:3081289',  # |AoW| Icey (Netherlands): #, Art of War, aW and 1 more
    'hid:2513396': 'hid:2391954',  # iV. | shakey (United Kingdom): iV. | InnerVision | MoH
    'pid:3549478': 'pid:3418430',  # JAHrda (Portugal): D, Warlords!
    'hid:1933137': 'hid:2713268',  # Zohan (Israel): #Im, #predator, .naughtyGirls > Clan and 23 more
    'pid:4762390': 'hid:2190829',  # pm3000 (Netherlands): # Supreme Killing Squad # back #, =]Accept*Defeat[=, []D.[].[]V[].[]D. and 2 more
    'hid:2789567': 'hid:2378220',  # SAiK (Sweden): -move Quickly!-, [Heartbreakers], BaC and 25 more
    'hid:3241648': 'hid:2331020',  # zppi (Finland): -, 2w1n, _ and 13 more
    'pid:2104740': 'hid:1762821',  # kba (United Kingdom): Full Metal Jacket, fullmj | Call Of Duty Squad
    'pid:4804735': 'pid:4383757',  # Kenta (Hungary): Hungária SS, InCorrect
    'pid:3530433': 'hid:2432832',  # THE ROCK (Germany): Demolition Recon Squad, eSports Crew, Team Germany and 1 more
    'hid:3101049': 'hid:2466104',  # KoXaMan (Hungary): #team.trauma | TcfC Multigaming, $niperFReaks > [Vitinetwork], -=MB=- and 3 more
    'hid:3143831': 'hid:1976883',  # L!oN He@rT (Israel): assault squad™ - Fun Clan, Freelancers United!, Team Israel and 1 more
    'pid:5027684': 'hid:2669677',  # Lars (Netherlands): -=|Cotufas O Arroscas|=-, BloodPack, deeppain and 1 more
    'pid:4675460': 'hid:2778497',  # Lupo (Italy): Deep Black, Rapid Reaction Force Èlite Team, Rapid Reaction Forces - Black Team and 1 more
    'hid:3206980': 'hid:2933834',  # Lytos (Hungary): .rEflex ', Catch us if U Can, IdiotaGerand and 6 more
    'hid:3405337': 'hid:2863322',  # M.Owen (Hungary): 18th Airborne Corps | Skydragons, 506 | P.I.R, [a] hegyr'o'L and 1 more
    'pid:952762': 'pid:2230786',  # Mantagon (Netherlands): InterPro's, STS
    'hid:2903494': 'hid:3134258',  # Marco Polo (United Kingdom): ^, dpuk, L and 2 more
    'pid:4918096': 'hid:2667139',  # mariss (Spain): BBC, Gudaria, Pr
    'pid:5710267': 'hid:2422680',  # mato- (Italy): #UnforGiven, #UnforGiven Multigaming, A.S. explosionC4 Multigaming and 20 more
    'pid:4569500': 'hid:1681040',  # MaunoMansikka (Finland): 27th Rifle Regiment, [Heartbreakers], b l i n g * and 6 more
    'pid:3741034': 'pid:3479988',  # Max0r #6th-Army (Netherlands): #6th-Army Fun Squad ©, -{6th-Army}-
    'hid:2316388': 'hid:2466329',  # le0n!das^ (Hungary): Dont forget my balls, Drunkies ™, E! and 2 more
    'pid:3505698': 'hid:1011719',  # TiTaN (Netherlands): #reality, #|R->| Reloaded ™, Hollowpoint | DWhosting.nl and 2 more
    'pid:5122689': 'hid:2466898',  # morgan (Spain): Gudaria, Pr
    'pid:5142850': 'hid:2787750',  # murder (Belgium): #, #GG, :o Dangerous Ghosts :o and 9 more
    'pid:3377613': 'hid:2267087',  # Muro (Belgium): EØSfun, Post Tenebras Lux
    'pid:3785415': 'pid:3785199',  # naNo #6th-Army (Spain): #6th-Army Fun Squad ©, -{6th-Army}-
    'hid:3007798': 'hid:2555864',  # Nightje (Portugal): #p00r! Clan, After Hours Assault Squad, Be! and 9 more
    'pid:4178072': 'pid:3629853',  # nimrod. (United Kingdom): #pg, sjB
    'hid:3321552': 'hid:3050380',  # Nonzydu (Netherlands): .rebinked > clan, H, iGN and 4 more
    'hid:2154401': 'hid:2553845',  # sopis (Netherlands): !nc, -move Quickly!-, CB MoH and 12 more
    'pid:4113225': 'hid:2570114',  # OpTicaL (Portugal): sA, Spetsnaz Kommandos, the Fallen Prophets
    'pid:5397860': 'hid:2232913',  # orange- (Netherlands): #|R->| Reloaded ™, [DF] Dutch Fubar, inCredible Gaming and 4 more
    'pid:5108213': 'hid:2467341',  # Outeiral (Spain): BBC, Gudaria, Pr
    'pid:5449828': 'hid:2092618',  # lt.w00x (Netherlands): !nc, #UnforGiven Multigaming, #|R->| Reloaded ™ and 22 more
    'hid:2430321': 'hid:2978846',  # [ pO ] Patos (Slovenia): Gs, Lakers, pwn and 3 more
    'pid:2456462': 'hid:2323395', 'pid:3522513': 'hid:2323395',  # PikkOn (United Kingdom): #reality, #|R->| Reloaded ™, Forte and 2 more
    'pid:3900467': 'hid:1875406',  # popup (Norway): The BS Clan, Why we won't die
    'hid:2849889': 'hid:2900395',  # Pris0wneR! (Netherlands): #Syndicate. sponsored by www.pl, Athena. eSports, BaC and 12 more
    'hid:2949300': 'hid:2792402',  # psy > (Germany): -aTix Gaming, Ban or Kick!, BonanZa and 11 more
    'pid:3614443': 'hid:2551303',  # PuNi$HeR #6th-Army (Netherlands): #6th-Army Fun Squad ©, -{6th-Army}-
    'pid:1347675': 'hid:1185449',  # Raiden (United Kingdom): Saturdays & Sundays 1st Div, Saturdays & Sundays 2nd Div
    'hid:3231100': 'hid:2909978',  # [iS] bazIquE- (Belgium): #UnforGiven, 300 eSports, ? and 7 more
    'hid:2097035': 'hid:1962164',  # RedLight (Portugal): #incognitos - www.hiq-pc.net, #Paranoids, Aces and 3 more
    'hid:3392711': 'hid:1962164',  # RepulsiveZ (Portugal), in name evolution ™ like RedLight and in The Shitty Clan, by request
    'pid:5933787': 'hid:1701397',  # donbruno- (Faroe Islands) in The Celtic Ninjas Clan (2007) into noOokas., by request
    'hid:3152728': 'hid:2809953',  # outeR^ (Spain): #my-frag gaming | Legends |, #UnforGiven, #UnforGiven Multigaming and 18 more
    'hid:3094404': 'hid:3141541',  # roach (Netherlands): Die Laughing, dutch offensive, OxO
    'pid:3596168': 'hid:1831014',  # teknokebab (Finland): Enemy from hell, Idiots with Attitude, Jehovan todistajat
    'pid:4480735': 'pid:4063661',  # Rynth (United Kingdom): FO, Spetsnaz Kommandos
    'pid:2073047': 'pid:2073043',  # Shitkid (Norway):  EF 1, EliteFish Norway
    'hid:3093612': 'hid:2950848',  # Siwy (Poland): fear us, Global Extermination, Impact Gaming and 3 more
    'pid:1953856': 'hid:1702667',  # snarf (Netherlands): Die|Fun, Storm Knights
    'pid:2791523': 'hid:2309605',  # spraduke (United Kingdom): Full Metal Jacket, fullmj | Call Of Duty Squad, fullmjMulti
    'pid:4176586': 'pid:3631793',  # SteelFist (United Kingdom): #pg, sjB
    'hid:3102045': 'hid:2605660',  # Steelzy (Netherlands): #tlb, 3N, holy and 5 more
    'hid:3136058': 'hid:2091170',  # SubZeRo (Spain): `goe clan - guiri's nightmare´, energy, InetCoffee Klan and 1 more
    'pid:1835708': 'hid:391175',  # Sukka (Finland): 69th Oral Infantry, SF
    'pid:3834471': 'hid:2307169',  # Susu (Hungary): Medal Of honoR Rangers, SeS::©
    'hid:3287069': 'hid:2973354',  # swoopy (Netherlands): #GG, $icK Per$0n$, 'Legendary slayers claN' and 24 more
    'pid:4014854': 'hid:991354',  # Syx (United Kingdom): Spetsnaz Kommandos, the Fallen Prophets
    'pid:4172647': 'hid:2287798',  # Tréfi (Hungary): #GZhu, -=MB=-, 82nd Airborne Division and 7 more
    'hid:839737': 'hid:2252461',  # s|n (United Kingdom): cock, Spawn An Spank, Spawn And Spank
    'pid:3877829': 'hid:2496699',  # TheSwede (Sweden): Away From Keyboard, El Niño, Spank The Monkey and 1 more
    'pid:4014883': 'hid:2592288',  # tiny.nl (Netherlands): Spetsnaz Kommandos, the Fallen Prophets
    'hid:3141791': 'hid:2752531',  # tommeh (United Kingdom): bubbles, EZ, g y p s i s and 10 more
    'pid:4552187': 'hid:2752531',  # www.xionz.com (United Kingdom): Anarchy.98 > Mohaa, into tommeh, by request
    'pid:5806726': 'hid:2938122',  # tRiPeiRo>> (Portugal): #diGital, be, bubbles and 11 more
    'pid:5861526': 'hid:2548630',  # tyto (Netherlands): #perrocallejero, [DF] Dutch Fubar, Defiance! and 11 more
    'hid:3437192': 'hid:2182240',  # vsln (Finland): Enemy from hell, EXITUS, homokeikarit valtaa laddun! and 2 more
    'pid:4622566': 'hid:2783493',  # zawisza.pl (Netherlands): # Supreme Killing Squad # back #, #db-gaming, aqui tranquillo and 12 more
    'hid:2904752': 'hid:2330947',  # W4zNi4k (Poland): =[ SmUrF's AtTaCk ]=, YoUnG^SmUrFs
    'pid:3823323': 'hid:2606441',  # vitunhullu (Finland): b l i n g *, EXITUS, homokeikarit valtaa laddun! and 6 more
    'pid:4341878': 'pid:1618131',  # Wzd (United Kingdom): [ =.FH.= FoxHound ] :: Sponsored by #Game-Serve, Bad Mutha Fuckers | (SLEEPING)
    'pid:5485205': 'hid:1850590',  # |=BHC=|#Elmo^ (Netherlands): !, BioHazardClan AI-Hosting.nl, clan0witz and 8 more
    'pid:5115944': 'hid:2881033',  # Xavious (France): Angels, Post Tenebras Lux
    'hid:3116830': 'hid:2334794',  # xray^ (Netherlands): Frontiers of Freedom, Out of Control, Source of Quality
    'hid:3437012': 'hid:3010291',  # ZeLa (Hungary): #downstrike since 2oo6-, #WaRiOrs, 0wnS and 6 more
    'pid:4516161': 'hid:2325191',  # zjd (Finland): 27th Rifle Regiment, [Heartbreakers], biocyte| and 6 more
    'pid:4804775': 'hid:2583789',  # Zolee (Hungary): Hungária SS, InCorrect
    'pid:1603171': 'pid:1232148',  # {TDB}Killer (Netherlands): TDB, TDB Elite
    'pid:1598322': 'pid:1239613',  # {TDB}richie (United Kingdom): TDB, TDB Elite
    'pid:3858281': 'hid:2222652',  # ÜberLame (Belgium): Belgian Skilled Veterans, Conspiracy of Independent Assassins
    'pid:5062201': 'hid:2191584',  # Threshy (United Kingdom: Old Skool, MyGspot Gaming, Sixth Sense^, Havoc & Kaos) into Threshy^, by request
    'pid:9000030': 'hid:2885474', 'pid:3197584': 'hid:2885474',  # Jonny / [M!] Jonny:: (United Kingdom: pers0wnages, The Legendary Murderers) into Reload (Jonny), by request
}
# The same for pages that come with ScrimBase's players (pid:9700001 and up, tools/scrimbase.py), so joined after those
LATER_MERGES = {
    'hid:3008738': 'pid:9700001',  # Fil1z (United Kingdom, but Israel in #fisk.moh, as its leader) into miri (Israel), leader of ScrimBase's fisk.moh, by request
}
# Some clans of one page belong to another person's page: page they leave -> (page they go to, clan ids, clans where that person
# is listed already: there the entry goes, and theirs stays as it is)
MEMBERSHIP_MOVES = {
    # Ubermensch's ClanBase account was MoffenMoller's where it went by YOUSSEF, MoffenMoller or mr (c) l, by request
    # (prjkt uk and mindcontrollers by the clan their account was merged into)
    'hid:2154478': ('hid:2729922', [1417238, 1207493, 1379840, 1165349, 1546782, 1747718, 1053189, 1014743, 1598958,
                                    2079723, 349361, 1771341, 164499, 1446997,
                                    # and all its other clans but Reloaded, phased.nl and Dutch Fubar, by request
                                    759363, 1412415, 724698, 951933, 503584, 1397480, 1370132, 1478779, 1107468,
                                    1341441, 294138, 1163656, 394772, 1496984, 2096467, 1759936, 1582526, 1556203, 238681,
                                    1175044, 1414746, 1172256, 1571060, 1642767, 425130, 1672055, 1559423, 1430462, 1571148],
                      [1561766, 631365, 1328200, 350332, 727871]),
    # )zeyalz is reyalz, by request; whether eNdure^, whose account had that name in this clan, is too isn't known
    'hid:2607403': ('hid:2363860', [503584], []),
    # gimba is raise and pscl is reaXion, by request: this account was gimba's until raise had one of their own (November 2007), and
    # pscl's from February 2008 (then furiaN and FrankTheTank, on ScrimBase pscl); same_players.json joins the rest with pscl's pages
    'hid:2707940': ('hid:3086536', [958729, 1131930, 1328200, 768778, 1033344, 1302433, 432071, 617757, 1246847, 1009641,
                                    1322014, 541746, 1227756, 1165349, 1304505, 724698, 380155, 1325005], []),
}

# One nick of a player shown as another, on their page and in their clans, by request: {page: [(nick, nick it becomes,
# clans where it stays)]}
NICK_RENAMES = {'hid:2729922': [('piet friet', 'mrcl', ()),  # MoffenMoller; the other Piet Friet (hid:2893130) is someone else
                                ('YOUSSEF', 'mrcl', (1747718,))]}  # not in WoeNSeL


def load(p):
    return json.loads(p.read_text(encoding='utf-8'))


def shown_there(cid, player, held={}):
    """The nick a clan's page showed a merged player under on 25 Dec 2026, before older clan pages brought more of their memberships."""
    if not held:
        held['of'] = load(PINS).get('shown', {}) if PINS.exists() else {}
    return held['of'].get(str(cid), {}).get(player)


def dump(p, data):
    p.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def shard(out, player):
    return out / 'p' / f'{int(player.split(":")[1]) % 200}.json'


def now(out, player):
    """The page this id leads to: its own, or the one it moved to (merged already, or found to be that player's)."""
    page = load(shard(out, player)).get(player)
    return now(out, page['moved']) if page and 'moved' in page else player


def mentions(out):
    """The files each player is in, by id: member lists, forum threads, logs and matches. Read once, as there are thousands."""
    found = {}
    for f in [*(out / 'c').glob('*.json'), *(out / 'forum').glob('*.json'), *(out / 'log').glob('*.json'), *(out / 'm').glob('*.json'), *(out / 'x').glob('*.json'), *out.glob('forum-index*.json')]:
        for player in set(re.findall(r'[hp]id:\d+', f.read_text(encoding='utf-8'))):
            found.setdefault(player, set()).add(f)
    return found


def add_page(A, B, one_nick):
    """Puts page B's nicknames, clans and games on page A. The games both had."""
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
    return both


def one_player(out, gone, kept, one_nick, found):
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
    both = add_page(A, B, one_nick)
    pages[shard(out, gone)][gone] = {'moved': kept}
    for f, page in pages.items():
        dump(f, page)

    rows = load(out / 'search-players.json')  # [player id, nick, country, clans, other nicks?]
    for r in rows:
        if r[0] == kept:
            r[2], r[3] = r[2] or A['country'], len(A['clans'])
    dump(out / 'search-players.json', [r for r in rows if r[0] != gone])

    files = found.pop(gone, set())
    found.setdefault(kept, set()).update(files)
    for f in sorted(found[kept]):  # member lists: the person once, under the kept page's nick if listed so
        if f.parent.name != 'c':
            continue
        clans = load(f)
        for cid, C in clans.items():
            roster = C.get('roster') or []
            for r in roster:
                r[0] = kept if r[0] == gone else r[0]
                if r[0] == kept and not r[2]:
                    r[2] = A['country']  # a list without flags (a clan's log) gets the kept page's
            mine = [r for r in roster if r[0] == kept]
            if not mine:
                continue
            stays = next((r for r in mine if r[1].lower() == A['nick'].lower()), mine[0])
            stays = max((r for r in mine if r[1] == shown_there(cid, kept)), key=lambda r: (r[11], r[4] or 0), default=stays)
            C['roster'] = [r for r in roster if r[0] != kept or r is stays]
        dump(f, clans)

    for f in files:
        if f.parent.name != 'c':
            f.write_text(re.sub(rf'{gone}(?!\d)', kept, f.read_text(encoding='utf-8')), encoding='utf-8')

    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):  # one player fewer
        if g in both and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] -= 1
            dump(out / name, idx)
    print(f"{gone} into {kept}: {A['nick']}, {len(A['clans'])} clans, also known as {', '.join(A['nicks'])}")
    return True


def move_clans(out, src, dst, cids, drop=()):
    """Moves these clans from page src to page dst: its member lists, their logs and line-ups then link the person there.
    drop: clans of both, where only the entry of dst stays."""
    pages = {f: load(f) for f in {shard(out, src), shard(out, dst)}}
    S, T = pages[shard(out, src)][src], pages[shard(out, dst)][dst]
    if 'moved' in S or 'moved' in T:
        return False
    moving = [c for c in S['clans'] if c['cid'] in cids]
    if not moving:
        return False
    drop = {c['cid'] for c in S['clans'] if c['cid'] in drop} & {c['cid'] for c in T['clans']}
    dropped = {c['nick'] for c in S['clans'] if c['cid'] in drop}
    games_of = {}
    for c in S['clans'] + T['clans']:
        f = out / 'c' / f'{c["cid"] % 500}.json'
        games_of[c['cid']] = (load(f).get(str(c['cid'])) or {}).get('games') or []
    before = {id(P): set(P['games']) for P in (S, T)}
    S['clans'] = [c for c in S['clans'] if c['cid'] not in cids and c['cid'] not in drop]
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
    S['nicks'] = [n for n in S['nicks'] if n not in {c['nick'] for c in moving} | dropped or n in left]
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
    for cid in [*cids, *drop]:  # the member list: the person once, under their page's nick if listed so
        f = out / 'c' / f'{cid % 500}.json'
        clans = load(f)
        C = clans.get(str(cid))
        if not C or 'roster' not in C:
            continue
        if cid in drop:
            C['roster'] = [row for row in C['roster'] if row[0] != src]
        for row in C['roster']:
            row[0] = dst if row[0] == src else row[0]
        his = sorted((row for row in C['roster'] if row[0] == dst), key=lambda row: (-row[11], row[1].lower() != T['nick'].lower()))
        his = sorted((row for row in his if row[1] == shown_there(cid, dst)), key=lambda r: (-r[11], -(r[4] or 0))) or his
        C['roster'] = [row for row in C['roster'] if row[0] != dst or row is his[0]]
        dump(f, clans)
        log = out / 'log' / f'{cid}.json'
        if log.exists() and re.search(rf'{src}(?!\d)', log.read_text(encoding='utf-8')):
            log.write_text(re.sub(rf'{src}(?!\d)', dst, log.read_text(encoding='utf-8')), encoding='utf-8')
    for f in (out / 'm').glob('*.json'):
        text = f.read_text(encoding='utf-8')
        if not re.search(rf'{src}(?!\d)', text):
            continue
        matches = json.loads(text)
        for m in matches.values():
            for side in (m.get('cup') or {}).get('lineups') or []:
                if side['cid'] in cids or side['cid'] in drop:
                    for r in side['players']:
                        r[1] = dst if r[1] == src else r[1]
        dump(f, matches)
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):
        if more.get(g) and (out / name).exists():
            idx = load(out / name)
            idx['totals']['players'] += more[g]
            dump(out / name, idx)
    print(f"{len(moving)} clans of {src} moved to {dst}: {', '.join(c['clan'] for c in moving)}; {len(drop)} of both dropped")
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
    found = mentions(out)
    for gone, kept in PLAYER_MERGES.items():
        one_player(out, gone, kept, now(out, kept) in PLAYER_NICKS, found)
    for src, (dst, cids, drop) in MEMBERSHIP_MOVES.items():
        move_clans(out, src, dst, cids, drop)
    for player, renames in NICK_RENAMES.items():
        for old, new, stays in renames:
            rename_nick(out, player, old, new, stays)
    straight(out)


def merge_later(out=DATA):
    from export_archive import PLAYER_NICKS
    found = mentions(out)
    for gone, kept in LATER_MERGES.items():
        one_player(out, gone, kept, now(out, kept) in PLAYER_NICKS, found)
    many(out, load(TWICE))
    many(out, load(SPLIT), 'of players with a page per clan')
    many(out, load(NAMED), 'of an account ClanBase names')
    straight(out)
    rows = load(out / 'search-players.json')
    dump(out / 'search-players.json', sorted(rows, key=lambda r: (-r[3], (r[1] or '').lower())))


def many(out, pairs, whose='of people a clan listed twice'):
    """one_player() for a lot of pages at once ({page that goes: page that stays}): each file is read and written once."""
    from export_archive import PLAYER_NICKS
    pages = {f: load(f) for f in (out / 'p').glob('*.json')}
    all_pages = {pl: P for shard in pages.values() for pl, P in shard.items()}

    def at(pl):
        return at(all_pages[pl]['moved']) if 'moved' in all_pages.get(pl, ()) else pl
    gone, fewer = set(), {'aa': 0, 'sh': 0}
    for a, b in pairs.items():
        a, b = at(a), at(b)
        if a == b:
            continue
        if a not in all_pages or b not in all_pages:  # a later export can know whose it was, or leave it out
            print(f'{a} into {b}: no such page, so left as it is')
            continue
        for g in add_page(all_pages[b], all_pages[a], b in PLAYER_NICKS):
            fewer[g] += 1
        all_pages[a] = {'moved': b}
        gone.add(a)
    if not gone:
        return 0
    for f, shard in pages.items():
        if shard.keys() & gone:
            shard.update({pl: all_pages[pl] for pl in shard.keys() & gone})
    into = {pl: at(pl) for pl in gone}
    kept = set(into.values())

    for f in (out / 'c').glob('*.json'):  # member lists: once, as on the latest page
        clans, changed = load(f), False
        for cid, C in clans.items():
            rows = {}
            for r in C.get('roster') or []:
                if into.get(r[0], r[0]) in kept:
                    rows.setdefault(into.get(r[0], r[0]), []).append(r)
            for pl, mine in rows.items():
                if all(r[0] == pl for r in mine):
                    continue
                changed = True
                stays = max(mine, key=lambda r: (r[11], r[1] == shown_there(cid, r[0]), r[7] or '9'))
                stays[0], stays[2] = pl, stays[2] or all_pages[pl]['country']
                if all(r[6] for r in mine):  # (no dates: on a list the site keeps by hand)
                    stays[6], stays[7] = min(r[6] for r in mine), max(r[7] for r in mine)
                if any(r[4] for r in mine):
                    stays[4] = 1
                    for c in all_pages[pl]['clans']:
                        if str(c['cid']) == cid:
                            c['leader'] = 1
                stays[3], stays[8] = next(((r[3], r[8]) for r in [stays, *mine] if r[3] and r[11] == stays[11]), (stays[3], stays[8]))  # its section
                C['roster'] = [r for r in C['roster'] if r is stays or not any(r is x for x in mine)]
        if changed:
            dump(f, clans)
    for f in pages:
        dump(f, pages[f])
    for f in [*(x for d in ('forum', 'log', 'm', 'x', 'l', 'n') for x in (out / d).glob('*.json')), *out.glob('forum-index*.json')]:
        text = f.read_text(encoding='utf-8')
        new = re.sub(r'\b[hp]id:\d+', lambda m: into.get(m[0], m[0]), text)
        if new != text:
            f.write_text(new, encoding='utf-8')
    rows = [r for r in load(out / 'search-players.json') if r[0] not in gone]
    for r in rows:
        if r[0] in kept:
            r[2], r[3] = r[2] or all_pages[r[0]]['country'], len(all_pages[r[0]]['clans'])
    dump(out / 'search-players.json', rows)
    for g, name in (('aa', 'index.json'), ('sh', 'index-sh.json')):
        idx = load(out / name)
        idx['totals']['players'] -= fewer[g]
        dump(out / name, idx)
    print(f'{len(gone)} pages {whose} are part of their other one now')
    return len(gone)


def straight(out):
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
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DATA
    merge(out)
    merge_later(out)
