#!/usr/bin/env python3
"""The two pictures a shared link shows (backend/preview.js), drawn from the emblem in mockups/partials.js, and favicon.ico:

mockups/img/banner.png    1200x630, for the front page and Log in
mockups/img/clanbase.png  512x512, the emblem alone on a transparent background, for a clan, a player, a ladder and the rest
mockups/favicon.ico       16, 32 and 48 pixels, of mockups/img/icon.svg, for what can't read that one

Needs Firefox and Pillow. After changing them, raise PICTURES in backend/preview.js: apps keep a picture by its address.
"""
import base64
import re
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageChops

SITE = Path(__file__).resolve().parent.parent / 'mockups'
js = (SITE / 'partials.js').read_text(encoding='utf-8')
shapes = re.search(r'emblemShapes = `(.*?)`', js, re.S)[1]


def part(name):
    code = re.search(rf"const {name} = (?:\(cls = ''\) => )?`(.*?)`;", js, re.S)[1]
    return code.replace('${emblemShapes}', shapes).replace('${cls}', '')


font = base64.b64encode((SITE / 'fonts' / 'questrial.woff2').read_bytes()).decode()
EMBLEM, WORDMARK, DEFS = part('emblem'), part('wordmark'), part('defs')

BANNER = f'''{DEFS}<style>
@font-face {{ font-family: Questrial; src: url(data:font/woff2;base64,{font}); }}
body {{ background: radial-gradient(70% 90% at 50% 32%, rgba(255, 204, 0, .17), transparent 72%), linear-gradient(#17171a, #0a0a0b); font-family: Questrial; text-align: center; }}
main {{ padding-top: 74px; }}
main .emblem {{ width: 600px; display: block; margin: 0 auto; filter: drop-shadow(0 10px 26px rgba(0, 0, 0, .6)); }}
main .wordmark {{ width: 500px; display: block; margin: 40px auto 0; }}
h1 {{ margin: 44px 0 0; font-size: 46px; font-weight: 400; line-height: 1; color: #ffcc00; }}
p {{ margin: 20px 0 0; font-size: 32px; line-height: 1; color: #c9c9cf; }}
hr {{ position: absolute; left: 0; right: 0; bottom: 0; height: 6px; margin: 0; border: 0; background: linear-gradient(90deg, #6b4600, #ffcc00 50%, #6b4600); }}
</style><main>{EMBLEM}{WORDMARK}<h1>Back for Medal of Honor</h1><p>Allied Assault and Spearhead</p></main><hr>'''


def shot(body, w, h, back='#000'):
    with tempfile.TemporaryDirectory() as tmp:
        page, png = Path(tmp) / 'page.html', Path(tmp) / 'page.png'
        (Path(tmp) / 'profile').mkdir()
        page.write_text(f'<!doctype html><meta charset="utf-8"><style>html, body {{ margin: 0; width: {w}px; height: {h}px; overflow: hidden; background: {back}; }}</style>{body}', encoding='utf-8')
        subprocess.run(['firefox', '--headless', '--no-remote', '--profile', f'{tmp}/profile', '--screenshot', str(png), f'--window-size={w},{h}', page.as_uri()],
                       check=True, capture_output=True, timeout=90)
        return Image.open(png).convert('RGB')


def see_through(body, w, h):
    """On black and on white: what differs is how much of the background shows."""
    black, white = shot(body, w, h, '#000'), shot(body, w, h, '#fff')
    alpha = ImageChops.invert(ImageChops.subtract(white, black).split()[1])
    rgb, a = black.tobytes(), alpha.tobytes()
    return Image.frombytes('RGBA', (w, h), b''.join(bytes(min(255, round(v * 255 / x)) for v in rgb[i * 3:i * 3 + 3]) + bytes([x]) if x else bytes(4) for i, x in enumerate(a)))


if __name__ == '__main__':
    shot(BANNER, 1200, 630).save(SITE / 'img' / 'banner.png', optimize=True)
    logo = f'{DEFS}<style>.emblem {{ position: absolute; left: 6px; top: 156px; width: 500px; }}</style>{EMBLEM}'
    see_through(logo, 512, 512).save(SITE / 'img' / 'clanbase.png', optimize=True)
    icon = (SITE / 'img' / 'icon.svg').read_text(encoding='utf-8')
    # Drawn eight times as large and made smaller; without its own rule for sizes, which would see the large ones
    sizes = {n: re.sub(r'<style>.*?</style>', f'<style>.{"large" if n < 40 else "small"} {{ display: none }}</style>', icon, flags=re.S) for n in (16, 32, 48)}
    small = [see_through(code.replace('<svg ', f'<svg width="{n * 8}" height="{n * 8}" style="display:block" ', 1), n * 8, n * 8).convert('RGBa').resize((n, n), Image.LANCZOS).convert('RGBA') for n, code in sizes.items()]
    small[-1].save(SITE / 'favicon.ico', sizes=[(n, n) for n in sizes], append_images=small[:-1])
