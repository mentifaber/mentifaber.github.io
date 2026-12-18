"""The two flagship marks, drawn as vectors: Mentifaber's M and AutoFaber's AF.
A bevelled gold shield with a window of deep space in it, the monogram drawn as a lit filament with stars at its joints,
and two gold orbits that pass behind the shield and come round in front of it. The siblings share the gold; Mentifaber's
space is ember-warm, AutoFaber's carries a cool mind-glow.
    python3 tools/site/brand_studio.py          → assets/brand/mark.svg, assets/brand/autofaber-mark.svg (+ -mask variants)"""
import math, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHIELD = "M256 84L382 132Q386 262 346 334Q310 394 256 428Q202 394 166 334Q126 262 130 132Z"
CX, CY = 256, 254

LETTERS = {
    "M": [[(186, 340), (186, 178), (256, 270), (326, 178), (326, 340)]],
    "AF": [[(166, 340), (210, 178), (254, 340)], [(183, 284), (237, 284)], [(280, 340), (280, 178), (350, 178)], [(280, 256), (336, 256)]],
}
THEMES = {
    "M": dict(space=("#2a1206", "#100604", "#040202"), neb=("#ff8a2a", "#c8401a"), glow="#ffb84a", core="#fff4d0", accent="#ffd27a", gem=("#fff0b0", "#ffb020", "#8a4a00")),
    "AF": dict(space=("#06202a", "#040c18", "#020306"), neb=("#3ad8ff", "#7a4aff"), glow="#7ae8ff", core="#f0fdff", accent="#ffd27a", gem=("#e8ffff", "#3ad8ff", "#0a4a8a")),
}


def stars(n, seed, x0=0, y0=0, w=512, h=512, rmax=1.6):
    out = []
    for k in range(n):
        x = x0 + (k * 7919 * seed) % w; y = y0 + (k * 104729 + seed * 31) % h
        r = .5 + ((k * 13 + seed) % 7) / 7 * rmax; o = .25 + ((k * 17) % 10) / 14
        out.append(f'<circle cx="{x}" cy="{y}" r="{r:.2f}" fill="#fff" opacity="{o:.2f}"/>')
    return "".join(out)


