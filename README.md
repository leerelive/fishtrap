<p align="center"><img src="docs/img/banner.svg" alt="忘言 Fishtrap：得意而忘言" width="100%"></p>

<p align="center">
  <b>简体中文</b> · <a href="README.en.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="代码 MIT 许可" src="docs/img/badge-code.svg"></a>
  <a href="DATA-SOURCES.md"><img alt="数据 CC BY-SA 4.0 等" src="docs/img/badge-data.svg"></a>
  <img alt="Chrome Manifest V3" src="docs/img/badge-chrome.svg">
  <img alt="没有账号、没有服务器、没有统计" src="docs/img/badge-telemetry.svg">
</p>

> 荃者所以在鱼，得鱼而忘荃……言者所以在意，得意而忘言。
> ——《庄子·外物》

**忘言（Fishtrap）是一个 Chrome 扩展，做的是 AI 时代的科学阅读。** 现在的模型什么都能替你读。忘言反着来：文章还是你自己读，它只在真正卡住你的地方帮一把，帮什么、帮多少，都按阅读研究的结论来。它帮两件事。

- **读英文网页时。** 论文、新闻、文档、长文照常读，它只在你多半不认识的词旁边标一个很小的中文释义，认识的词不打扰。哪个词你学会了，它的小字就不再出现。
- **读一整篇文章时（中英文都行）。** AI 阅读卡片先用一句话说清这篇讲什么，再列出要点、框架和值得细读的段落，每一条都能跳回原文。花一个小时去读之前，你可以先决定读多深。

两件事是同一个原则：工具只搭把手，读的人是你。你每学会一个词，它就少出现一次，直到你用不着它。

<p align="center"><img src="docs/img/demo.gif" alt="演示：原始页面、加了小字的页面、词卡、标记“我认识”、小字消失，最后是真实文章上的 AI 阅读卡片" width="820"></p>

## 为什么要做它

以前想知道一篇文章讲了什么，只能自己去读。现在模型几秒钟就能给出总结，最省事的办法是干脆不读。总结当然有用，但词汇量、跟住一长串论证的能力、判断什么值得花时间的眼光，都是自己读原文才练得出来的，不读就没有了。

忘言想拦住的就是这件事。它不从“模型能做什么”出发，而是先看读者到底卡在哪儿，再按阅读研究的结论去帮，够用就停。最常见的是下面两种情况。

### 英语不是母语，却要读英文

常见的三种办法都有代价。

| 常见做法 | 代价 |
|---|---|
| **逐个查词** | 每查一次，正在读的那句话就断一次。查到第五个词，前面读的已经忘了。 |
| **整页翻译** | 内容是看懂了，英语一点没练到，原文等于没读。 |
| **硬着头皮猜** | 生词很少时可以。生词一多就读不懂，也读不下去。 |

忘言是第四种办法：**还是读原文，只把生词这个障碍拿掉。** *ephemeral* 旁边标两个字的释义，扫一眼不到一秒，句子没有断，其余的词还是你自己读。

### 总结随手就有，还要不要读原文

总结告诉你“这篇讲了什么”，却不回答另一个问题：“我该不该读，读多细？”忘言的阅读卡片就是用来回答后一个问题的。它给出一句话概括、要点、框架和精读指引，每一条都标明出自哪一段，点一下就跳过去。所以它是带你去读原文的，不是代替原文的。中英文文章都能用。

## 它能做什么

**标哪些词，因人而异。** 忘言会估计你认识每个词的可能性有多大。先做一个两分钟的小测验定个起点，之后你每查一次词、每点一次“我认识”，估计都会更新。两个人读同一个网页，标出来的词不一样。

<p align="center"><img src="docs/img/notes.png" alt="难词后面带中文小字的页面" width="760"></p>

**释义要合这句话的意思。** 自带的离线词典不用联网，马上就能给出释义。如果你填了自己的模型密钥，每条释义还会对照所在的句子检查一遍，词典给的意思不对就换掉。

**想细看就点开词卡。** 点任何一个词，能看到发音、词典里的全部义项、它在这句话里的意思，以及为什么给它标了小字。按 `a` 表示“我认识”，按 `d` 表示“以后多提示”。

