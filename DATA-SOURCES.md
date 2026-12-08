# 数据来源与许可

MIT 许可只覆盖本仓库的代码。下面是代码以外的数据，各自按来源的条款。1.4.0 起，仓库里和构建时下载的数据都可以公开分发。图标 `extension/icons/icon.svg` 是本项目自己画的，随代码按 MIT 许可。

| 数据 | 用在哪 | 许可 | 位置 |
|---|---|---|---|
| ECDICT（skywind3000） | 词典释义、词形变化、考试标签 | MIT | `extension/dict.json`；构建时下载完整 CSV。只读取 word、translation、definition、tag、exchange 等字段，不读 `oxford`、`collins`、`bnc`、`frq`（上游来源未写明） |
| CEFR-J Wordlist 1.6（东京外国语大学 投野研究室） | 词的 CEFR 等级 A1–B2 | 自有条款：研究和商业使用均可，须按原文引用 | 构建时下载，引用见 `resources/reading/NOTICE.txt` |
| Octanove Vocabulary Profile C1/C2 1.0（Octanove Labs） | 词的 CEFR 等级 C1、C2 | CC BY-SA 4.0 | 构建时下载 |
| NGSL 1.2（Browne, Culligan, Phillips） | 基础词表 | CC BY-SA 4.0 | 构建时下载 |
| wordfreq 3.x 的词频数据（Robyn Speer；其中 SUBTLEX 部分经原作者许可收入） | 词频排名 | CC BY-SA 4.0 | `resources/reading/frequency-rank.tsv`（派生） |
| arXiv 计算机类论文摘要的词频（自己统计） | 技术领域偏向 | 只含词和频次；CC BY-SA 4.0 | `resources/difficulty/arxiv-lemma-zipf.tsv` |
| 模型熟悉度评分（自己用大模型打分，提示词在 `script/rate_familiarity.py`） | 难度表的标签 | 自有数据；CC BY-SA 4.0 | `resources/difficulty/llm-familiarity.tsv` |
| 常见义表（自己用大模型从 ECDICT 已有义项里选，提示词在 `script/pick_common_sense.py`） | 小字先显示哪个义项 | 派生自 ECDICT（MIT）的义项文字加自己的模型选择；CC BY-SA 4.0 | `extension/gloss-preferred.json` |
| 难度表 | 每个词的难度分 | 派生自以上数据；CC BY-SA 4.0 | `extension/difficulty-v3.json` |
| PDF.js、Readability（Mozilla） | PDF 阅读器、正文提取 | Apache-2.0 | `extension/vendor/` |

构建生成的 `extension/reading-resources.json`、`extension/vocabulary-index.json` 合并了 CC BY-SA 4.0 的数据，按 CC BY-SA 4.0 分发。

## 1.4.0 去掉了什么

| 原来的数据 | 问题 | 现在 |
|---|---|---|
| Oxford 3000/5000 | 无开放许可 | 删除；C1/C2 用 Octanove，A1–B2 用 CEFR-J |
| MorphoLex-en | CC BY-NC-SA（非商用） | 删除；-ly 副词用拼写规则找词根 |
| difficulty-v2 的训练标签：KVL（BEA 2026 共享任务，仓库没写许可）、English Crowdsourcing Project（CC BY-NC） | 不能用于发布的数据 | 改用自己的模型评分；KVL、ECP 只在本地做评测，不进仓库 |
| ECDICT 的 `oxford`、`collins`、`bnc`、`frq` 字段 | 上游来源未写明 | 不再读取；词频改用 wordfreq |

## 换完以后的质量（2026-12-07 实测）

难度分与中国学习者真实难度的等级相关系数（越高越好）：

| 数据集 | 1.3 的 difficulty-v2 | 1.4 的 difficulty-v3 |
|---|---|---|
| KVL-cn 测试集，741 词 | 0.770 | 0.763 |
| KVL-cn 训练集，6104 词（v2 用它训练，取的是交叉验证值） | 0.744 | 0.765 |
| ECP 认词率，约 4.4 万词 | 0.797 | 0.878 |

以上许可信息来自各项目页面，不是法律意见。模型生成的评分在各地法律下能否主张版权并不确定；这里按 CC BY-SA 4.0 提供。
