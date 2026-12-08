#!/usr/bin/env python3
"""Build compact ECDICT level/rank/form metadata; never duplicates Chinese glosses.

Usage: python3 script/build_vocabulary_index.py /path/to/frozen/ecdict.csv
The generated index is an annotation heuristic, not a personal vocabulary test.
"""
import csv
import hashlib
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

PROJECT = Path(__file__).resolve().parent.parent
EXPECTED_CSV_SHA = 'd1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc'
EXPECTED_DICT_SHA = '7c8ef30b72313b9ac49bb4604cb645e4f6b5f16700f081a17aad35112f113838'
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/ecdict.csv')
TARGET = PROJECT / 'extension' / 'vocabulary-index.json'
TAG_BITS = {'zk': 1, 'gk': 2, 'cet4': 4, 'cet6': 8}
TOKEN = re.compile(r"^[a-z]+(?:['-][a-z]+)*$")
MORPH_MARKER = r'(?:名词)?(?:复数|过去式|过去分词|现在分词|第三人称|比较级|最高级)'
ENGLISH_MORPH = re.compile(r'^\s*(?:imp\.|(?:p\.[\s&]*){1,3}|past(?:\s+participle)?|present\s+participle|plural|comparative|superlative)[^\n]{0,20}\bof\b', re.I)


def normalized(word):
    return word.strip().lower().replace('\u2019', "'")


def positive(value):
    try:
        number = int(value or '0')
        return number if number > 0 else 0
    except ValueError:
        return 0


def pure_inflection(row, roots):
    definition = row.get('definition', '').replace('\\n', '\n')
    if ENGLISH_MORPH.search(definition):
        return True
    lines = [line.strip() for line in row.get('translation', '').replace('\\n', '\n').splitlines() if re.search(r'[\u3400-\u9fff]', line)]
    if not roots or not lines:
        return False
    # Every translated line must explicitly describe one of the official roots.
    return all(any(re.search(re.escape(root) + r'\s*的' + MORPH_MARKER, line, re.I) for root in roots) for line in lines)


