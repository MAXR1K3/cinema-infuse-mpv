"""Check release inputs without displaying secrets or packaging untracked files."""
from pathlib import Path
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SKIP = {'.git', 'node_modules', 'downloads', 'staging', 'dist', 'runtime', '__pycache__', '.data'}
PRIVATE_DIRS = {'cache', 'trt_cache', 'watch_later', 'playback-progress', 'files', 'webdav'}
PRIVATE_FILES = {
    'config.local.json', 'ratings-settings.json', 'emby-session.json', 'user-data.json',
    'emby-server.json', 'cookies.txt', 'credentials.json', 'watch_history.jsonl',
}
TEXT = {
    '.js', '.cjs', '.json', '.html', '.css', '.md', '.txt', '.lua', '.vpy', '.py',
    '.conf', '.yml', '.yaml', '.glsl', '.lgpl', '.cmd', '.cpp', '.cs', '.sh', '.command',
}
IMAGES = {'docs/cinema.jpg', 'docs/library.jpg', 'docs/player.jpg'}
SENSITIVE = [
    re.compile(r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[A-Z0-9]{16})\b'),
    re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),
    re.compile(r'(?i)https?://(?:192\.168\.|10\.\d+\.|172\.(?:1[6-9]|2\d|3[01])\.)'),
    re.compile(r'(?i)[a-z]:[\\/]+users[\\/]+(?!public[\\/])[\w.-]+[\\/]+'),
    re.compile(r'(?i)(?:api[_-]?key|x-emby-token|access[_-]?token|password|secret)["\']?\s*[:=]\s*(?!(?:embySession|options)\.)["\']?[\w.+~/-]{16,}'),
    re.compile(r'(?i)authorization:\s*(?:basic|bearer)\s+[a-z0-9/+._-]{16,}'),
]
USERINFO = re.compile(r'(?i)https?://[^\s/@]+:[^\s/@]+@')
OPTION = re.compile(r'(?im)^\s*(?:\w*_)?(?:api_?key|token|password|secret)\s*=\s*["\']?[\w./+-]{3,}')


def inputs():
    if (ROOT / '.git').exists():
        data = subprocess.check_output(['git', 'ls-files', '--cached', '-z'], cwd=ROOT)
        return sorted(ROOT / p.decode('utf-8') for p in data.split(b'\0') if p)
    # Allow auditing an unpacked source archive without the Git metadata.
    return sorted(p for p in ROOT.rglob('*') if p.is_file()
                  and SKIP.isdisjoint(p.relative_to(ROOT).parts))


def check():
    errors = []
    files = inputs()
    for path in files:
        rel = path.relative_to(ROOT).as_posix()
        parts = set(rel.lower().split('/')[:-1])
        name = path.name.lower()
        if (not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(ROOT)
                or parts.intersection(SKIP | PRIVATE_DIRS) or name in PRIVATE_FILES
                or name.startswith('.env')):
            errors.append((rel, 'missing, private or linked input'))
            continue
        if path.stat().st_size > 5 * 1024 * 1024:
            errors.append((rel, 'over file size limit'))
            continue
        if rel in IMAGES and path.read_bytes().startswith(b'\xff\xd8\xff'):
            continue
        if (path.suffix.lower() not in TEXT and rel not in {'.gitignore', '.gitattributes', 'LICENSE'}
                and rel != 'platforms/macos/templates/MPVCinema'):
            errors.append((rel, 'unknown or binary resource'))
            continue
        try:
            content = path.read_text(encoding='utf-8-sig')
        except UnicodeDecodeError:
            errors.append((rel, 'expected UTF-8 input'))
            continue
        patterns = list(SENSITIVE)
        if '.test.' not in name:
            patterns.append(USERINFO)
        if path.suffix.lower() == '.conf':
            patterns.append(OPTION)
        if path.suffix.lower() == '.lua':
            # Lua needs quotes around literal strings. An options.field expression
            # is a variable reference, not a credential.
            patterns.append(re.compile(r'''(?im)^\s*(?:\w*_)?(?:api_?key|token|password|secret)\s*=\s*["'][\w./+-]{3,}'''))
        for index, pattern in enumerate(patterns):
            matches = pattern.finditer(content)
            if '.test.' in name and pattern is SENSITIVE[2]:
                continue  # WebDAV tests cover private network fixtures.
            if '.test.' in name and pattern is SENSITIVE[4]:
                matches = (m for m in matches if not re.search(
                    r'(?i)fake|test|secret|dummy|example|sample|demo|mock|private|placeholder|should|never|invalid|fixture',
                    re.split('[:=]', m[0], maxsplit=1)[-1]))
            if next(matches, None) is not None:
                errors.append((rel, 'credential or private address rule ' + str(index + 1)))
    if not files or errors:
        raise SystemExit(json.dumps({'failed': errors}, ensure_ascii=False, indent=2))
    print(json.dumps({'audit': 'passed', 'files': len(files), 'bytes': sum(p.stat().st_size for p in files)}))
    return files


if __name__ == '__main__':
    check()
