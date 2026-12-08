# 代码结构

忘言（Fishtrap）有两条主线：英文网页上的词旁小注（选词、释义、按句意纠正），和中英文文章上的 AI 阅读卡片。两条线共用模型连接和本地存储，其余代码各自独立。

Chrome Manifest V3 扩展，原生 JavaScript，没有构建步骤：`extension/` 里的文件就是浏览器加载的文件。

## 一次阅读里发生了什么

```
网页                     内容脚本                         后台（service worker）              你的模型
 │  页面文字  ─────────▶ auto-gloss.js                                                          
 │                        分词、取可见段落                                                      
 │                        ── auto-gloss-lookup ────────▶ background.js                          
 │                                                       词典 + 学习者模型：哪些词要加小字        
 │                        ◀── 词、中文预览、原因 ──────                                          
 │  ◀── 画小字（行内或浮层）                                                                    
 │                        progressive-gloss.js                                                  
 │                        ── translate-context-batch ──▶ 排队、缓存、校验  ── chat/completions ─▶
 │                        ◀── 按句意确认或改正 ────────                    ◀── JSON ────────────
 │  ◀── 更新小字                                                                                
```

不配置模型时只走上半部分：小字是本地词典的释义，不向任何地方发送内容。

## 文件

| 文件 | 职责 |
|---|---|
| `extension/background.js` | 后台全部逻辑，按下面的分区组织 |
| `extension/auto-gloss.js` | 内容脚本：找出要标注的词、画小字（行内 / 浮层两种方式）、密度控制、点击和双击手势 |
| `extension/progressive-gloss.js` | 内容脚本：把当前屏和前方的小字分批交给模型按句意纠正，滚动时取消过期请求 |
| `extension/content.js` | 内容脚本：词卡、划词翻译、整页翻译、字幕翻译 |
| `extension/zh-review.js` | 内容脚本：中文网页里穿插最近查过的英文词 |
| `extension/reader-extract.js` `reader-ui.js` `reader-log.js` | 内容脚本：阅读卡片的正文提取、右侧标签和面板、阅读统计 |
| `extension/reader-backend.js` | 后台：阅读卡片的模型连接、队列、缓存、校验（由 background.js 载入） |
| `extension/reader-prompts.json` | 阅读卡片的提示词（由 `script/build_reader_prompts.py` 生成，不手改） |
| `extension/popup.html` `popup.js` `popup.css` | 弹窗：模型与密钥、选词设置、各功能开关 |
| `extension/calibrate.html` `calibrate.js` | 词汇量校准（30 题自适应） |
| `extension/data.html` `data.js` | 我的数据：用量、导出、导入、清除 |
| `extension/pdf.html` `pdf.js` `pdf.css` `pdf-utils.mjs` | 独立的 PDF 阅读器（PDF.js） |
| `extension/local-updater.js` `update-status.*` | 仅开发安装：部署后自动重新加载扩展 |

## background.js 的分区

文件按功能从上到下排列，搜函数名即可定位：

| 分区 | 入口函数 | 说明 |
|---|---|---|
| 学习记录 | `updateHelpFeedback` | 查词、“我认识”、掌握等事件，本机保存，最多 512 条 |
| 词表规则打分 | `readingPriority` | 缺难度表或缺词时的兜底规则（CEFR 等级 + 词频） |
| 学习者模型 | `LEARNER_MODEL`、`fitAbility`、`buildLearner`、`applyLearnerModel` | P(认识)=σ(θ − 2·(g − ω·t))，θ 和 ω 由校准和阅读中的反馈估计 |
| 词汇量校准 | `calibrationNext`、`calibrationSubmit` | 自适应选题，假词防乱答 |
| 中文页生词 | `zhReviewWords` | 给 zh-review.js 提供候选 |
| 词典与展示 | `loadDictionary`、`autoGlossEntry`、`projectDictionaryDisplay`、`autoGlossLookup` | 选一个完整的短释义作预览；`gloss-preferred.json` 指定常见义，`gloss-corrections.json` 是人工核对过的少量改正 |
| 完整词条 | `lookupDetailed`、`parseCandidates` | 词卡用的全部义项，按首字母分片载入 |
| 模型请求队列 | `schedule`、`drain`、`requestModel` | 交互请求优先，自动请求一次一个；结果缓存在 IndexedDB |
| 模型连接 | `validateConnection`、`getConnection`、`saveConnection`、`listConnectionModels`、`serviceFetch` | 两种接口格式（OpenAI 兼容、Ollama）；密钥只存在扩展自己的 IndexedDB |
| 按句意判断 | `senseSchema`、`buildSenseChat`、`validateSense`、`resolveSense`、`resolveSenseBatch` | 提示词、输出格式、原文引用校验、小批量 |
| 我的数据 | `dataSummary`、`dataExport`、`dataImport`、`dataClear` | |
| 翻译与状态 | `translate`、`status` | |
| 消息路由 | 文件末尾的 `chrome.runtime.onMessage` | 所有消息类型在这里分发 |

