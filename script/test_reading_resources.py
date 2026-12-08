#!/usr/bin/env python3
"""Verify resource integrity, source mapping, and missing-dictionary migration.

These are engineering checks, not semantic accuracy or learner-model tests.
Requires resources prepared first. --rebuild checks byte-stable offline rebuild.
"""
import argparse
import csv
import hashlib
import importlib.util
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--csv', type=Path, default=Path('/tmp/ecdict.csv'))
    parser.add_argument('--rebuild', action='store_true')
    args = parser.parse_args()
    reading_path = ROOT / 'extension/reading-resources.json'
    supplement_path = ROOT / 'extension/dictionary-supplement.json'
    index_path = ROOT / 'extension/vocabulary-index.json'
    manifest = json.loads((ROOT / 'resources/reading/sources.json').read_text())
    reading = json.loads(reading_path.read_text())
    supplement = json.loads(supplement_path.read_text())
    index = json.loads(index_path.read_text())
    compact = json.loads((ROOT / 'extension/dict.json').read_text())['words']
    checks = []

    def check(name, value):
        if not value:
            raise AssertionError(name)
        checks.append(name)

    check('frozen compact SHA unchanged', sha(ROOT / 'extension/dict.json') == '7c8ef30b72313b9ac49bb4604cb645e4f6b5f16700f081a17aad35112f113838')
    for spec in manifest['sources']:
        source = ROOT / spec['bundledPath'] if spec.get('bundledPath') else ROOT / 'data/cache/reading-sources' / spec['filename']
        check('pinned source ' + spec['id'], source.exists() and sha(source) == spec['sha256'])
    check('all expected sources declared', {v['id'] for v in reading['sources']} == {'cefrj16', 'octanove10', 'ngsl12', 'ngsl12Supplement'})
    check('coverage has Octanove C1 POS evidence', {'level': 'C1', 'pos': 'n', 'source': 'octanove10'} in reading['words']['coverage']['cefr'])
    check('no closed-licence source remains', not any(c['source'] not in ('cefrj16', 'octanove10') for row in reading['words'].values() for c in row.get('cefr', [])))
    check('regular -ly adverbs point at their adjective base', all(reading['words'][w]['morphology']['roots'] == [base] for w, base in [('incorrectly', 'incorrect'), ('simply', 'simple'), ('happily', 'happy'), ('basically', 'basic'), ('fully', 'full')]))
    check('non-adverbs and irregular words get no -ly relation', all('morphology' not in reading['words'].get(w, {}) for w in ['family', 'reply', 'early', 'only', 'daily']))
    check('morphological relation does not assert transparency', reading['words']['incorrectly']['morphology']['semanticTransparency'] == 'not_inferred')
    check('CEFR-J levels limited to official A1-B2', all(c['level'] in ['A1', 'A2', 'B1', 'B2'] for row in reading['words'].values() for c in row.get('cefr', []) if c['source'] == 'cefrj16'))
    check('NGSL supplementary weekdays included', all(reading['words'][w]['ngsl'] and reading['words'][w]['ngslSupplement'] for w in ['monday', 'tuesday', 'sunday']))
    check('supplement never overwrites compact entries', not set(supplement['words']).intersection(compact))
    wanted = set(supplement['words'])
    expected = {}
    csv.field_size_limit(10 * 1024 * 1024)
    with args.csv.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            word = row['word'].strip().lower().replace('’', "'")
            if word in wanted:
                expected[word] = row['translation']
    check('every supplemental translation preserved byte-for-value', expected == supplement['words'])
    check('supplement is supported plain tokens with Chinese source', all(re.fullmatch(r"[a-z]+(?:['-][a-z]+)*", w) and re.search(r'[\u3400-\u9fff]', value) for w, value in supplement['words'].items()))
    check('missing basic-word details now available to auto dictionary and metadata', all(w in supplement['words'] and w in index['words'] for w in ['elephant', 'door', 'deer', 'oxygen']))
    check('index binds exact supplement hash', index['meta']['dictionarySupplementSha256'] == sha(supplement_path))

    spec = importlib.util.spec_from_file_location('reading_builder', ROOT / 'script/build_reading_resources.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with tempfile.TemporaryDirectory(prefix='reading-source-integrity-') as temporary:
        directory = Path(temporary)
        (directory / 'wrong.bin').write_bytes(b'tampered')
        rejected = False
        try:
            module.source_file({'id': 'tampered-test', 'filename': 'wrong.bin', 'sha256': '0' * 64}, directory, True)
        except ValueError:
            rejected = True
        check('tampered cached source rejected without download', rejected)
        rejected = False
        try:
            module.source_file({'id': 'missing-test', 'filename': 'absent.bin', 'sha256': '0' * 64}, directory, True)
        except ValueError:
            rejected = True
        check('offline missing source rejected without network', rejected)

    if args.rebuild:
        paths = [reading_path, supplement_path, index_path]
        before = [sha(p) for p in paths]
        subprocess.run([sys.executable, str(ROOT / 'script/build_reading_resources.py'), '--csv', str(args.csv), '--offline'], check=True, stdout=subprocess.DEVNULL)
        subprocess.run([sys.executable, str(ROOT / 'script/build_vocabulary_index.py'), str(args.csv)], check=True, stdout=subprocess.DEVNULL)
        check('offline rebuild byte-stable across all three runtime assets', before == [sha(p) for p in paths])
    result = {'success': True, 'checks': checks, 'counts': {'readingMetadataWords': len(reading['words']), 'supplementalWords': len(supplement['words']), 'vocabularyMetadataWords': len(index['words'])},
              'scope': 'Source and migration engineering only; no model, browser, or semantic correctness claims.'}
    out = ROOT / 'logs/reading-resource-verification.json'
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
