#!/usr/bin/env python3
"""Maintainer step: build extension/difficulty-v3.json, the per-word difficulty table.

Everything that goes in is redistributable (see DATA-SOURCES.md):
  labels    resources/difficulty/llm-familiarity.tsv  our own model ratings: estimated share of Chinese
            CET-4 adults who know the word, three passes (script/rate_familiarity.py)
  features  wordfreq Zipf frequency and lemma rank (CC BY-SA 4.0), CEFR-J and Octanove levels, NGSL,
            ECDICT exam tags (MIT), word length, Zipf frequency in arXiv CS abstracts (arXiv metadata, CC0)
No learner-test data (KVL, English Crowdsourcing Project) is read here; those are used only to
evaluate the result, outside this repository.

  gen   general difficulty, z-score x100 (higher = harder): the mean of the z-scored rating itself and
        a gradient-boosted fit of the rating on the features (the fit smooths single-word rating noise
        and covers words that were not rated).
  tech  domain advantage = Zipf in arXiv CS abstracts minus general Zipf, clipped to [-2, 3], x100.

Needs: pip install wordfreq lightgbm pandas numpy.   Usage: python3 script/build_difficulty.py [--csv ecdict.csv]
"""
import argparse, csv, json, math, zlib
from pathlib import Path
import numpy as np, pandas as pd, lightgbm as lgb
from wordfreq import zipf_frequency

ROOT = Path(__file__).resolve().parent.parent
CSV = ROOT / 'data/cache/ecdict-d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc.csv'
LEVELS = {'A1': 1, 'A2': 2, 'B1': 3, 'B2': 4, 'C1': 5, 'C2': 6}
TAGS = ['zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre']
ARXIV_TOKENS = 3167826


def load(csv_path):
    index = json.loads((ROOT / 'extension/vocabulary-index.json').read_text(encoding='utf-8'))
    reading = json.loads((ROOT / 'extension/reading-resources.json').read_text(encoding='utf-8'))['words']
    ratings = pd.read_csv(ROOT / 'resources/difficulty/llm-familiarity.tsv', sep='\t', comment='#', index_col=0, keep_default_na=False, na_values=[''])
    arxiv = pd.read_csv(ROOT / 'resources/difficulty/arxiv-lemma-zipf.tsv', sep='\t', comment='#', index_col=0, keep_default_na=False).zipf_ai
    tags = {}
    csv.field_size_limit(10 * 1024 * 1024)
    with open(csv_path, encoding='utf-8-sig', newline='') as stream:
        for row in csv.DictReader(stream):
            word = row['word'].strip().lower()
            if word.isalpha() and word.isascii() and row.get('tag'):
                tags[word] = set(row['tag'].lower().split())
    words = sorted({w for w in list(index['words']) + list(ratings.index) if isinstance(w, str) and w.isalpha() and w.isascii() and w.islower() and len(w) > 1})
    rows = []
    for word in words:
        levels = [LEVELS[c['level']] for c in reading.get(word, {}).get('cefr', []) if c['level'] in LEVELS]
        meta = index['words'].get(word) or [0, 0, 0]
        row = {'zipf': zipf_frequency(word, 'en', wordlist='large'), 'rank': math.log10(meta[1]) if meta[1] > 0 else np.nan,
               'cefr_min': min(levels) if levels else np.nan, 'cefr_max': max(levels) if levels else np.nan,
               'ngsl': int(bool(reading.get(word, {}).get('ngsl'))), 'len': len(word),
               'zipf_ai': arxiv.get(word, np.nan)}
        for tag in TAGS:
            row[tag] = int(tag in tags.get(word, ()))
        rows.append(row)
    return pd.DataFrame(rows, index=words), ratings, arxiv, tags


def zscore(series):
    return (series - series.mean()) / series.std()


FIT_WEIGHT = 0.1  # chosen on the KVL-cn training split; the ratings carry almost all the signal


