#!/usr/bin/env python3
"""Maintainer step: choose, for each word, which of its dictionary senses to show before any model has looked at the sentence.

The frozen compact dictionary shows the first sense ECDICT lists, which is often a rare one (calculus -> 结石).
Here a chat model picks the sense that is most common in general modern English, strictly from the senses the
dictionary already has; nothing is invented. Two passes see the senses in different orders and only agreeing
answers are kept. The result, extension/gloss-preferred.json, is our own model output (CC BY-SA 4.0 with the rest).

  pick_common_sense.py candidates ecdict.csv cands.jsonl          every listed word with >= 2 usable senses
  pick_common_sense.py ask conn.json cands.jsonl out.jsonl SEED   resumable; conn.json as in rate_familiarity.py
  pick_common_sense.py merge cands.jsonl pass1.jsonl pass2.jsonl  writes extension/gloss-preferred.json
"""
import csv, json, os, random, re, sys, time, urllib.request, concurrent.futures as cf
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
POS = re.compile(r'^\s*(n|v|vt|vi|a|adj|ad|adv|pron|prep|conj|interj|num|aux)\.\s*', re.I)
HAN = re.compile(r'[㐀-鿿]')


def split_senses(text):
    depth, piece, out = 0, '', []
    for ch in text:
        if ch in '([{（【': depth += 1
        if ch in ')]}）】': depth = max(0, depth - 1)
        if depth == 0 and ch in ',，;；':
            if piece.strip(): out.append(piece.strip())
            piece = ''
        else:
            piece += ch
    if piece.strip(): out.append(piece.strip())
    return out


def usable(value):
    """Same test as completeDisplayCandidate in extension/background.js."""
    if not value or not HAN.search(value) or re.search(r'\.{3,}|[…⋯]', value) or re.search(r'https?:|www\.|<[^>]*>', value, re.I): return False
    if re.search(r'(?:^|\s)(?:n|v|vt|vi|a|adj|ad|adv|pron|prep|conj|aux|num)\.', value, re.I): return False
    stack, pairs = [], {')': '(', ']': '[', '}': '{', '）': '（', '】': '【'}
    for ch in value:
        if ch in '([{（【': stack.append(ch)
        if ch in pairs and (not stack or stack.pop() != pairs[ch]): return False
    return not stack and len(value) <= 24 and len(HAN.findall(value)) <= 12


def senses(translation):
    out, seen = [], set()
    for line in translation.replace('\\n', '\n').splitlines():
        match = POS.match(line); pos = match.group(1).lower() if match else ''
        for sense in split_senses(POS.sub('', line)):
            clean = sense.strip().rstrip('。.!！?？').strip()
            if clean not in seen and usable(clean): seen.add(clean); out.append([pos, clean])
    return out


def candidates(csv_path, out_path):
    listed = json.loads((ROOT / 'extension/difficulty-v3.json').read_text(encoding='utf-8'))['gen']
    compact = json.loads((ROOT / 'extension/dict.json').read_text(encoding='utf-8'))['words']
    csv.field_size_limit(10 * 1024 * 1024); count = 0
    with open(csv_path, encoding='utf-8-sig', newline='') as stream, open(out_path, 'w', encoding='utf-8') as out:
        for row in csv.DictReader(stream):
            word = row['word'].strip()
            if word != word.lower() or word not in listed or len(word) < 3 or not isinstance(compact.get(word), str): continue
            shown = senses(compact[word]); full = senses(row['translation'])[:12]
            if len(full) < 2 or not shown: continue
            out.write(json.dumps({'w': word, 'shown': shown[0][1], 'c': full}, ensure_ascii=False) + '\n'); count += 1
    print(count, 'words with a choice of senses')


PROMPT = ('下面每个英文单词后面列出了词典里的若干中文释义（带编号，括号里是词性）。'
          '请为每个单词选出它在一般的现代英文文章（新闻、科普、技术博客、论文）里最常见的那个意思的编号。'
          '只能从给出的编号里选；专业领域义、古旧义、少见义不要选，除非这个词基本只有那个意思。'
          '只输出一个 JSON 对象，键是单词，值是编号（整数）。不要解释，不要漏词。\n')


