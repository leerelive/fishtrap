# 给维护者和代码助手

忘言（Fishtrap）的定位是“AI 时代的科学阅读”：工具只搭脚手架，读的人是用户。两个落点——英文网页上的词旁小注，中英文文章上的 AI 阅读卡片。写文案、做功能取舍时以此为准：帮助要有研究依据，并且用户不再需要时要能退场。

先读：`README.md`（它是什么）、`docs/ARCHITECTURE.md`（代码在哪）、`CONTRIBUTING.md`（规矩和命令）。每一版改了什么，记在 `CHANGELOG.md`。

## 不能破的约束

- 数据许可：非商用的、没写许可的数据不进仓库，也不用来训练发布的数据。评测可以用，评测数据放在不入库的目录里。
- 不拷贝别家产品的代码、文案、图标、配色、素材。
- 密钥只存扩展自己的 IndexedDB（库 `fishtrap` 的 `secrets` 表），不进 `chrome.storage.local`，不回填页面，不打印，不写进测试输出。
- 后台只信 `sender` 的来源；无痕标签页不发模型请求。
- 不改网页原文节点；浮层模式完全不动网页 DOM。
- 停留、曝光、点击不当作“已掌握”。
- `extension/dict.json` 是冻结的输入，不改；要改展示用 `gloss-preferred.json`（批量、模型选的常见义）或 `gloss-corrections.json`（少量、逐条核对）。
- `extension/reader-prompts.json` 由脚本生成，不手改。
- 提示词不为单篇文章加特例。

## 改完要做的

- `npm test`。只跑相关的：`node script/run_tests.mjs <名字片段>`。
- 选词、释义、卡片的改动：测试通过不等于内容对。找真实网页，逐条读输出，写明读了多少条、看到了什么。
- 界面改动：`node script/capture_brand.mjs <目录>` 截图看。
- 需要真实模型的测试（名字带 `_live`，以及 `script/run_tests.mjs` 里 LIVE 列出的几个）从环境变量或参数读密钥，用独立的 Chromium，不连任何人日常用的浏览器。
- 版本号在 `extension/manifest.json`；变化和取舍写进 `CHANGELOG.md`。

## 常用入口

| 想改 | 看哪里 |
|---|---|
| 哪些词加小字 | `background.js` 的 `LEARNER_MODEL`、`applyLearnerModel`、`readingPriority` |
| 小字显示哪个意思 | `projectDictionaryDisplay`、`extension/gloss-preferred.json` |
| 按句意纠正 | `buildSenseChat`、`validateSense`、`resolveSenseBatch`，页面端 `progressive-gloss.js` |
| 小字怎么画 | `auto-gloss.js`、`content.css` |
| 词卡 | `content.js` |
| 模型连接和密钥 | `validateConnection`、`saveConnection`，弹窗 `popup.js` 的 quick setup 一段 |
| 阅读卡片 | `reader-*.js`、`script/build_reader_prompts.py` |
