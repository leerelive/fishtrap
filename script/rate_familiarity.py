#!/usr/bin/env python3
"""Maintainer step: ask an OpenAI-compatible chat model how familiar each word is to Chinese CET-4 adults.

The ratings are this project's own data (no third-party word list is shown to the model) and are the
labels behind extension/difficulty-v3.json. Resumable: words already in the output file are skipped.

Usage: rate_familiarity.py conn.json words.txt out.jsonl [pct|cefr] [batch=40] [threads=4]
  conn.json  {"endpoint": "https://.../v1/chat/completions", "model": "...", "apiKey": "..."}
Rate the whole vocabulary first (broad passes), then re-rate words of a similar level together: mixed with
thousands of rare words the model only separates common words coarsely, so homogeneous batches rank them better.
Merge everything into resources/difficulty/llm-familiarity.tsv:
  rate_familiarity.py --merge out.tsv broad1=a.jsonl broad2=b.jsonl common1=hi_a.jsonl lower1=lo_a.jsonl core1=core_a.jsonl
"""
import json, sys, os, time, urllib.request, concurrent.futures as cf
if len(sys.argv) > 3 and sys.argv[1] == '--merge':
    passes, names = [], []
    for item in sys.argv[3:]:
        label, _, name = item.rpartition('=')
        values = {}
        for line in open(name, encoding='utf-8'):
            try: values.update(json.loads(line))
            except Exception: pass
        passes.append(values); names.append(label or 'pass%d' % len(passes))
    words = sorted(set().union(*passes))
    with open(sys.argv[2], 'w', encoding='utf-8', newline='\n') as stream:
        stream.write('# Estimated share (0-100) of Chinese CET-4 adults who know each word; one column per rating pass.\n')
        stream.write('# broad*: whole vocabulary in random batches. common*/lower*/core*: second-stage passes where each batch only\n')
        stream.write('# holds words of a similar first-stage level (common >= 40, lower 15-40, core = base forms >= 30), which ranks them more finely.\n')
        stream.write('# Our own model output (script/rate_familiarity.py); CC BY-SA 4.0 with the rest of this directory.\n')
        stream.write('word\t' + '\t'.join(names) + '\n')
        for word in words:
            if word.isalpha() and word.isascii():
                stream.write(word + '\t' + '\t'.join(str(min(100, max(0, int(p[word])))) if isinstance(p.get(word), (int, float)) else '' for p in passes) + '\n')
    print(len(words), 'words', len(passes), 'passes'); sys.exit(0)
conn = json.load(open(sys.argv[1])); words = [w.strip() for w in open(sys.argv[2]) if w.strip()]; out = sys.argv[3]
variant = sys.argv[4] if len(sys.argv) > 4 else 'pct'; B = int(sys.argv[5]) if len(sys.argv) > 5 else 40; T = int(sys.argv[6]) if len(sys.argv) > 6 else 4
PROMPTS = {
 'pct': ("你是研究中国英语学习者词汇量的专家。对下面每个英文单词，估计：在通过大学英语四级、但没有出国留学经历的中国成年人中，"
         "有百分之多少的人看到这个词（不给上下文）能说出它最常用的中文意思。\n"
         "判断依据是中国学生实际的学习经历：中小学和大学教材、四六级和考研词表里反复出现的词认识率高；"
         "英语母语者日常常用、但中国课堂很少教的生活词（如厨房用品、动植物、口语词）认识率低；"
         "与中文音译或常见品牌、科技产品同形的词认识率高；拼写长但由常见词根词缀组成的词比同样少见的短词容易。\n"
         "只输出一个 JSON 对象，键是单词，值是 0 到 100 的整数。不要解释，不要漏词。\n单词："),
 'cefr': ("You are an expert on English vocabulary acquisition by Chinese L1 adult learners. For each word below, estimate the percentage (0-100, integer) "
          "of Chinese adults who passed CET-4 (no study-abroad experience) who could give the most common meaning of the word when seeing it without context. "
          "Consider what Chinese textbooks and exam word lists actually teach, not how frequent the word is for native speakers. "
          "Output only one JSON object mapping each word to its integer. No explanation, do not skip words.\nWords: "),
}
done = set()
if os.path.exists(out):
    for l in open(out):
        try: done.update(json.loads(l).keys())
        except Exception: pass
todo = [w for w in words if w not in done]
batches = [todo[i:i+B] for i in range(0, len(todo), B)]
usage = [0, 0]
def call(batch):
    body = {"model": conn['model'], "temperature": 0, "max_tokens": 1500, "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": PROMPTS[variant] + ", ".join(batch)}]}
    for a in range(4):
        try:
            req = urllib.request.Request(conn['endpoint'], data=json.dumps(body).encode(), headers={"Authorization": "Bearer " + conn['apiKey'], "Content-Type": "application/json"})
            r = json.load(urllib.request.urlopen(req, timeout=240))
            t = r['choices'][0]['message']['content'].strip()
            if t.startswith('```'): t = t.strip('`'); t = t[t.index('{'):]
            d = json.loads(t); u = r.get('usage') or {}; usage[0] += u.get('prompt_tokens', 0); usage[1] += u.get('completion_tokens', 0)
            return {w: int(d[w]) for w in batch if isinstance(d.get(w), (int, float))}
        except Exception as e:
            err = repr(e)[:120]; print("retry", a, err, flush=True); time.sleep(4 * (a + 1))
    print('FAILED batch', batch[0], err, flush=True); return {}
t0 = time.time(); got = 0
with open(out, 'a') as f, cf.ThreadPoolExecutor(T) as ex:
    for i, r in enumerate(ex.map(call, batches)):
        if r: f.write(json.dumps(r) + "\n"); f.flush()
        got += len(r)
        if i % 25 == 0 or i == len(batches) - 1: print(f'{i+1}/{len(batches)} got={got} tok={usage} {int(time.time()-t0)}s', flush=True)
print('DONE', len(words), 'words, already', len(done), 'new', got)
