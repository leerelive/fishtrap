#!/usr/bin/env python3
"""Generate extension/reader-prompts.json from the evaluated prompt definitions, so the extension uses
exactly the prompts that were measured (doc/tasks/2026-12-06-ai-reading-cards/eval/{genre,cards}.py).
Usage: python3 script/build_reader_prompts.py"""
import json, sys, hashlib
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'doc/tasks/2026-12-06-ai-reading-cards/eval'))
from genre import PROMPT_EN, SCHEMA, LABELS
from cards import FACETS2, GNAME, prompt_fast3, schema_fast, PROMPT_DEEP3, SCHEMA_DEEP3, BUDGET3, CAP3

def with_schema(system, schema):
    return system + '\n\nJSON Schema：' + json.dumps(schema, ensure_ascii=False) + '\n\n只输出一个 JSON 对象。'

fast = {g: {'system': with_schema(prompt_fast3(g), schema_fast(g)), 'facets': [[k, label, must] for k, label, _, must in FACETS2[g]]} for g in FACETS2}
fast['digest'] = {'system': with_schema(prompt_fast3('digest'), schema_fast('digest')), 'facets': None}
fast['generic'] = {'system': with_schema(prompt_fast3('wiki'), schema_fast('wiki')), 'facets': None}
out = {'labels': LABELS, 'names': {**GNAME, 'video': '视频页'}, 'judge': with_schema(PROMPT_EN, SCHEMA), 'fast': fast,
       'deep': with_schema(PROMPT_DEEP3, SCHEMA_DEEP3), 'budget': BUDGET3, 'blockCap': CAP3}
out['version'] = 'reader-' + hashlib.sha256(json.dumps(out, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:10]
(ROOT / 'extension/reader-prompts.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print(out['version'], {g: len(v['system']) for g, v in fast.items()})