<p align="center"><img src="docs/img/word-card.png" alt="词卡" width="760"></p>

**阅读卡片：开始读之前，先决定读多深。** 文章和论文页面的右侧有一个小标签，点开有四档：一句话、要点、框架、精读。每一条都能跳回原文对应的段落。

<p align="center"><img src="docs/img/page-card.png" alt="真实文章上的阅读卡片" width="760"><br><sub>图中文章：维基百科“Zhuangzi (book)”，CC BY-SA 4.0。卡片由读者自己配置的模型生成。</sub></p>

**读中文网页时顺便复习。** 你最近查过的英文词，会标在对应的中文词旁边，帮你再记一次（每页最多三个，同一个词一天只出现一次）。

**数据只在你自己的浏览器里。** 不用注册账号，我们没有服务器，也不做任何统计。生词记录、测验结果和密钥都存在你的浏览器里。没配置模型时，扩展不向外发送任何内容；配置之后，也只发给你填的那个地址。

此外还有：整页翻译（需要时手动开）、视频字幕翻译（视频本身要有字幕）、带对照翻译的 PDF 阅读器，以及全部数据的导出、导入和清除。

## 一张图看懂

<p align="center"><img src="docs/img/fade.svg" alt="词变熟了，小字就淡出" width="860"></p>

大多数学习工具希望你用得越多越好，忘言希望你用得越来越少。一个词你已经会了，小字还挂在旁边，那就只是干扰。

## 背后的科学

忘言的做法来自对成年人怎样学单词的研究。下面一条一条说。

### 1 · 词汇主要靠阅读一点一点积累

