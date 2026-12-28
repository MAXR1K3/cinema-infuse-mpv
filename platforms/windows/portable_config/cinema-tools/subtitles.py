"""Cinema Player optional subtitle helper. JSON in/out, no media access."""
import concurrent.futures
import hashlib
import html
import io
import json
import os
from pathlib import Path
import re
import secrets
import sys
import time
import unicodedata
import urllib.parse as url
import urllib.request as http
import zipfile

CACHE = Path(__file__).resolve().parents[1] / 'cache' / 'cinema-subtitles'
LIMIT = 4 * 1024 * 1024
FORMATS = {'.srt', '.ass', '.ssa', '.vtt'}
SUBHD = 'https://subhd.tv'
LANGS = {'zho': '简体', 'zht': '繁体', 'zhe': '双语', 'chi': '中文', 'eng': '英语',
         'jpn': '日语', 'kor': '韩语', 'spa': '西语', 'fra': '法语', 'deu': '德语'}
KEYS = {'all', 'chinese', 'bilingual'}


class Problem(Exception):
    pass


class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise Problem('字幕站要求跳转，请改选其他字幕')


def session():
    return http.build_opener(NoRedirect(), http.HTTPCookieProcessor())


def trusted(address, pattern):
    parsed = url.urlsplit(address)
    if (parsed.scheme != 'https' or not re.fullmatch(pattern, parsed.netloc, re.I)
            or '\\' in address or len(address) > 2048):
        raise Problem('已拒绝未知字幕地址')
    return address


def get(opener, address, payload=None, referer=None, limit=LIMIT):
    headers = {'User-Agent': 'CinemaPlayer/1.7', 'Accept-Encoding': 'identity'}
    if referer:
        headers['Referer'] = referer
    if payload is not None:
        headers['Content-Type'] = 'application/json'
        payload = json.dumps(payload).encode('utf-8')
    with opener.open(http.Request(address, payload, headers), timeout=7) as reply:
        if reply.status != 200 or int(reply.headers.get('Content-Length') or 0) > limit:
            raise Problem('字幕站响应异常或文件过大')
        body = reply.read(limit + 1)
        if not body or len(body) > limit:
            raise Problem('字幕为空或文件过大')
        return body


def text(s):
    return ' '.join(html.unescape(re.sub(r'<[^>]{0,800}>', ' ', s)).split())[:230]


def norm(s):
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', s)).lower()


def chinese(s):
    if s.isascii():
        return int(s)
    n = '零一二三四五六七八九'.find
    if '十' in s:
        a, b = s.split('十', 1)
        return (n(a) if a else 1) * 10 + (n(b) if b else 0)
    return n(s)


def coords(value):
    s = value.replace('_', ' ').lower()
    season = re.search(r'(?:\bs|season[ .-]*)(\d{1,2})(?=e|\b)|第([零一二三四五六七八九十\d]{1,3})季', s)
    episode = re.search(r'(?:\bs\d{1,2}[ .-]*|\b)e(?:p|pisode)?[ .-]*(\d{1,3})(?!\d)|第([零一二三四五六七八九十\d]{1,3})[集话話]', s)
    pair = re.search(r'\b(\d{1,2})x(\d{1,3})\b', s)
    if pair:
        return int(pair[1]), int(pair[2])
    return tuple(chinese(m[1] or m[2]) if m else None for m in (season, episode))