## 数据文件

| 文件 | 来源 | 入库 |
|---|---|---|
| `extension/dict.json` | ECDICT 的精简版（词 → 短释义），冻结 | 是 |
| `extension/difficulty-v3.json` | `script/build_difficulty.py`：每个词的难度分 | 是 |
| `extension/gloss-preferred.json` | `script/pick_common_sense.py`：每个词先显示哪个义项 | 是 |
| `extension/gloss-corrections.json` | 人工核对的少量展示改正 | 是 |
| `extension/vocabulary-index.json` `reading-resources.json` `dictionary-supplement.json` `dict-details/` `vendor/pdfjs/` | `npm run prepare:resources` 生成 | 否 |
| `resources/` | 生成上面这些文件的输入（词频、评分、来源清单） | 是 |

各项数据的许可见 `DATA-SOURCES.md`。

## 存储

全部数据只在本机，分两处。布局的唯一出处是 `extension/store.js`（`chrome.storage.local`）和 `background.js` 的 `openDb`（IndexedDB）。

**`chrome.storage.local`**（内容脚本也能读，所以不放密钥）

| 键 | 内容 | 结构 | 上限 |
|---|---|---|---|
| `meta` | 存储版本 | `{ schema: 2 }` | |
| `settings` | 全部设置，只存改过的项，默认值在 `store.js` 的 `SETTINGS` | 一个对象 | |
| `calibration` | 词汇量校准结果 | `{ version, at, theta, omega, falseAlarm, realItems, knownReal, answers }` | |
| `wordsKnown` | “不再提示”的词 | `[词]` | 5000 |
| `wordsHelp` | 查词记录，新的在后 | `[{ id, word, lemma, scope?, source, contextId, at, frequencyRank?, tagMask? }]` | 512 |
| `wordsMastered` | 标了“我认识”的义项和词组 | `[{ id, key, at }]` | 2048 |
| `wordsReview` | 中文页复现 | `{ shown: { 词: { total, day, todayCount, last } }, dismissed: [词] }` | 600 / 1000 |
| `usageGloss`、`usageCards`、`revGloss`、`revCards`、`update` | 当日用量、连接变更通知、更新状态 | | 不导出 |

学习记录是事件而不是每词一个计数：学习模型要用每次查词的时间（衰减）和句子指纹 `contextId`（区分“同一句里又点了一次”和“在另一句里又不认识”）。记录里不存网址。

**IndexedDB，一个库 `fishtrap`**（只有后台能开）

| 表 | 内容 | 上限 |
|---|---|---|
| `secrets` | `connection`、`readerConnection`：`{ format, endpoint, model, apiKey }` | |
| `senses` | 模型给出的本句义缓存 `{ value, at }` | 30 天，4000 条 |
| `cards` | 阅读卡片缓存 `{ value, at }` | 30 天 |
| `pages` | 阅读记录，每次浏览一行（默认关） | 90 天 |

读写设置一律走 `Store.get / Store.set / Store.onChanged`，按名字读写，不直接碰 `chrome.storage.local`；新增设置只要在 `SETTINGS` 里加一行默认值。

1.6.x 及更早的数据（约 30 个平铺的键、三个数据库）在新版第一次启动时由 `migrateStorage` 转换一次；旧格式的备份文件导入时走同一个转换函数 `upgradeLegacyData`。改存储结构时：`Store.SCHEMA` 加一，在 `migrateStorage` 里补一步，并在 `script/test_storage_migration.mjs` 里加上旧数据的样例。

## 几条贯穿全局的约定

- 不改网页原文：行内模式只在词后插入自己的节点，浮层模式完全不动网页的 DOM。
- 后台只信任 `sender` 里的来源，不信任消息里自报的网址。
- 密钥不进 `chrome.storage.local`，不回填到任何页面。
- 模型的回答要过校验（格式、候选编号、原文引用）才显示；校验通过不代表释义一定正确，界面上写明“模型”。
- 停留、曝光、点击都不当作“已掌握”。
