"""Encode the two web help galleries and their translated scene maps."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copytree

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools'))
from help_assets import encode_scenes, write_manifest


def publish(source, output, manifest):
    with TemporaryDirectory() as tmp:
        galleries = {
            lang: encode_scenes(source / lang, Path(tmp) / lang, 72, (540, 960))
            for lang in ('he', 'en')
        }
        for old in output.rglob('*.webp'):
            old.unlink()
        copytree(tmp, output, dirs_exist_ok=True)
        write_manifest(manifest, galleries)
    print({lang: len(rows) for lang, rows in galleries.items()},
          sum(f.stat().st_size for f in output.rglob('*.webp')) // 1024, 'KB')


if __name__ == '__main__':
    publish(Path('/tmp/capshots'), ROOT / 'public/help', ROOT / 'src/features/help/scenes.json')