def build(csv_path=CSV, write=True, fit_weight=None):
    fit_weight = FIT_WEIGHT if fit_weight is None else fit_weight
    features, ratings, arxiv, tags = load(csv_path)
    # Rating -> difficulty: logit of the estimated share who know the word, sign flipped, averaged over passes.
    share = ratings.clip(1, 99) / 100
    logit = -np.log(share / (1 - share))
    stage = lambda prefix: logit[[c for c in logit.columns if c.startswith(prefix)]]
    broad = stage('broad').mean(axis=1)
    total, weight = broad * stage('broad').shape[1], pd.Series(float(stage('broad').shape[1]), index=broad.index).where(broad.notna(), 0)
    total = total.fillna(0)
    # Second-stage passes rank words of one level band more finely but on their own scale:
    # put each band back on the broad scale (same mean and spread over its words), then average by pass count.
    for prefix in ('common', 'lower', 'core'):
        passes = stage(prefix)
        if not passes.shape[1]:
            continue
        fine = passes.mean(axis=1)
        both = fine.notna() & broad.notna()
        rescaled = (fine - fine[both].mean()) / fine[both].std() * broad[both].std() + broad[both].mean()
        count = passes.notna().sum(axis=1).where(both, 0)
        total, weight = total + (rescaled * count).fillna(0), weight + count
    direct = (total / weight.where(weight > 0)).reindex(features.index)
    rated = direct.notna()
    columns = list(features.columns)
    monotone = [{'rank': 1, 'cefr_min': 1, 'cefr_max': 1, 'zipf': -1, 'zipf_ai': -1, 'zk': -1, 'gk': -1}.get(c, 0) for c in columns]
    params = dict(n_estimators=600, learning_rate=0.03, num_leaves=31, min_child_samples=40, subsample=0.8, subsample_freq=1,
                  colsample_bytree=0.8, monotone_constraints=monotone, verbose=-1, random_state=0, n_jobs=4, deterministic=True, force_row_wise=True)
    # Out-of-fold fit so a word's own rating never feeds its fitted value.
    fold = pd.Series([zlib.crc32(w.encode()) % 2 for w in features.index], index=features.index)
    fitted = pd.Series(np.nan, index=features.index)
    for part in (0, 1):
        train = features.index[rated & (fold != part)]
        model = lgb.LGBMRegressor(**params).fit(features.loc[train], direct[train])
        target = features.index[fold == part]
        fitted[target] = model.predict(features.loc[target])
    scale = (direct[rated].mean(), direct[rated].std())
    z_direct = (direct - scale[0]) / scale[1]
    z_fitted = (fitted - fitted[rated].mean()) / fitted[rated].std()
    combined = ((1 - fit_weight) * z_direct + fit_weight * z_fitted).where(rated, z_fitted)
    # Scale on the rated vocabulary; unrated words are kept only when a word list or exam tag vouches for them
    # (the rest are names and abbreviations, which fall back to the rule-based score at run time).
    general = (combined - combined[rated].mean()) / combined[rated].std()
    listed = features.cefr_min.notna() | (features.ngsl > 0) | (features[TAGS].sum(axis=1) > 0)
    general = general[rated | listed]
    floor = math.log10(0.5 / ARXIV_TOKENS * 1e9)
    tech = {}
    for word in general.index:
        base = features.zipf[word]
        if base <= 0:
            continue
        advantage = max(-2.0, min(3.0, (arxiv[word] if word in arxiv.index else floor) - base))
        if abs(advantage) >= 0.5:
            tech[word] = int(round(advantage * 100))
    document = {'version': 'difficulty-v3-20261207',
                'license': 'CC BY-SA 4.0 (derived from wordfreq, CEFR-J, Octanove and NGSL data; see DATA-SOURCES.md)',
                'note': 'gen: z-scored general difficulty for Chinese adult learners (own model familiarity ratings, smoothed by a LightGBM fit on open frequency/level features). tech: Zipf in arXiv CS abstracts minus general Zipf, clipped [-2,3]. x100. Built by script/build_difficulty.py.',
                'gen': {w: int(round(v * 100)) for w, v in general.items()}, 'tech': tech}
    if write:
        target = ROOT / 'extension/difficulty-v3.json'
        target.write_text(json.dumps(document, separators=(',', ':')), encoding='utf-8')
        print(len(document['gen']), 'words', len(tech), 'domain entries', target.stat().st_size // 1024, 'KB')
        # Default ability per band (see LEARNER_MODEL.levelTheta): 80th percentile of a*g over the exam list one step below.
        for band, tag in (('cet4', 'gk'), ('cet6', 'cet4')):
            listed = [w for w in general.index if tag in tags.get(w, ())]
            print('levelTheta', band, round(float(np.percentile(2 * general[listed], 80)), 2), 'from', len(listed), tag, 'words')
    return {'general': general, 'direct': z_direct, 'fitted': z_fitted, 'features': features}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--csv', type=Path, default=CSV)
    build(parser.parse_args().csv)
