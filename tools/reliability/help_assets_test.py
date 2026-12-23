"""Run both local help builders with synthetic files, outside the working tree."""
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest

from PIL import Image


class HelpGalleryTest(unittest.TestCase):
    def test_encoding(self):
        tools = Path(__file__).resolve().parents[1]
        for directory, langs, size in [('helpcap', ('he', 'en'), (540, 960)),
                                       ('helpcap-desktop', ('',), (32, 40))]:
            with self.subTest(directory=directory), TemporaryDirectory() as tmp:
                publish = runpy.run_path(str(tools / directory / 'publish.py'))['publish']
                source = Path(tmp) / 'input'
                output = Path(tmp) / 'help'
                manifest = Path(tmp) / 'scenes.json'
                for lang in langs:
                    root = source / lang
                    root.mkdir(parents=True)
                    for key in ('first', 'second'):
                        Image.new('RGBA', (32, 40), 'red').save(root / (key + '.png'))
                    (root / 'manifest.json').write_text(json.dumps({
                        'first': {'x': 0.123456}, 'second': {'x': 0.7},
                    }))
                publish(source, output, manifest)
                result = json.loads(manifest.read_text())
                for lang in langs:
                    scenes = result[lang] if lang else result
                    self.assertEqual(scenes['first']['x'], 0.1235)
                    self.assertEqual(scenes['first']['img'], scenes['second']['img'])
                    img = output / lang / scenes['first']['img']
                    with Image.open(img) as image:
                        self.assertEqual(image.size, size)
                previous = img.read_bytes()
                (source / langs[-1] / 'first.png').unlink()
                with self.assertRaises(FileNotFoundError):
                    publish(source, output, manifest)
                self.assertEqual(img.read_bytes(), previous)


if __name__ == '__main__':
    unittest.main()