def main():
    raw = SOURCE.read_bytes()
    source_sha = hashlib.sha256(raw).hexdigest()
    if source_sha != EXPECTED_CSV_SHA:
        raise ValueError('Frozen ECDICT CSV SHA256 mismatch; refusing vocabulary build')
    compact_raw = (PROJECT / 'extension/dict.json').read_bytes()
    compact_sha = hashlib.sha256(compact_raw).hexdigest()
    if compact_sha != EXPECTED_DICT_SHA:
        raise ValueError('Frozen compact dictionary SHA256 mismatch')
    compact = json.loads(compact_raw.decode('utf-8'))['words']
    chinese_words = {word for word, gloss in compact.items() if isinstance(gloss, str) and re.search(r'[\u3400-\u9fff]', gloss)}
    supplement_file = PROJECT / 'extension/dictionary-supplement.json'
    if not supplement_file.exists():
        raise ValueError('Missing dictionary-supplement.json; run script/build_reading_resources.py first')
    supplemental_raw = supplement_file.read_bytes()
    supplement = json.loads(supplemental_raw.decode('utf-8'))
    if supplement.get('schemaVersion') != 1 or supplement.get('sourceCsvSha256') != source_sha or supplement.get('compactDictionarySha256') != compact_sha:
        raise ValueError('Dictionary supplement source/version mismatch')
    supplemental_words = {word for word, gloss in supplement.get('words', {}).items()
                          if word not in compact and TOKEN.fullmatch(word) and isinstance(gloss, str) and re.search(r'[\u3400-\u9fff]', gloss)}
    if len(supplemental_words) != len(supplement.get('words', {})):
        raise ValueError('Dictionary supplement contains invalid or overlapping words')
    chinese_words.update(supplemental_words)
    supplemental_sha = hashlib.sha256(supplemental_raw).hexdigest()
    del raw, compact_raw, compact
    ranks = {}
    with (PROJECT / 'resources/reading/frequency-rank.tsv').open(encoding='utf-8') as stream:
        for line in stream:
            if not line.startswith('#'):
                key, value = line.rstrip('\n').split('\t')
                ranks[key] = int(value)
    metadata = {}
    relations = defaultdict(set)
    pure_forms = set()
    rows = 0
    csv.field_size_limit(10 * 1024 * 1024)
    with SOURCE.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            word = normalized(row.get('word', ''))
            rows += 1
            if not TOKEN.fullmatch(word) or len(word) > 80:
                continue
            tags = set(row.get('tag', '').lower().split())
            mask = sum(bit for tag, bit in TAG_BITS.items() if tag in tags)
            # Frequency comes from the tracked wordfreq-derived rank; ECDICT's bnc/frq/oxford/collins
            # columns are not read (their upstream sources are not openly licensed).
            rank = ranks.get(word, 0)
            if word in chinese_words and (mask or rank):
                metadata[word] = [mask, rank, 0]
            roots = []
            for part in row.get('exchange', '').split('/'):
                if ':' not in part:
                    continue
                tag, values = part.split(':', 1)
                if tag not in ('0', 'p', 'd', 'i', 's', '3', 'r', 't'):
                    continue
                for value in values.split(','):
                    form = normalized(value)
                    if not TOKEN.fullmatch(form) or len(form) > 80 or form == word:
                        continue
                    if tag == '0':
                        relations[word].add(form)
                        roots.append(form)
                    else:
                        relations[form].add(word)
            if pure_inflection(row, roots):
                pure_forms.add(word)
    # Only retain roots with an actual packaged Chinese gloss. Missing words
    # therefore never acquire invented meanings through the metadata index.
    inflections = {}
    independent = []
    for surface, roots in sorted(relations.items()):
        valid = sorted(root for root in roots if root in chinese_words)
        if not valid:
            continue
        inflections[surface] = valid
        if surface in chinese_words and surface not in pure_forms:
            independent.append(surface)
    document = {
        'meta': {
            'schemaVersion': 1,
            'version': 'ecdict-vocabulary-v3-' + source_sha[:12] + '-' + supplemental_sha[:12],
            'sourceCsvSha256': source_sha,
            'compactDictionarySha256': compact_sha,
            'dictionarySupplementSha256': supplemental_sha,
            'dictionarySupplementWords': len(supplemental_words),
            'sourceCommit': '9c46923fb81a2eb6c264a3a1689562ea7bc56b6a',
            'sourceUrl': 'https://github.com/skywind3000/ECDICT',
            'license': 'MIT; see dict-details/LICENSE.txt',
            'metadataFields': ['tagMask', 'frequencyRank', 'reserved'],
            'frequencySource': 'resources/reading/frequency-rank.tsv (wordfreq, CC BY-SA 4.0)',
            'tagBits': TAG_BITS,
            'missingRank': 0,
            'frequencyRank': 'lemma rank from wordfreq; 0 means missing, not zero-frequency',
            'selectionPolicy': 'reading-priority-v1',
            'knownPolicy': {
                'referenceOnly': True,
                'deprecatedOrReferenceOnly': ['maximumFrequencyRank'],
                'cet4': {'tags': ['zk', 'gk', 'cet4'], 'maximumFrequencyRank': 3000},
                'cet6': {'tags': ['zk', 'gk', 'cet4', 'cet6'], 'maximumFrequencyRank': 6000}
            },
            'limitations': 'Word-list/frequency heuristic only; not proof of personal knowledge or contextual sense. Independent surface entries are retained; ambiguous roots are not guessed.',
            'sourceRows': rows,
            'metadataWords': len(metadata),
            'inflectedForms': len(inflections),
            'independentSurfaceWords': len(independent)
        },
        'words': dict(sorted(metadata.items())),
        'inflections': inflections,
        'independentSurface': independent
    }
    output = (json.dumps(document, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    TARGET.write_bytes(output)
    print(json.dumps({'vocabularyIndex': str(TARGET), 'bytes': len(output), 'sha256': hashlib.sha256(output).hexdigest(), **document['meta']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