def identify(request):
    name = str(request.get('name') or '')[:220]
    query = str(request.get('query') or '').strip()[:100]
    for v in (name, query):
        if (re.search(r'[/\\?&#=:@%]|\b(?:token|access[_-]?key|password)\b|[\x00-\x1f]', v, re.I)
                or re.search(r'[a-z0-9_-]{35,}', v, re.I)):
            raise Problem('请输入片名，不要使用播放地址或路径')
    s, e = coords(name)
    qs, qe = coords(query)
    if (qs is not None and s not in (qs, None)) or (qe is not None and e not in (qe, None)):
        raise Problem('与当前播放季集不符')
    s, e = s if s is not None else qs, e if e is not None else qe
    if (s is None) != (e is None):
        raise Problem('请在关键词中补全季集，例如 剧名 S01E02')
    title = re.sub(r'^[\[【][^\]】]{1,35}[\]】]\s*', '', query or name).replace('_', ' ')
    year = re.search(r'(?<!\d)((?:19|20)\d\d)(?!\d)', title[1:])
    title = re.split(r'(?i)\bs\d{1,2}(?=e|\b)|\b\d{1,2}x\d{1,3}\b|第[零一二三四五六七八九十\d]+[季集]|'
                     r'\b(?:season|episode|2160p?|1080p?|720p?|4k|bluray|web[ .-]?dl|hdtv|remux|bdri?p|x26[45])\b', title, maxsplit=1)[0]
    if year and year.start() + 1 < len(title):
        title = title[:year.start() + 1]
    title = ' '.join(re.sub(r'[\[\](){}（）.]+', ' ', title).split()).strip(' ·-–—')
    if not norm(title) or len(title) > 85 or re.fullmatch(r'(?:[a-f0-9-]{12,}|stream|index|video|master)', title, re.I):
        raise Problem('未能识别影片，请手动输入片名和季集')
    return {'title': title, 'year': year[1] if year else '', 'season': s, 'episode': e,
            'coord': f'S{s:02d}E{e:02d}' if e is not None else ''}


def match(info, label, strict=True):
    s, e = coords(label)
    if info['episode'] is None:
        if e is not None or s is not None:
            return False
        years = re.findall(r'(?<!\d)(?:19|20)\d\d(?!\d)', label)
        return not (info['year'] and years and info['year'] not in years)
    if (s is not None and s != info['season']) or (e is not None and e != info['episode']):
        return False
    return (not strict) or (s is not None and e is not None)


def subhd(info):
    body = get(session(), SUBHD + '/search/' + url.quote(info['title'], safe='')).decode('utf8', 'replace')
    if re.search(r'cf-chl-|just a moment|verify you are human', body, re.I):
        raise Problem('SubHD 需要在原站验证')
    result = []
    for block in re.split(r'<div\b[^>]*class=["\'][^"\']*\bbg-white\b[^"\']*\bmb-4\b[^"\']*["\']', body)[1:55]:
        link = re.search(r'<a\b[^>]*href=["\']/a/([a-zA-Z0-9]{1,36})["\'][^>]*>(.*?)</a>', block, re.S)
        if not link:
            continue
        def piece(css):
            hit = re.search(r'<div\b[^>]*class=["\'][^"\']*\b' + css + r'\b[^"\']*["\'][^>]*>(.*?)</div>', block, re.S)
            return text(hit[1]) if hit else ''
        title, rel, tags = text(link[2]), piece('view-text'), piece('text-truncate')
        label = title + ' ' + rel
        if norm(info['title']) not in norm(label) or not match(info, label):
            continue
        lang = next((lang for lang in ('双语', '简体', '繁体', '中文', '英语', '日语', '韩语') if lang in tags), '未标注')
        fmt = re.search(r'\b(?:SRT|ASS|SSA|VTT)\b', tags.upper())
        result.append(dict(id='subhd-' + link[1], providerName='SubHD', release=rel or title,
                           title=title, language=lang, format=fmt[0] if fmt else ''))
    return result


