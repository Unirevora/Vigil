"""Build optional private WOFF2 subsets. Never modify a source TTF."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'fonts' / 'subsets'


def ranges(points):
    start = end = min(points)
    for point in sorted(points)[1:]:
        if point != end + 1:
            yield f'U+{start:X}-{end:X}' if start != end else f'U+{start:X}'
            start = point
        end = point
    yield f'U+{start:X}-{end:X}' if start != end else f'U+{start:X}'


def build(name, common):
    source = ROOT / 'fonts' / (name + 'font.ttf')
    raw = source.read_bytes()
    cmap = set(TTFont(BytesIO(raw)).getBestCmap())
    groups = {}
    for point in sorted(cmap):
        # UI + common simplified Chinese first, rare characters on demand.
        bucket = 0 if point in common or point < 0x300 else 1 + point // 2048
        groups.setdefault(bucket, set()).add(point)
    parts = []
    for points in groups.values():
        font = TTFont(BytesIO(raw), recalcTimestamp=False)
        slicer = subset.Subsetter()
        slicer.populate(unicodes=points)
        slicer.subset(font)
        font.flavor = 'woff2'
        buf = BytesIO()
        font.save(buf)
        data = buf.getvalue()
        if set(TTFont(BytesIO(data)).getBestCmap()) != points:
            raise ValueError('Character map changed while subsetting')
        path = name + '-' + sha256(data).hexdigest()[:24] + '.woff2'
        (OUT / path).write_bytes(data)
        parts.append({'file': path, 'range': ','.join(ranges(points))})
    print(f'{name}: {len(cmap)} characters across {len(parts)} subsets')
    return {'sha256': sha256(raw).hexdigest(), 'parts': parts}


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    common = set(map(int, sys.stdin.read().split()))
    for row in range(0xB0, 0xD8):
        for col in range(0xA1, 0xFF):
            common.update(map(ord, bytes([row, col]).decode('gb2312', 'ignore')))
    faces = {name: build(name, common) for name in sys.argv[2:]}
    manifest = {'version': sys.argv[1], 'faces': faces}
    (OUT / 'manifest.json').write_text(json.dumps(manifest), encoding='utf8')