成年人认识的词，大部分没有人专门教过，是在大量阅读中一次次碰到、靠上下文慢慢学会的[[1]](#参考文献)。读外语时，一篇文章读一遍只能学会其中一小部分生词。2023 年的一项元分析汇总了这类“只为读懂内容、顺带学词”的研究：读完马上测，学习者平均记住 9–18% 的目标词；过一段时间再测，是 6–17%[[2]](#参考文献)。靠阅读学词见效慢，所以关键是读得多；而要读得多，先得读得下去[[3]](#参考文献)。

### 2 · 但前提是文章读得下去

认识的词少几个百分点，读懂的程度就会差很多。经典研究认为，要不靠任何帮助顺畅地读，得认识全文约 98% 的词，最低也要 95%[[4]](#参考文献)[[5]](#参考文献)。具体数字学界有争议，但生词越多越难读懂，这一点没有争议。只认识 90% 的话，差不多每行都有一个生词。

### 3 · 在生词旁边加注释，是最省事又有效的办法

这种注释叫词注。一项元回归分析汇总了 42 项研究（359 个效应量、3,802 名学习者），结论是：读带词注的文章，比读不带词注的学到的词更多，各个水平的学习者都是这样；用母语写的词注，效果不比用外语写的差[[6]](#参考文献)。另一项经典研究比较了“页边有注释”和“手边有词典”两种条件：有注释的一组顺带学到的词更多，主要原因是读者很少真的去翻词典[[7]](#参考文献)。加了词注，相当于把你在*这篇文章*里认识的词从 90% 提到 98%，而原文一个字都没改。

### 4 · 换个句子再碰到，才记得住

一个词碰到的次数越多，学得越牢（多项研究合并的相关系数 r ≈ .34）[[8]](#参考文献)。在不同的句子里碰到，比反复背同一条释义理解得更全面。所以忘言是在你真正在读的网页上加注，而不是让你刷单词卡：下一次碰到 *ephemeral*，会是在另一篇文章里。

### 5 · 大脑里发生了什么

一个新词，只要在上下文线索充足的句子里碰到三次左右，大脑对它的脑电反应就和对熟词的没有区别了[[9]](#参考文献)。这个反应叫 N400，反映的是一个词的意思融入句子的难易[[10]](#参考文献)。不过刚学会的词很容易忘。按照目前的理论，学词靠两个互补的系统：海马负责很快地初步记住，之后这个词再慢慢并入大脑皮层里的长期词汇，睡眠对后一步有帮助[[11]](#参考文献)[[12]](#参考文献)。对应到做法上就是：**第一次接触要快、要省力，之后几天里隔一段时间再碰到几次。** 前一半由词注负责，后一半靠你平时的阅读。

### 6 · 用不着了还在的帮助，会变成负担

对新手有用的帮助，等人学会之后反而会拖后腿，因为多余的信息大脑照样要花力气处理。这叫“专长逆转效应”[[13]](#参考文献)。教育学里的“脚手架”概念在最初提出时也强调：学习者能力提高了，支持就该撤掉[[14]](#参考文献)。所以忘言有一条硬规则：**你认识的词，不显示小字。**

### 7 · 所以工具得了解你的水平

忘言借用了项目反应理论的思路[[15]](#参考文献)：每个词有一个难度，每个读者有一个能力值，读者认识某个词的概率由两者的差决定（逻辑函数）。最初的估计来自一个小测验：看到一个词，回答认识还是不认识。测验里混了几个假词，用来发现“什么都说认识”的情况；LexTALE 等测验用的就是这种形式，效度经过验证[[16]](#参考文献)。之后你每查一次词、每点一次“我认识”，估计都会跟着调整。

### 8 · AI 时代的阅读：在三个层面上帮忙

模型什么都能总结、什么都能翻译，读原文就成了可做可不做的事，而可做可不做的事，人往往就不做了。研究发现，工具就在手边时，人会顺手把动脑的事交给它[[17]](#参考文献)；也有初步证据显示，一件事全程交给模型做，人自己记住和学到的会更少[[18]](#参考文献)（这是一篇小样本预印本，研究的是写作而不是阅读，只能当作一个值得留意的迹象，不能当结论）。

我们认为，该问的不是“要不要让 AI 替我读”，而是“我需要它在哪个层面帮我”。

<p align="center"><img src="docs/img/levels.svg" alt="阅读的四档深度" width="860"></p>

- **词。** 只解决生词，别的都不动。这就是小字。
- **句。** 一个词有十个义项，模型帮你挑出这句话里用的那一个。句子还是你自己读。
- **篇。** 艾德勒在《如何阅读一本书》里区分了“检视阅读”和“分析阅读”[[19]](#参考文献)，阅读卡片的四档就是照这个思路设计的：这篇值不值得读、它主张什么、论证是怎么组织的、哪些段落必须自己读。每一条都能跳回原文。

三个层面都一样：机器只帮忙扫清障碍，读还是读者自己读。

### 这些研究不能证明什么

还没有任何研究检验过忘言本身。上面的结论讲的是词注、阅读中顺带学词和按水平调整帮助的一般规律；我们没有做过实验，不能证明用了忘言的人学到的词更多。我们实际测过的数字和它们的局限，写在下一节。

## 它是怎么工作的

<p align="center"><img src="docs/img/pipeline.svg" alt="校准、选词、选义、放手" width="860"></p>

**给 8.8 万个词各算一个难度值。** 我们让语言模型估计：过了四级的中国成年人里，有多少人认识这个词。每个词一共评 12 遍：先全词表评 3 遍，再把难度相近的词分到一组评 9 遍（如果常见词和大量生僻词混在同一批里，模型对常见词之间的差别就分不细）。得到的分数再用公开的词频数据和 CEFR 等级数据做平滑。拿一份独立的中国学习者词汇测验数据来检验，这个难度值和实测难度的等级相关系数是 0.76，只用词频的话是 0.61。

**描述一个读者只用两个数。** 一个是总体的词汇水平，另一个是你对技术类词汇比一般人熟多少。整天读机器学习论文的人早就认识 *gradient* 和 *embedding*，却不一定认识 *rudder*。

<p align="center"><img src="docs/img/model.svg" alt="认识一个词的概率与词的难度" width="860"></p>

```
P(你认识 w) = σ( θ − 2·(g_w − ω·t_w) )        给 w 加小字  ⇔  P ≤ 0.55
```

`g_w` 是这个词的一般难度，`t_w` 表示它在技术类文章里比在一般文章里常见多少，`θ` 是你的词汇水平，`ω` 是你对技术词汇的熟悉程度。后两个数根据你的测验回答和阅读时的操作，用最大后验估计算出来。你查过或标记过的词单独记录，以这些记录为准，不再看模型的估计。

**先显示最常用的意思。** 词典的义项不是按常用程度排的（我们用的词典里，*calculus* 的第一个义项是“结石”）。我们对其中 19,530 个词做了处理：让模型*从词典已有的义项里*选出最常用的一个，只能选，不能自己写；选两遍，两遍的选项顺序不同，两遍选得一样才采用。

**再按句子确定意思。** 配置了模型之后，扩展会把这个词、它所在的句子和词典里的候选义项一起发给模型。模型的回答要通过三项检查（格式正确、选的编号在候选里、引用的原文对得上），才会替换掉先前显示的词典释义。请求有限速（每分钟最多核对 80 处），页面再长花费也有限；结果在本机缓存 30 天。

**不动网页自己的内容。** 普通的静态网页上，小字直接插在词的后面；在用 React、Vue 这类框架做的网页上，小字用 CSS Highlight API 画在单独的一层，网页原有的文字节点不变，复制出来的内容里也不会带上中文。

更多细节：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · 数据来源与许可：[DATA-SOURCES.md](DATA-SOURCES.md)。

**我们测过什么，有什么局限。** 难度值和学习者测验数据相比，等级相关系数是 0.76（用的是没参与调整的 741 个词）。另外，一位读者标注了五段文字，共 290 个词，其中 61 个不认识；模型区分“认识”和“不认识”的 AUC 是 0.90。这只是一位读者的数据，只能说明这个办法行得通，不能当作基准成绩。

## 安装

忘言是 Chrome 扩展（Manifest V3），只在 Chrome 上测试过。Edge、Brave 等 Chromium 内核浏览器用的是同一套扩展机制，按同样的步骤应当可以加载，但我们没有验证；Firefox 和 Safari 暂不支持。

**用安装包（不需要任何开发工具）。** 在 [Releases](../../releases) 下载 `fishtrap-x.y.z.zip`，解压；打开 `chrome://extensions`，打开**开发者模式**，点**加载已解压的扩展程序**，选解压出来的文件夹。

**从源码安装。**

```sh
npm ci
npm run prepare:resources   # 下载并校验词典（约 66 MB），生成索引
```

然后用同样的方法加载 `extension/` 文件夹。需要 Node.js 22.13 以上和 Python 3。

## 配置模型（可选，三步）

<img src="docs/img/popup.png" alt="弹窗：模型与密钥" width="300" align="right">

不配置模型，也能用词典小字。如果想让释义按句子核对，或者想用阅读卡片，按下面三步配置：

1. 点扩展图标，选平台——DeepSeek、阿里云百炼、硅基流动、智谱、Kimi、OpenRouter、OpenAI，或任何 OpenAI 兼容的地址（包括你自己的 Ollama）。
2. 贴上 API key。每个平台旁边都有去申请 key 的链接。
3. 点**保存并测试**。提示“已保存并连通”就配置好了。

模型名已经填好，也可以从平台的模型列表里选。接口地址只填基础地址就行，`/v1/chat/completions` 会自动补上。

配置之后会发出去的内容：核对释义时，是要核对的词和它所在的句子；生成阅读卡片时，是当前网页的正文。这些只发给你填的那个地址。用便宜的小模型，读一天一般只花几分钱。

<br clear="right">

## 怎么用

| 你做什么 | 它做什么 |
|---|---|
| 照常读 | 你多半不认识的词旁边会有小字。小字后面带 `?`，表示这个词有多个义项，还没有经模型确认是哪一个。 |
| 点带小字的词 | 打开词卡：这句话里的意思、全部义项、为什么标了它。 |
| 点没有小字的词 | 打开词卡。停留 1.5 秒以上算查过一次，以后这个词和类似的词会更容易被标出来。 |
| 在词卡上按 `a`，或双击小字 | 标记为“我认识”。这个词的小字在所有网页上都不再出现，对你水平的估计也会略微上调。可以一键撤销。 |
| 在词卡上按 `d` | 标记为“以后多提示”。 |
| 划选一段文字 | 翻译所选内容。 |
| 鼠标停在文章右侧的小标签上 | 打开阅读卡片。 |

### 几个例子

**读本专业的英文论文。** 专业术语你都懂，不熟的是通用的学术词汇。做完校准，忘言就知道这一点：*stochastic*、*latent* 不标，*albeit*、*ostensibly*、*commensurate* 会标。阅读卡片的“框架”告诉你哪几节该细读。

**早上看新闻。** 政治、经济新闻里有不少课本很少教的词，比如 *filibuster*、*incumbent*、*windfall*。词典先给一个释义；你的模型再对照句子，把 *incumbent* 从“义不容辞的”改成“现任者”。

**读一篇长文。** 读了二十分钟，你点了六次“我认识”。这六个词在文章后半段就不再有小字，明天读别的文章时也不会有。

**校准。** 三十个词，逐个回答认识还是不认识，大约两分钟。其中四个是编出来的假词。

<p align="center"><img src="docs/img/calibrate.png" alt="词汇量校准" width="620"></p>

## 隐私

- **不配置模型，就没有任何内容离开你的电脑。** 扩展一个请求都不会发。
- **网页拿不到你的密钥。** 密钥存在扩展自己的存储里，网页脚本读不到，导出数据时也不会带上。
- **我们没有服务器。** 没有账号、没有同步、没有统计。请求从你的浏览器直接发到你选的平台。
- **数据可以全部带走。** 在“我的数据”页导出、导入或清除全部设置和学习记录。
- **避开敏感页面。** 阅读卡片不处理内网地址、带密码框的页面、邮箱和支付网站。

## 和其他做法的区别

| | 整页翻译 | 弹出式词典 | 生词高亮 | AI 总结 | **忘言** |
|---|---|---|---|---|---|
| 读的是原文 | 否 | 是 | 是 | 否，读的是总结 | **是** |
| 不必逐词打断 | 是 | 否 | 是 | 是 | **是** |
| 按*你*的词汇量调整 | 否 | 否 | 固定等级词表 | 否 | **按每位读者单独估计，边读边更新** |
| 释义贴合句子 | 有时 | 你自己选 | 很少 | — | **由你自己的模型核对** |
| 学会之后不再打扰 | 否 | — | 很少 | 否 | **是，这正是设计目标** |
| 不需要账号和服务器 | 很少 | 常见 | 很少 | 很少 | **始终如此** |
| 能跳回原文 | 否 | — | — | 很少 | **每一条都连着原文段落** |

## 愿景

我们说的“AI 时代的科学阅读”，意思是：语言模型最有价值的用处不是替人读书，而是让人能更早读懂原文、把时间花在最值得读的地方，然后退到一边。

接下来想做的：

- **支持更多母语。** 读者模型不依赖具体语言，但难度表和释义要按母语重做。下一步最适合的是母语为西班牙语、日语、韩语的英语读者。
- **拿出证据。** 正式做一次研究：按读者水平调整、学会后消失的词注，是不是真的比固定词注更有助于记住单词。这件事我们想验证清楚，不想想当然。
- **按义项算难度。** *bank* 很简单，“bank the fire”里的 *bank* 不简单。难度应该按意思算，不该按拼写算。
- **不只管生词。** 连接词、习语和复杂句式给读者造成的困难，不比生词小。

如果你是老师，或者研究二语习得，或者只是经常读外语材料，欢迎告诉我们你的看法。

## 目前的局限

- 界面目前只有中文；难度表是为母语是中文、水平大致在四级到六级之间的学习者做的。
- 不配置模型时，小字是脱离句子的词典义，多义词可能不贴切。
- 模型的回答和阅读卡片是生成的文字，可能出错。界面上会标明每条释义的来源。
- 目前日常使用的人还很少，难免有粗糙的地方，欢迎反馈。
- 不支持扫描版 PDF，不支持没有字幕的视频。

## 开发

```sh
npm test                 # 全部离线测试：模拟模型、独立的 Chromium，不联网、不需要 key
npm run lint
npm run package          # 生成 dist/fishtrap-x.y.z.zip
```

[CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md)。

## 许可

代码：[MIT](LICENSE)。内置词典（ECDICT，MIT）和派生的词级数据（CC BY-SA 4.0；CEFR-J 按其自有条款）沿用各自来源的条款，署名和明细见 [DATA-SOURCES.md](DATA-SOURCES.md)。

## 参考文献

1. Nagy, W. E., Herman, P. A., & Anderson, R. C. (1985). Learning words from context. *Reading Research Quarterly, 20*(2), 233–253.
2. Webb, S., Uchihara, T., & Yanagisawa, A. (2023). How effective is second language incidental vocabulary learning? A meta-analysis. *Language Teaching, 56*(2), 161–180.
3. Krashen, S. (1989). We acquire vocabulary and spelling by reading: Additional evidence for the input hypothesis. *The Modern Language Journal, 73*(4), 440–464.
4. Hu, M., & Nation, I. S. P. (2000). Unknown vocabulary density and reading comprehension. *Reading in a Foreign Language, 13*(1), 403–430.
5. Schmitt, N., Jiang, X., & Grabe, W. (2011). The percentage of words known in a text and reading comprehension. *The Modern Language Journal, 95*(1), 26–43.
6. Yanagisawa, A., Webb, S., & Uchihara, T. (2020). How do different forms of glossing contribute to L2 vocabulary learning from reading? A meta-regression analysis. *Studies in Second Language Acquisition, 42*(2), 411–438.
7. Hulstijn, J. H., Hollander, M., & Greidanus, T. (1996). Incidental vocabulary learning by advanced foreign language students: The influence of marginal glosses, dictionary use, and reoccurrence of unknown words. *The Modern Language Journal, 80*(3), 327–339.
8. Uchihara, T., Webb, S., & Yanagisawa, A. (2019). The effects of repetition on incidental vocabulary learning: A meta-analysis of correlational studies. *Language Learning, 69*(3), 559–599.
9. Mestres-Missé, A., Rodriguez-Fornells, A., & Münte, T. F. (2007). Watching the brain during meaning acquisition. *Cerebral Cortex, 17*(8), 1858–1866.
10. Kutas, M., & Hillyard, S. A. (1980). Reading senseless sentences: Brain potentials reflect semantic incongruity. *Science, 207*(4427), 203–205.
11. Davis, M. H., & Gaskell, M. G. (2009). A complementary systems account of word learning: Neural and behavioural evidence. *Philosophical Transactions of the Royal Society B, 364*(1536), 3773–3800.
12. Dumay, N., & Gaskell, M. G. (2007). Sleep-associated changes in the mental representation of spoken words. *Psychological Science, 18*(1), 35–39.
13. Kalyuga, S., Ayres, P., Chandler, P., & Sweller, J. (2003). The expertise reversal effect. *Educational Psychologist, 38*(1), 23–31.
14. Wood, D., Bruner, J. S., & Ross, G. (1976). The role of tutoring in problem solving. *Journal of Child Psychology and Psychiatry, 17*(2), 89–100.
15. Rasch, G. (1960). *Probabilistic models for some intelligence and attainment tests.* Danish Institute for Educational Research.
16. Lemhöfer, K., & Broersma, M. (2012). Introducing LexTALE: A quick and valid Lexical Test for Advanced Learners of English. *Behavior Research Methods, 44*(2), 325–343.
17. Risko, E. F., & Gilbert, S. J. (2016). Cognitive offloading. *Trends in Cognitive Sciences, 20*(9), 676–688.
18. Kosmyna, N., et al. (2025). Your brain on ChatGPT: Accumulation of cognitive debt when using an AI assistant for essay writing task. *arXiv:2506.08872*（预印本）.
19. Adler, M. J., & Van Doren, C. (1972). *How to read a book* (rev. ed.). Simon & Schuster.