def stremio(info):
    kind = 'series' if info['coord'] else 'movie'
    opener = session()
    name = url.quote(info['title'], safe='')
    data = json.loads(get(opener, f'https://v3-cinemeta.strem.io/catalog/{kind}/top/search={name}.json'))
    ids = {x.get('imdb_id') or x.get('id') for x in data.get('metas', [])
           if x.get('type') == kind and norm(x.get('name') or '') == norm(info['title'])
           and (not info['year'] or str(x.get('releaseInfo') or '')[:4] == info['year'])}
    if len(ids) != 1:
        return []
    imdb = ids.pop()
    if not re.fullmatch(r'tt\d{5,12}', imdb or ''):
        return []
    target = imdb + (f":{info['season']}:{info['episode']}" if info['coord'] else '')
    subs = json.loads(get(opener, f'https://opensubtitles-v3.strem.io/subtitles/{kind}/{target}.json'))
    result = []
    for row in subs.get('subtitles', [])[:1400]:
        lang = LANGS.get(row.get('lang'))
        sid = str(row.get('id') or '')
        filename = str(row.get('subtitleFileName') or '')
        ext = Path(filename).suffix.lower()
        if not lang or not re.fullmatch(r'\d{1,15}', sid) or ext not in FORMATS:
            continue
        if info['coord'] and (str(row.get('season')) != str(info['season']) or str(row.get('episode')) != str(info['episode'])):
            continue
        if not match(info, filename, strict=False):
            continue
        try:
            address = trusted(row.get('url') or '', r'subs\d+\.strem\.io')
        except Problem:
            continue
        result.append(dict(id='opensub-' + sid, providerName='OpenSubtitles', title=info['title'],
                           release=filename[:180], format=ext[1:].upper(), language=lang, address=address))
    return result


def download_subhd(row):
    sid = row['id'][6:]
    if not re.fullmatch(r'[a-zA-Z0-9]{1,36}', sid):
        raise Problem('字幕条目失效')
    opener = session()
    payload = {'sid': sid}
    prepared = json.loads(get(opener, SUBHD + '/api/sub/prepare-download', payload, SUBHD + '/a/' + sid))
    page = '/down/' + sid
    if not prepared.get('success') or prepared.get('url') != page:
        raise Problem('SubHD 需要在原站验证，可选择其他来源')
    body = get(opener, SUBHD + page).decode('utf8', 'replace')
    if re.search('captcha|turnstile|人机验证|请输入验证码', body, re.I):
        raise Problem('SubHD 需要在原站验证，可选择其他来源')
    data = json.loads(get(opener, SUBHD + '/api/sub/down', payload, SUBHD + page))
    if not data.get('success') or not data.get('pass') or not data.get('url'):
        raise Problem('SubHD 暂未提供直连，可选择其他来源')
    address = trusted(data['url'], r'dl[a-z0-9-]*\.subhd\.(?:tv|me)')
    name = url.unquote(url.urlsplit(address).path.split('/')[-1])
    if Path(name).suffix.lower() not in FORMATS | {'.zip'}:
        raise Problem('仅支持文本字幕与 ZIP 压缩包')
    return get(session(), address, limit=8 * LIMIT), name


def unpack(data, name, info, language):
    if not match(info, name, strict=False):
        raise Problem('字幕与影片的年份或季集不符')
    if Path(name).suffix.lower() != '.zip':
        return data, Path(name).suffix.lower()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = archive.infolist()
        if len(members) > 180 or sum(x.file_size for x in members) > 80 * 1024**2:
            raise Problem('压缩包超出安全限制')
        choices = []
        for member in members:
            filename = member.filename
            ext = Path(filename).suffix.lower()
            if (ext not in FORMATS or member.is_dir() or member.flag_bits & 1
                    or not 0 < member.file_size <= LIMIT or member.file_size > 200 * member.compress_size
                    or filename.startswith(('/', '\\')) or ':' in filename or '..' in filename.replace('\\', '/').split('/')
                    or not match(info, filename, strict=False)):
                continue
            if info['coord'] and not match(info, filename) and len(members) > 1:
                continue
            bilingual = bool(re.search(r'双语|雙語|双字|中英|chs[\W_]*eng|zh[\W_]*en', filename, re.I))
            chinese = bool(re.search(r'简体|简中|繁体|中文|chs|cht|zh|chi|cn', filename, re.I))
            choices.append((3 * bilingual + 2 * chinese + (language in filename), member, ext))
        if not choices:
            raise Problem('ZIP 中没有匹配当前影片或集数的文本字幕')
        _, selected, ext = max(choices, key=lambda x: x[0])
        with archive.open(selected) as stream:
            return stream.read(LIMIT + 1), ext


