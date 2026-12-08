# 参与开发

忘言（Fishtrap）做的是“AI 时代的科学阅读”。提功能或改文案之前，先问两个问题：这点帮助有没有研究依据？用户学会之后它能不能自己退场？

## 准备

```sh
npm ci
npx playwright install chromium   # 测试用的浏览器
npm run prepare:resources
npm test
```

改完代码，在 `chrome://extensions/` 里点扩展卡片上的刷新按钮，再刷新网页。

## 提交之前

- `npm test` 全部通过。浏览器测试偶尔受机器负载影响，测试脚本会自动重试一次。
- 改了界面，跑 `node script/capture_brand.mjs <目录>` 看一眼截图。
- 改了选词或释义，光看测试通过不够：找几篇真实文章，逐条读标出来的词和中文。
- 一个改动只做一件事，说明里写清楚为什么改。

## 规矩

- **数据许可**：新增词表或语料前先确认许可。非商用（NC）的、没写许可的，都不能进仓库，也不能用来训练随仓库发布的数据。明细记在 `DATA-SOURCES.md`。
- **不拷贝别家产品**：可以参考做法，不拷贝代码、文案、图标、配色和素材。
- **隐私**：密钥只放扩展自己的 IndexedDB；不新增向第三方发送内容的路径；不记录原句和网页正文。测试和文档里不出现真实密钥、真实服务器地址、个人路径。
- **不改网页原文**：只插入自己的节点，或画在自己的图层里。
- **提示词**：用通用规则，不为某一篇测试文章加特例。要覆盖新领域，加词表或评测样例。
- **测试**：不连接任何人日常使用的浏览器，一律用独立的 Chromium 和临时配置目录。需要真实模型的测试从环境变量或命令行参数读密钥，不写进文件。

## 目录

| 目录 | 内容 |
|---|---|
| `extension/` | 扩展本身 |
| `script/` | 构建、测试、评测脚本 |
| `resources/` | 生成数据文件的输入 |
| `data/` | 测试用的固定样例 |
| `docs/` | 文档和截图 |

代码结构见 `docs/ARCHITECTURE.md`。

## 重新生成数据（一般用不到）

| 文件 | 命令 |
|---|---|
| 词表索引、阅读资源、词典分片 | `npm run prepare:resources` |
| 词频排名 | `python3 script/build_frequency_rank.py`（需要 wordfreq） |
| 难度表 | `script/rate_familiarity.py` 打分后 `python3 script/build_difficulty.py`（需要 pandas、lightgbm、wordfreq） |
| 常见义表 | `python3 script/pick_common_sense.py`（用法见文件头） |
| 图标 | `npm run icons` |
| 安装包 | `npm run package` |
