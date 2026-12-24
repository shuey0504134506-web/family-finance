"""Shared encoding of local help screenshots for web and desktop."""
import hashlib
import json
from pathlib import Path

from PIL import Image


def encode_scenes(source: Path, output: Path, quality: int, size=None):
    manifest = json.loads((source / 'manifest.json').read_text())
    output.mkdir(parents=True, exist_ok=True)
    scenes = {}
    for key, target in manifest.items():
        png = source / f'{key}.png'
        filename = hashlib.sha1(png.read_bytes()).hexdigest()[:10] + '.webp'
        path = output / filename
        if not path.exists():
            with Image.open(png) as image:
                rgb = image.convert('RGB')
                if size:
                    rgb = rgb.resize(size, Image.Resampling.LANCZOS)
                rgb.save(path, 'WEBP', quality=quality, method=6)
        scenes[key] = dict(img=filename, **{k: round(v, 4) for k, v in target.items()})
    return scenes


def write_manifest(path: Path, scenes):
    path.write_text(json.dumps(scenes, ensure_ascii=False, indent=1) + '\n')