def validate(data, ext):
    if not 0 < len(data) <= LIMIT or ext not in FORMATS:
        raise Problem('字幕过大或格式无效')
    for codec in ('utf-8-sig', 'utf-16' if data.startswith((b'\xff\xfe', b'\xfe\xff')) else 'gb18030', 'big5'):
        try:
            body = data.decode(codec)
            break
        except UnicodeError:
            pass
    else:
        raise Problem('字幕编码无法识别')
    if ('\0' in body or re.search(r'(?i)<!doctype|<html|<script|\[Fonts\]|\[Graphics\]', body)
            or not re.search(r'(?im)^\s*(?:(?:\d{1,3}:)?\d\d:\d\d[.,]\d{1,3}\s+-->|Dialogue\s*:)', body)):
        raise Problem('下载内容不是有效的文本字幕')
    if ext in {'.ass', '.ssa'} and '[events]' not in body.lower():
        raise Problem('ASS 字幕缺少事件信息')
    return body.encode('utf-8-sig')


def store(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.' + secrets.token_hex(8) + '.tmp')
    try:
        tmp.write_bytes(body)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def search(info, request, ticket):
    path = CACHE / (ticket + '.json')
    lang = request.get('language', 'all')
    if lang not in KEYS:
        raise Problem('不支持的语言')
    if path.exists() and time.time() - path.stat().st_mtime < 600:
        data = json.loads(path.read_text('utf8'))
    else:
        items, notices = {}, []
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            jobs = {name: pool.submit(fn, info) for name, fn in (('SubHD', subhd), ('OpenSubtitles', stremio))}
            for name, job in jobs.items():
                try:
                    for item in job.result():
                        items[item['id']] = item
                except Problem as ex:
                    notices.append(str(ex))
                except Exception:
                    notices.append(name + ' 暂不可用')
        data = {'items': items, 'notice': ' · '.join(notices)}
        if items:
            store(path, json.dumps(data).encode('utf-8'))
    def rank(row):
        return {'双语': 0, '简体': 1, '中文': 2, '繁体': 3, '英语': 4}.get(row['language'], 5)
    results, per = [], {}
    for row in sorted(data['items'].values(), key=rank):
        if (lang == 'chinese' and rank(row) > 3) or (lang == 'bilingual' and rank(row) != 0):
            continue
        key = (row['language'], row['providerName'])
        if per.get(key, 0) >= 8:
            continue
        per[key] = per.get(key, 0) + 1
        results.append({k: v for k, v in row.items() if k != 'address'})
    return dict(ticket=ticket, items=results[:40], query=info['title'], coordinate=info['coord'],
                notice=data['notice'])


def main(request):
    info = identify(request)
    ticket = hashlib.sha256(json.dumps(info, sort_keys=True).encode()).hexdigest()
    if request.get('action') == 'search':
        return search(info, request, ticket)
    path = CACHE / (ticket + '.json')
    key = request.get('resultId') or ''
    if (request.get('action') != 'apply' or request.get('ticket') != ticket or not path.is_file()
            or time.time() - path.stat().st_mtime > 600):
        raise Problem('字幕结果已过期，请重新搜索')
    row = json.loads(path.read_text('utf8'))['items'].get(key)
    if not row or row.get('id') != key:
        raise Problem('字幕结果失效')
    stem = hashlib.sha256((ticket + key).encode()).hexdigest()
    for ext in FORMATS:
        target = CACHE / (stem + ext)
        if target.is_file() and target.stat().st_size <= LIMIT and not target.is_symlink():
            validate(target.read_bytes(), ext)
            return {'ok': True, 'filename': target.name}
    if key.startswith('subhd-'):
        data, name = download_subhd(row)
    else:
        addr = trusted(row['address'], r'subs\d+\.strem\.io')
        data, name = get(session(), addr), row['release']
    data, ext = unpack(data, name, info, row['language'])
    target = CACHE / (stem + ext)
    store(target, validate(data, ext))
    return {'ok': True, 'filename': target.name}


if __name__ == '__main__':
    try:
        result = main(json.loads(sys.argv[1] if len(sys.argv) == 2 else sys.stdin.buffer.read(8193)))
    except Problem as exc:
        result = {'error': str(exc)}
    except Exception:
        result = {'error': '字幕连接或解析失败，请重试或改选其他来源'}
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode('utf-8'))