def ask(conn_path, cands_path, out_path, seed):
    conn = json.load(open(conn_path)); rows = [json.loads(line) for line in open(cands_path, encoding='utf-8')]
    done = set()
    if os.path.exists(out_path):
        for line in open(out_path, encoding='utf-8'):
            try: done.update(json.loads(line))
            except Exception: pass
    todo = [row for row in rows if row['w'] not in done]; random.Random(seed).shuffle(todo)
    batches = [todo[i:i + 25] for i in range(0, len(todo), 25)]

    def call(batch):
        orders = {row['w']: random.Random(f"{seed}:{row['w']}").sample(range(len(row['c'])), len(row['c'])) for row in batch}
        text = '\n'.join(row['w'] + '：' + '；'.join(f"{n + 1}（{row['c'][i][0] or '-'}）{row['c'][i][1]}" for n, i in enumerate(orders[row['w']])) for row in batch)
        body = {'model': conn['model'], 'temperature': 0, 'max_tokens': 1200, 'response_format': {'type': 'json_object'},
                'messages': [{'role': 'user', 'content': PROMPT + text}]}
        for attempt in range(4):
            try:
                request = urllib.request.Request(conn['endpoint'], data=json.dumps(body).encode(), headers={'Authorization': 'Bearer ' + conn['apiKey'], 'Content-Type': 'application/json'})
                reply = json.load(urllib.request.urlopen(request, timeout=240))['choices'][0]['message']['content'].strip()
                if reply.startswith('```'): reply = reply.strip('`'); reply = reply[reply.index('{'):]
                answer, out = json.loads(reply), {}
                for row in batch:   # map the shown number back to the sense text; anything else is dropped
                    n = answer.get(row['w'])
                    if isinstance(n, int) and 1 <= n <= len(row['c']): out[row['w']] = row['c'][orders[row['w']][n - 1]][1]
                return out
            except Exception as error:
                last = error; time.sleep(2 + attempt * 3)
        print('failed batch', repr(last)[:120], flush=True); return {}

    start, got = time.time(), 0
    with cf.ThreadPoolExecutor(5) as pool, open(out_path, 'a', encoding='utf-8') as out:
        for n, result in enumerate(pool.map(call, batches), 1):
            if result: out.write(json.dumps(result, ensure_ascii=False) + '\n'); out.flush(); got += len(result)
            if n % 25 == 0 or n == len(batches): print(f'{n}/{len(batches)} got={got} {int(time.time() - start)}s', flush=True)
    print('DONE', len(rows), 'words, already', len(done), 'new', got, flush=True)


def merge(cands_path, *passes):
    rows = {json.loads(line)['w']: json.loads(line) for line in open(cands_path, encoding='utf-8')}
    answers = []
    for name in passes:
        values = {}
        for line in open(name, encoding='utf-8'):
            try: values.update(json.loads(line))
            except Exception: pass
        answers.append(values)
    entries, agree, same, rejected = {}, 0, 0, 0
    for word, row in rows.items():
        picks = [a.get(word) for a in answers]
        if None in picks or len(set(picks)) != 1 or picks[0] not in [c[1] for c in row['c']]: continue
        agree += 1
        # Shown without the dictionary's field label ([医] 创伤 -> 创伤); notes about word forms ("pay的过去式") and
        # entries with stray symbols are not glosses and keep the default.
        gloss = re.sub(r'^\[[^\]]{1,6}\]\s*', '', picks[0]).strip()
        if gloss == row['shown'] or picks[0] == row['shown']: same += 1
        elif not usable(gloss) or re.search(r'[A-Za-z]{2,}|[+=*#]|过去式|过去分词|现在分词|复数|单数|形式|变体|缩写', gloss): rejected += 1
        else: entries[word] = gloss
    document = {'schemaVersion': 1, 'version': 'gloss-preferred-v1-20261207', 'license': 'CC BY-SA 4.0',
                'note': 'Which existing ECDICT sense to show first. Chosen by a chat model from the dictionary\'s own senses (script/pick_common_sense.py), two passes agreeing; not human-reviewed. A sentence-level model answer still replaces it.',
                'entries': dict(sorted(entries.items()))}
    target = ROOT / 'extension/gloss-preferred.json'
    target.write_text(json.dumps(document, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(len(rows), 'words;', agree, 'with two agreeing answers;', same, 'keep the sense already shown;', rejected, 'not usable as a gloss;', len(entries), 'changed ->', target, target.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    {'candidates': candidates, 'ask': ask, 'merge': merge}[sys.argv[1]](*sys.argv[2:])
