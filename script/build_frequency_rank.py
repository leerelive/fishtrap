#!/usr/bin/env python3
"""Maintainer step: write resources/reading/frequency-rank.tsv from wordfreq (data CC BY-SA 4.0).

Lemma frequency = the word's own frequency plus that of its regular inflections (ECDICT exchange
relations already in extension/vocabulary-index.json); rank 1 is the most frequent lemma.
Needs `pip install wordfreq`. The output is tracked, so a normal build does not need wordfreq.
Usage: python3 script/build_frequency_rank.py
"""
import json
from collections import defaultdict
from pathlib import Path
from wordfreq import get_frequency_dict

ROOT = Path(__file__).resolve().parent.parent
index = json.loads((ROOT / 'extension/vocabulary-index.json').read_text(encoding='utf-8'))
frequency = get_frequency_dict('en', wordlist='large')
total = defaultdict(float)
independent = set(index['independentSurface'])
for word, value in frequency.items():
    if not word.isalpha() or not word.isascii():
        continue
    roots = index['inflections'].get(word, [])
    if roots and word not in independent:
        for root in roots:
            total[root] += value / len(roots)
    else:
        total[word] += value
ranked = sorted((word for word, value in total.items() if value > 0), key=lambda word: (-total[word], word))
target = ROOT / 'resources/reading/frequency-rank.tsv'
with target.open('w', encoding='utf-8', newline='\n') as stream:
    stream.write('# Lemma frequency rank derived from wordfreq 3.x (https://github.com/rspeer/wordfreq), data licence CC BY-SA 4.0.\n')
    stream.write('# wordfreq credits include SUBTLEX (Brysbaert et al.), OpenSubtitles, Wikipedia, Google Books Ngrams and others; see its README.\n')
    for position, word in enumerate(ranked[:120000], 1):
        stream.write(f'{word}\t{position}\n')
print(len(ranked), target)
