#!/usr/bin/env python3
"""Build lazy ECDICT detail/form shards from the complete official CSV.

Usage: python3 script/build_dictionary_details.py [/tmp/ecdict.csv]
The raw translation/definition fields are retained; candidate splitting happens
only when an entry is looked up. Derived candidate IDs are not canonical senses.
"""
import csv
import hashlib
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/ecdict.csv')
DEST = ROOT / 'extension' / 'dict-details'
ALGORITHM_VERSION = 'ecdict-details-v1'


def normalize(word):
    return word.strip().lower().replace('\u2019', "'")


def shard_key(word):
    first = re.match(r'^[a-z]{1,2}', word)
    return first.group(0) if first else '_'


def main():
    source_hash = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
    entries = defaultdict(dict)
    forms = defaultdict(lambda: defaultdict(set))
    count = 0
    csv.field_size_limit(10 * 1024 * 1024)
    with SOURCE.open(encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            word = normalize(row.get('word', ''))
            if not word:
                continue
            record = {key: row.get(field, '') for key, field in
                      [('w', 'word'), ('p', 'phonetic'), ('s', 'pos'),
                       ('t', 'translation'), ('d', 'definition'), ('x', 'exchange')]}
            entries[shard_key(word)].setdefault(word, []).append(record)
            count += 1
            exchange = row.get('exchange', '')
            for part in exchange.split('/'):
                if ':' not in part:
                    continue
                tag, values = part.split(':', 1)
                if tag not in ('0', 'p', 'd', 'i', 's', '3', 'r', 't'):
                    continue
                for raw in values.split(','):
                    form = normalize(raw)
                    if not form or form == word or not re.fullmatch(r"[a-z][a-z' -]*", form):
                        continue
                    surface, lemma = (word, form) if tag == '0' else (form, word)
                    forms[shard_key(surface)][surface].add(lemma)
    DEST.mkdir(parents=True, exist_ok=True)
    keys = sorted(set(entries) | set(forms))
    hashes = {}
    total_bytes = 0
    for key in keys:
        document = {'entries': entries.get(key, {}),
                    'forms': {surface: sorted(lemmas) for surface, lemmas in sorted(forms.get(key, {}).items())}}
        raw = (json.dumps(document, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
        (DEST / (key + '.json')).write_bytes(raw)
        hashes[key] = hashlib.sha256(raw).hexdigest()
        total_bytes += len(raw)
    metadata = {
        'version': ALGORITHM_VERSION + '-' + source_hash[:16],
        'source': 'https://github.com/skywind3000/ECDICT',
        'sourceCsvSha256': source_hash,
        'sourceRows': count,
        'normalizedEntries': sum(len(bucket) for bucket in entries.values()),
        'inflectedForms': sum(len(bucket) for bucket in forms.values()),
        'shardRule': 'first one or two ASCII lowercase letters; otherwise _',
        'fields': {'w': 'word', 'p': 'phonetic', 's': 'pos', 't': 'translation', 'd': 'definition', 'x': 'exchange'},
        'candidateIds': 'Stable derived ECDICT entry/line/part indices, not canonical sense IDs; English and Chinese definitions are not assumed aligned.',
        'shards': hashes,
        'resourceBytes': total_bytes
    }
    (DEST / 'meta.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    notice = ('ECDICT by skywind3000, MIT license.\nSource: https://github.com/skywind3000/ECDICT\n'
              'Complete source CSV SHA256: ' + source_hash + '\n'
              'Raw translation and definition fields are retained. Candidate IDs are derived, not canonical sense IDs.\n')
    (DEST / 'NOTICE.txt').write_text(notice, encoding='utf-8')
    license_candidates = [ROOT / 'data/research-contextual-sense/ECDICT-LICENSE.txt',
                          SOURCE.parent / 'ECDICT-LICENSE.txt']
    for candidate in license_candidates:
        if candidate.is_file():
            (DEST / 'LICENSE.txt').write_bytes(candidate.read_bytes())
            break
    print(json.dumps({key: metadata[key] for key in ['version', 'sourceRows', 'normalizedEntries', 'inflectedForms', 'resourceBytes']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
