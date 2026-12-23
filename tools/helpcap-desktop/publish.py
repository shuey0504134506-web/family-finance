"""Encode desktop help screenshots at their original dimensions."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copytree

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools'))
from help_assets import encode_scenes, write_manifest


def publish(source, output, manifest):
    with TemporaryDirectory() as tmp:
        scenes = encode_scenes(source, Path(tmp), 70)
        for old in output.glob('*.webp'):
            old.unlink()
        copytree(tmp, output, dirs_exist_ok=True)
        write_manifest(manifest, scenes)
    print(len(scenes), sum(f.stat().st_size for f in output.glob('*.webp')) // 1024, 'KB')


if __name__ == '__main__':
    publish(Path('/tmp/capdesk'), ROOT / 'desktop/src/assets/help', ROOT / 'desktop/src/ui/helpScenes.json')
