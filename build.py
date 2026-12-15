"""Build a self-contained, network-free MotionNotch HTML application."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
src = ROOT / 'src'
css = '\n'.join((src / name).read_text(encoding='utf-8') for name in ['styles.css', 'rig.css'])
js = (src / 'i18n.js').read_text(encoding='utf-8') + '\n' + '\n;\n'.join((src / name).read_text(encoding='utf-8') for name in ['core.js', 'io.js', 'rig.js', 'app.js'])
js = re.sub(r'</script', r'<\\/script', js, flags=re.IGNORECASE)
page = (src / 'index.html').read_text(encoding='utf-8').replace('<!-- STYLES -->', '<style>\n' + css + '\n</style>').replace('<!-- SCRIPTS -->', '<script>\n' + js + '\n</script>')
# Keep the license with the single-file application when copied on its own.
notice = (ROOT / 'LICENSE').read_text(encoding='utf-8')
if '--' in notice:
    raise ValueError('License text is not safe for an HTML comment')
page = page.replace('<!doctype html>', '<!doctype html>\n<!--\n' + notice + '-->', 1)
(ROOT / 'forgeframe.html').write_text(page, encoding='utf-8')
(ROOT / 'dist').mkdir(exist_ok=True)
(ROOT / 'dist' / 'index.html').write_text(page, encoding='utf-8')
(ROOT / 'deliverables').mkdir(exist_ok=True)
(ROOT / 'deliverables' / 'forgeframe.html').write_text(page, encoding='utf-8')
print('Built self-contained HTML:', len(page.encode()), 'bytes')
