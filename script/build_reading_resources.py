#!/usr/bin/env python3
"""Build pinned, offline reading metadata without changing the frozen dictionary.

Only standard-library modules are required. Source bytes are SHA256-checked.
Every source here may be redistributed (see DATA-SOURCES.md); the -ly adverb
relation is derived by rule from ECDICT, not taken from a morphology database.
No model or browser is accessed. Large source files stay in data/cache.
"""
import argparse
import csv
import hashlib
import io
import json
import posixpath
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / 'resources/reading/sources.json'
TOKEN = re.compile(r"^[a-z]+(?:['-][a-z]+)*$")
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
RNS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
EXPECTED_CSV_SHA = 'd1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc'
EXPECTED_DICT_SHA = '7c8ef30b72313b9ac49bb4604cb645e4f6b5f16700f081a17aad35112f113838'


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def normalized(word):
    return str(word).strip().lower().replace('’', "'")


def write_json(destination, value):
    raw = (json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n').encode('utf-8')
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + '.part')
    temporary.write_bytes(raw)
    temporary.replace(destination)
    return {'file': str(destination), 'bytes': len(raw), 'sha256': digest(raw)}


def source_file(spec, source_dir, offline):
    if spec.get('bundledPath'):
        filename = ROOT / spec['bundledPath']
    else:
        filename = source_dir / spec['filename']
    if not filename.exists():
        if offline:
            raise ValueError('Missing cached source in offline mode: ' + str(filename))
        filename.parent.mkdir(parents=True, exist_ok=True)
        temporary = filename.with_suffix(filename.suffix + '.download')
        # curl uses the system trust store on macOS; never disable certificate checks.
        subprocess.run(['curl', '--fail', '--location', '--silent', '--show-error',
                        '--max-time', '180', '--max-filesize', str(32 * 1024 * 1024),
                        '--output', str(temporary), spec['url']], check=True)
        if digest(temporary.read_bytes()) != spec['sha256']:
            temporary.unlink()
            raise ValueError('Source SHA256 mismatch: ' + spec['id'])
        temporary.replace(filename)
    if digest(filename.read_bytes()) != spec['sha256']:
        raise ValueError('Cached source SHA256 mismatch: ' + spec['id'])
    return filename


def xlsx_rows(raw):
    """Yield (worksheet name, rows) from OOXML, including sparse cell positions."""
    archive = zipfile.ZipFile(io.BytesIO(raw))
    shared = []
    if 'xl/sharedStrings.xml' in archive.namelist():
        strings = ET.fromstring(archive.read('xl/sharedStrings.xml'))
        shared = [''.join(si.itertext()) for si in strings]
    relationships = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
    targets = {item.attrib['Id']: item.attrib['Target'] for item in relationships}
    workbook = ET.fromstring(archive.read('xl/workbook.xml'))
    for sheet in workbook.findall('m:sheets/m:sheet', NS):
        name = sheet.attrib['name']
        target = targets[sheet.attrib[RNS]]
        target = target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/' + target)
        rows = []
        for _, element in ET.iterparse(io.BytesIO(archive.read(target)), events=('end',)):
            if element.tag != '{' + NS['m'] + '}row':
                continue
            values = []
            for cell in element.findall('m:c', NS):
                letters = re.match(r'[A-Z]+', cell.attrib.get('r', 'A1')).group()
                column = 0
                for letter in letters:
                    column = column * 26 + ord(letter) - 64
                while len(values) < column:
                    values.append('')
                value = cell.find('m:v', NS)
                if cell.attrib.get('t') == 's' and value is not None:
                    text = shared[int(value.text)]
                elif cell.attrib.get('t') == 'inlineStr':
                    text = ''.join(cell.find('m:is', NS).itertext())
                else:
                    text = value.text if value is not None else ''
                values[column - 1] = text
            rows.append(values)
            element.clear()
        yield name, rows