def mark(key, mask=False):
    t = THEMES[key]; segs = LETTERS[key]
    scale = lambda s: f'transform="translate({CX} {CY}) scale({s}) translate({-CX} {-CY})"'
    defs = f"""
<radialGradient id="bg" cx="50%" cy="46%" r="70%"><stop offset="0" stop-color="#141018"/><stop offset=".6" stop-color="#07060a"/><stop offset="1" stop-color="#000"/></radialGradient>
<radialGradient id="n1" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="{t['neb'][0]}" stop-opacity=".55"/><stop offset="1" stop-color="{t['neb'][0]}" stop-opacity="0"/></radialGradient>
<radialGradient id="n2" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="{t['neb'][1]}" stop-opacity=".45"/><stop offset="1" stop-color="{t['neb'][1]}" stop-opacity="0"/></radialGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".22" stop-color="#f6c862"/><stop offset=".5" stop-color="#b8741e"/><stop offset=".72" stop-color="#e8a640"/><stop offset="1" stop-color="#5a3008"/></linearGradient>
<linearGradient id="goldDark" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#3a1e04"/><stop offset=".5" stop-color="#8a5414"/><stop offset="1" stop-color="#d89a3a"/></linearGradient>
<linearGradient id="ring" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a3008"/><stop offset=".3" stop-color="#ffd884"/><stop offset=".55" stop-color="#c8801e"/><stop offset=".8" stop-color="#fff0c0"/><stop offset="1" stop-color="#6a3a0a"/></linearGradient>
<radialGradient id="panel" cx="42%" cy="34%" r="80%"><stop offset="0" stop-color="{t['space'][0]}"/><stop offset=".55" stop-color="{t['space'][1]}"/><stop offset="1" stop-color="{t['space'][2]}"/></radialGradient>
<linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/></linearGradient>
<radialGradient id="flare" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="{t['core']}" stop-opacity=".9"/><stop offset="1" stop-color="{t['glow']}" stop-opacity="0"/></radialGradient>
<filter id="g6" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="g14" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>
<filter id="g3" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="drop" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="16" stdDeviation="18" flood-color="#000" flood-opacity=".7"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .5 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
<clipPath id="inner"><path d="{SHIELD}" {scale(.8)}/></clipPath>
<clipPath id="front1"><rect x="-200" y="{CY + 8}" width="912" height="400" transform="rotate(-18 {CX} {CY + 8})"/></clipPath>
<clipPath id="front2"><rect x="-200" y="{CY + 34}" width="912" height="400" transform="rotate(14 {CX} {CY + 34})"/></clipPath>"""

    ring = lambda rx, ry, rot, cy, w: (f'<g transform="rotate({rot} {CX} {cy})"><ellipse cx="{CX}" cy="{cy}" rx="{rx}" ry="{ry}" fill="none" stroke="{t["glow"]}" stroke-width="{w + 10}" opacity=".18" filter="url(#g6)"/>'
                                       f'<ellipse cx="{CX}" cy="{cy}" rx="{rx}" ry="{ry}" fill="none" stroke="url(#ring)" stroke-width="{w}"/>'
                                       f'<ellipse cx="{CX}" cy="{cy}" rx="{rx}" ry="{ry}" fill="none" stroke="#fff6d8" stroke-width="1.4" opacity=".7" stroke-dasharray="{rx * 1.4:.0f} {rx * 5:.0f}"/></g>')
    rings = ring(216, 66, -18, CY + 8, 9) + ring(196, 50, 14, CY + 34, 6)

    pts = [p for s in segs for p in s]
    lines = "".join(f'<polyline points="{" ".join(f"{x},{y}" for x, y in s)}" fill="none" stroke-linecap="round" stroke-linejoin="round"' for s in segs)
    glow_wide = lines.replace("<polyline", f'<polyline stroke="{t["glow"]}" stroke-width="40" opacity=".5" filter="url(#g14)"').replace('stroke-linejoin="round"', 'stroke-linejoin="round"/>')
    glow_mid = lines.replace("<polyline", f'<polyline stroke="{t["glow"]}" stroke-width="17" opacity=".95" filter="url(#g3)"').replace('stroke-linejoin="round"', 'stroke-linejoin="round"/>')
    core = lines.replace("<polyline", f'<polyline stroke="{t["core"]}" stroke-width="7"').replace('stroke-linejoin="round"', 'stroke-linejoin="round"/>')
    beads = []
    for s in segs:
        for (x1, y1), (x2, y2) in zip(s, s[1:]):
            n = max(2, int(math.hypot(x2 - x1, y2 - y1) / 22))
            beads += [(x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n) for k in range(1, n)]
    bead_svg = "".join(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.6" fill="{t["core"]}"/>' for x, y in beads)
    node_svg = "".join(f'<circle cx="{x}" cy="{y}" r="16" fill="url(#flare)" opacity=".9"/><circle cx="{x}" cy="{y}" r="6" fill="#fff"/>' for x, y in pts)
    fx, fy = segs[0][1] if key == "M" else segs[0][1]
    flare = (f'<g transform="translate({fx} {fy})"><circle r="34" fill="url(#flare)" opacity=".85"/>'
             f'<path d="M0-46L4-4 46 0 4 4 0 46-4 4-46 0-4-4Z" fill="#fff" opacity=".9"/><path d="M0-22L2-2 22 0 2 2 0 22-2 2-22 0-2-2Z" fill="#fff" transform="rotate(45)" opacity=".7"/></g>')

    body = (f'<rect width="512" height="512" fill="url(#bg)"/>'
            f'<circle cx="150" cy="170" r="190" fill="url(#n1)" opacity=".6"/><circle cx="380" cy="360" r="180" fill="url(#n2)" opacity=".5"/>'
            f'{stars(70, 3 if key == "M" else 5)}'
            f'<path d="{SHIELD}" fill="{t["glow"]}" opacity=".22" filter="url(#g14)" {scale(1.06)}/>'
            + "".join(f'<path d="M{CX} {CY}L{CX + 300 * math.cos(a - .035):.0f} {CY + 300 * math.sin(a - .035):.0f}L{CX + 300 * math.cos(a + .035):.0f} {CY + 300 * math.sin(a + .035):.0f}Z" fill="{t["glow"]}" opacity=".06"/>' for a in [k * math.pi / 14 for k in range(28)])
            + f'{rings}'
            f'<g filter="url(#drop)"><path d="{SHIELD}" fill="url(#gold)"/></g>'
            f'<path d="{SHIELD}" fill="url(#goldDark)" {scale(.93)}/>'
            f'<path d="{SHIELD}" fill="url(#gold)" {scale(.885)}/>'
            f'<path d="{SHIELD}" fill="url(#panel)" {scale(.8)}/>'
            f'<g clip-path="url(#inner)">{stars(90, 11 if key == "M" else 13, 120, 100, 280, 330, 1.2)}'
            f'<circle cx="{CX - 40}" cy="{CY - 60}" r="120" fill="url(#n1)" opacity=".5"/><path d="M130 84L256 254 382 84Z" fill="#fff" opacity=".05"/></g>'
            f'<path d="{SHIELD}" fill="none" stroke="url(#edge)" stroke-width="3" {scale(.995)}/>'
            f'<path d="{SHIELD}" fill="none" stroke="#3a1e04" stroke-width="1.6" opacity=".7" {scale(.955)}/><path d="{SHIELD}" fill="none" stroke="#fff0c0" stroke-width="1" opacity=".5" {scale(.948)}/>'
            + "".join(f'<circle cx="{x}" cy="{y}" r="4.2" fill="url(#gold)" stroke="#3a1e04" stroke-width="1"/><circle cx="{x - 1.2}" cy="{y - 1.2}" r="1.3" fill="#fff8e0"/>' for x, y in [(150, 142), (362, 142), (162, 290), (350, 290)])
            + f'<g transform="translate({CX} 90)" filter="url(#drop)"><path d="M0-26L22-6 0 26-22-6Z" fill="{t["gem"][2]}"/><path d="M0-26L22-6 0 0Z" fill="{t["gem"][1]}"/><path d="M0-26L-22-6 0 0Z" fill="{t["gem"][0]}"/><path d="M-22-6L0 26 0 0Z" fill="{t["gem"][1]}" opacity=".8"/><path d="M-8-16L-2-20" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>'
            + f'<circle cx="{CX}" cy="88" r="30" fill="url(#flare)" opacity=".45"/>'
            f'<path d="M140 138L256 92" stroke="#fff8e0" stroke-width="5" stroke-linecap="round" opacity=".75"/>'
            f'{glow_wide}{glow_mid}{core}{bead_svg}{node_svg}{flare}'
            f'<g clip-path="url(#front1)">{ring(216, 66, -18, CY + 8, 9)}</g><g clip-path="url(#front2)">{ring(196, 50, 14, CY + 34, 6)}</g>'
            f'<rect width="512" height="512" fill="#808080" filter="url(#grain)" opacity=".06" style="mix-blend-mode:overlay"/>')
    if mask:  # a round launcher crops the corners: draw the whole mark a little smaller inside the safe zone
        body = f'<rect width="512" height="512" fill="#000"/><g transform="translate(256 256) scale(.8) translate(-256 -256)">{body}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n<defs>{defs}</defs>\n{body}\n</svg>\n'


if __name__ == "__main__":
    out = os.path.join(ROOT, "assets/brand")
    for key, name in [("M", "mark"), ("AF", "autofaber-mark")]:
        open(os.path.join(out, name + ".svg"), "w").write(mark(key))
        open(os.path.join(out, name + "-mask.svg"), "w").write(mark(key, True))
    print("drew mark.svg, autofaber-mark.svg")