def pos_tag(value):
    value = str(value).strip().lower().rstrip('.')
    return {'noun': 'n', 'verb': 'v', 'adjective': 'adj', 'adverb': 'adv',
            'pronoun': 'pron', 'preposition': 'prep', 'conjunction': 'conj',
            'determiner': 'det', 'number': 'num', 'numeral': 'num',
            'interjection': 'interj', 'exclamation': 'interj',
            'indefinite article': 'det', 'definite article': 'det',
            'modal verb': 'v', 'auxiliary verb': 'v',
            'nn': 'n', 'nns': 'n', 'vb': 'v', 'jj': 'adj', 'rb': 'adv'}.get(value, value)


def build(args):
    specs = json.loads(MANIFEST.read_text(encoding='utf-8'))
    sources = {spec['id']: source_file(spec, args.sources_dir, args.offline) for spec in specs['sources']}
    words = {}
    counts = {}

    def entry(word):
        word = normalized(word)
        if not TOKEN.fullmatch(word) or len(word) > 80:
            return None
        return words.setdefault(word, {})

    def add_cefr(word, level, pos, source):
        data = entry(word)
        if data is None:
            return
        record = {'level': level.upper(), 'pos': pos_tag(pos), 'source': source}
        values = data.setdefault('cefr', [])
        if record not in values:
            values.append(record)

    zipped = zipfile.ZipFile(sources['cefrj16'].open('rb'))
    xlsx = zipped.read(next(name for name in zipped.namelist() if name.endswith('.xlsx')))
    cefr_count = 0
    for name, rows in xlsx_rows(xlsx):
        if name != 'ALL':
            continue
        header = [str(x).strip().lower() for x in rows[0]]
        for row in rows[1:]:
            data = dict(zip(header, row))
            if data.get('cefr') in ('A1', 'A2', 'B1', 'B2'):
                cefr_count += 1
                add_cefr(data['headword'], data['cefr'], data.get('pos', ''), 'cefrj16')
    if cefr_count != 7801:
        raise ValueError('Unexpected CEFR-J ALL row count: ' + str(cefr_count))
    counts['cefrjRows'] = cefr_count

    with sources['octanove10'].open(encoding='utf-8-sig', newline='') as stream:
        octanove = [row for row in csv.DictReader(stream) if row.get('CEFR') in ('C1', 'C2')]
    for row in octanove:
        add_cefr(row['headword'], row['CEFR'], row['pos'], 'octanove10')
    if len(octanove) != 2136:
        raise ValueError('Unexpected Octanove C1/C2 row count: ' + str(len(octanove)))
    counts['octanoveRows'] = len(octanove)

    with sources['ngsl12'].open(encoding='utf-8-sig', newline='') as stream:
        ngsl = list(csv.DictReader(stream))
    for row in ngsl:
        data = entry(row['Lemma'])
        if data is not None:
            data.update(ngsl=True, ngslRank=int(row['SFI Rank']))
    counts['ngslRankedRows'] = len(ngsl)
    with sources['ngsl12Supplement'].open(encoding='utf-8-sig', newline='') as stream:
        supplemental = list(csv.reader(stream))
    for row in supplemental:
        if row:
            data = entry(row[0])
            if data is not None:
                data.update(ngsl=True, ngslSupplement=True)
    counts['ngslSupplementRows'] = len(supplemental)
    if len(supplemental) != 52:
        raise ValueError('Unexpected NGSL supplement row count')

    # Regular -ly adverbs and their adjective base, by rule over ECDICT part-of-speech marks:
    # the word must be marked as an adverb, and exactly one candidate base must be marked as an adjective.
    csv.field_size_limit(10 * 1024 * 1024)
    adverbs, adjectives = set(), set()
    with args.csv.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            word = normalized(row.get('word', ''))
            if not TOKEN.fullmatch(word) or not word.isalpha():
                continue
            marks = set(re.findall(r'(?:^|\\n|\n)\s*([a-z]+)\.', row.get('translation', '')))
            english = set(re.findall(r'(?:^|\\n|\n)\s*([a-z]+)\.? ', row.get('definition', '')))
            if marks & {'adv', 'ad'} or 'r' in english:
                adverbs.add(word)
            if marks & {'a', 'adj'} or english & {'a', 's'}:
                adjectives.add(word)
    derived = 0
    for word in sorted(adverbs):
        if not word.endswith('ly') or len(word) < 5:
            continue
        stem = word[:-2]
        candidates = [stem, stem + 'le', stem + 'e']
        if stem.endswith('i'):
            candidates.append(stem[:-1] + 'y')
        if stem.endswith('al'):
            candidates.append(stem[:-2])
        if stem.endswith('l'):
            candidates.append(stem + 'l')
        bases = [base for base in dict.fromkeys(candidates) if base in adjectives and base != word]
        # visibly/visible, simply/simple: prefer the -le base over an unrelated shorter stem.
        if len(bases) > 1 and stem + 'le' in bases:
            bases = [stem + 'le']
        if len(bases) > 1 and stem in bases:
            bases = [stem]
        if len(bases) != 1:
            continue
        target = entry(word)
        if target is None:
            continue
        target['morphology'] = {'roots': bases, 'affixes': ['ly'], 'pos': 'adv',
                                'source': 'ly-rule', 'semanticTransparency': 'not_inferred'}
        derived += 1
    counts['lyAdverbRows'] = derived
    for data in words.values():
        if 'cefr' in data:
            data['cefr'].sort(key=lambda value: (value['source'], value['level'], value['pos']))

    words = {word: data for word, data in words.items() if data}
    counts['metadataWords'] = len(words)
    counts['supportedCefrjWords'] = sum(any(c['source'] == 'cefrj16' for c in data.get('cefr', [])) for data in words.values())
    counts['supportedOctanoveWords'] = sum(any(c['source'] == 'octanove10' for c in data.get('cefr', [])) for data in words.values())
    counts['ngslUniqueSupportedWords'] = sum(bool(data.get('ngsl')) for data in words.values())

    source_records = [{key: value for key, value in spec.items() if key != 'filename'} for spec in specs['sources']]
    version = 'reading-resources-v2-' + digest(json.dumps(source_records, sort_keys=True).encode())[:16]
    document = {'schemaVersion': 1, 'version': version, 'sources': source_records,
                'counts': counts, 'words': words,
                'limitations': 'CEFR is word/POS-level, not sense-level; the -ly adverb relation is a spelling rule over ECDICT part-of-speech marks, not semantic transparency or personal knowledge. No generated CEFR or model-inferred relations.'}
    reading = write_json(ROOT / 'extension/reading-resources.json', document)

    compact_raw = (ROOT / 'extension/dict.json').read_bytes()
    if digest(compact_raw) != EXPECTED_DICT_SHA:
        raise ValueError('Frozen compact dictionary SHA256 mismatch')
    if digest(args.csv.read_bytes()) != EXPECTED_CSV_SHA:
        raise ValueError('Frozen ECDICT CSV SHA256 mismatch')
    original = json.loads(compact_raw.decode('utf-8'))['words']
    supplement = {}
    csv.field_size_limit(10 * 1024 * 1024)
    with args.csv.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            word, translation = normalized(row.get('word', '')), row.get('translation', '')
            if word not in original and TOKEN.fullmatch(word) and len(word) <= 80 and re.search(r'[\u3400-\u9fff]', translation):
                # Preserve the complete raw translation. Runtime display projection
                # chooses a complete sense; the build never slices Chinese text.
                supplement[word] = translation
    supplemental_doc = {'schemaVersion': 1, 'version': 'ecdict-supplement-v1-' + EXPECTED_CSV_SHA[:16],
                        'sourceCsvSha256': EXPECTED_CSV_SHA, 'compactDictionarySha256': EXPECTED_DICT_SHA,
                        'words': supplement, 'source': 'ECDICT raw translation; only missing plain tokens; original dict.json unchanged'}
    dictionary = write_json(ROOT / 'extension/dictionary-supplement.json', supplemental_doc)
    counts.update(dictionarySupplementWords=len(supplement))
    print(json.dumps({'reading': reading, 'dictionarySupplement': dictionary, 'counts': counts}, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--csv', type=Path, default=Path('/tmp/ecdict.csv'))
    parser.add_argument('--sources-dir', type=Path, default=ROOT / 'data/cache/reading-sources')
    parser.add_argument('--offline', action='store_true')
    build(parser.parse_args())


if __name__ == '__main__':
    main()
