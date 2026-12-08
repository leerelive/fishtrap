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

**忘言（Fishtrap）是一个面向 AI 时代的科学阅读 Chrome 扩展。** 模型现在能替你读任何东西。忘言押的是相反的方向：仍然由你来读，只给研究证明有效的那一点帮助，多一分都不给。它在两个尺度上帮你。

- **句子里（英文网页）。** 你照常读论文、新闻、文档和长文，它只在你大概不认识的那几个词旁边标一个小小的中文释义，认识的词旁边什么都没有。一个词你学会了，它的小字就消失。
- **整篇上（中文、英文文章都可以）。** AI 阅读卡片先用一句话告诉你这篇讲了什么，再给出要点、框架，以及哪些段落值得细读——每一条都能跳回原文——让你在花掉一小时之前，先决定读多深。

两者守同一条规则：工具只搭脚手架，读的人是你。它的目标，是一个词一个词地让自己变得多余。

<p align="center"><img src="docs/img/demo.gif" alt="演示：原始页面、加了小字的页面、词卡、标记“我认识”、小字消失，最后是真实文章上的 AI 阅读卡片" width="820"></p>

## 为什么要做它

过去，想知道一篇东西讲了什么，只能去读。现在模型几秒钟就能把任何东西总结出来，最省事的做法是干脆不读了。总结有用；丢掉的是你自己读原文本来会长出来的那些东西——词汇、在脑子里撑住的论证、对“什么值得花时间”的判断。

忘言是对这种滑落的一个回答。它先问读者到底需要什么帮助，答案取自研究，而不是取自模型碰巧能做什么；需要多少就给多少，不多给。最要紧的是两种情形。

### 用第二语言读英文

通常只有三个都不好的选择。

| 常见做法 | 代价 |
|---|---|
| **逐个查词** | 每查一次，你都要离开脑子里正拿着的那句话。查到第五个，整段已经丢了。 |
| **整页翻译** | 内容看懂了，英语一点没练。原文根本没进脑子。 |
| **硬着头皮猜** | 几乎每个词都认识时行得通。低于那个水平，理解会垮，阅读的乐趣也跟着垮。 |

忘言走第四条路：**留在原文里，只拿掉障碍。** *ephemeral* 旁边两个字的小注，只花你零点几秒，句子保持完整，其余每个词都留给你自己读。

### 总结一点就有的时候，读任何东西

总结回答了“它讲了什么”，却悄悄拿走了另一个问题：“我该不该读，读多细？”忘言的阅读卡片是为第二个问题做的。它给出一句话、要点、框架和精读指引——每一条都连着它出自的那个段落，所以卡片是把你送*进*原文，而不是替代原文。中文和英文文章都适用。

## 你会得到什么

**为你选的词，不是为“平均学习者”选的。** 一个学习者模型逐词估计*你*认识它的概率。两分钟的自适应小测验给它一个起点，之后每一次查词、每一次“我认识”都在修正它。两个人读同一页，看到的小字不一样。

<p align="center"><img src="docs/img/notes.png" alt="难词后面带中文小字的页面" width="760"></p>

**这句话里的意思。** 自带的离线词典不联网就能立刻给出释义。如果你填了自己的模型密钥，每条小字还会放回它所在的句子里核对，词典默认义不贴切时就改掉。

**想多看一点时有词卡。** 点任何一个词，可以看发音、全部词典义项、本句义，以及*为什么选了这个词*。按 `a` 是“我认识”，按 `d` 是“以后多提示”。

<p align="center"><img src="docs/img/word-card.png" alt="词卡" width="760"></p>

**阅读卡片：开始读之前，先决定读多深。** 在文章和论文页面右侧有一个小标签，给出四档：一句话、要点、框架、精读。每一条都能跳回它出自的那个段落。

<p align="center"><img src="docs/img/page-card.png" alt="真实文章上的阅读卡片" width="760"><br><sub>图中文章：维基百科“Zhuangzi (book)”，CC BY-SA 4.0。卡片由读者自己配置的模型生成。</sub></p>

**你的生词会跟到中文网页里。** 读中文时，最近查过的几个英文词会出现在对应的中文词旁边，轻轻提醒一下（每页最多三个，同一个词一天一次）。

**从结构上保证隐私。** 没有账号，没有我们的服务器，没有任何统计。你的词、你的校准结果、你的密钥都只在你的浏览器里。配置模型之前不向任何地方发送任何内容；配置之后也只发给你填的那个地址。

另外还有：按需整页翻译、翻译视频已有的字幕、可以对照翻译的独立 PDF 阅读器，以及全部数据的导出、导入和清除。

## 一张图说清这个想法

<p align="center"><img src="docs/img/fade.svg" alt="词变熟了，小字就淡出" width="860"></p>

多数学习工具用“你用了它多少”衡量成功。忘言用“你少用了它多少”来衡量。一个词你已经学会了，它的小字还在，那不是帮助，是噪音。

## 背后的科学

我们从成年人怎么学词的已有研究出发，做了一个与之相符的最小工具。

### 1 · 词汇主要靠阅读一点一点积累

受过教育的成年人认识的词，大多没人教过，是在成千上万次遇见里从上下文中捡来的[[1]](#参考文献)。第二语言里，一篇文章读一遍只能学会一小部分生词：2023 年一项针对“以理解意义为目的的输入”的元分析发现，学习者在即时测验里平均学会目标词的 9–18%，延时测验里 6–17%[[2]](#参考文献)。阅读见效慢，所以*读得多*才重要，能让你读下去的东西也重要[[3]](#参考文献)。

### 2 · 但前提是文章读得下去

理解程度随认识的词的比例陡然变化。经典研究认为，不借助帮助而舒服地阅读，需要认识全文约 98% 的词，95% 是下限[[4]](#参考文献)[[5]](#参考文献)；确切门槛有争论，方向没有。认识 90% 时，每行都有一个生词。

### 3 · 词注是最小的有效干预

一项涵盖 42 个研究（359 个效应量、3,802 名学习者）的元回归发现：带词注阅读比不带学到的词更多，各个水平都如此；母语词注的效果不比目标语言词注差[[6]](#参考文献)。一项经典对比里，旁注带来的附带学习比“可以查词典”更多，主要因为读者很少真的去查[[7]](#参考文献)。一条词注相当于把你对*这篇文章*的词汇覆盖率从 90% 提到 98%，原文一字未动。

### 4 · 在新的句子里再次遇见，才记得住

遇见次数与学会的程度相关（跨研究 r ≈ .34）[[8]](#参考文献)，在不同语境中遇见，也比反复背同一条释义建立的表征更丰富。所以要给真实网页加注，而不是刷单词卡：下一次遇见 *ephemeral*，是在另一篇文章里。

### 5 · 大脑里发生了什么

在信息充足的句子里遇见约三次后，大脑对新词的电反应就和对熟词的分不出来了[[9]](#参考文献)；这个反应即 N400，标志着词义融进句子有多顺利[[10]](#参考文献)。但新痕迹很脆弱：目前的模型描述了两个互补的系统，一是海马支持的快速初学，二是缓慢并入新皮层里的长期词汇，后者有睡眠帮忙[[11]](#参考文献)[[12]](#参考文献)。落到实处：**低成本、快速的第一次接触，然后在几天里多次、有间隔地再遇见。** 词注提供前者，平常的阅读提供后者。

### 6 · 赖着不走的帮助会变成负担

对新手有用的支持，不再需要之后会开始*帮倒忙*，因为多余的信息照样要处理，这叫“专长逆转效应”[[13]](#参考文献)。所以“脚手架”概念最初提出时就强调，能力长了，支持就要撤[[14]](#参考文献)；忘言也因此有一条不让步的规则：**你认识的词，不许显示小字。**

### 7 · 所以工具必须认识你

忘言用的是项目反应理论的思路[[15]](#参考文献)：词有难度，读者有能力，认识一个词的概率是两者之差的逻辑函数。初始估计来自一个“认识 / 不认识”的词汇小测验，混入假词来识别“都说认识”的倾向，这种形式在 LexTALE 等测验里验证过[[16]](#参考文献)。之后，每次查词、每次“我认识”都是新的证据。

### 8 · AI 时代的阅读：三层

模型既然能总结和翻译任何东西，阅读就成了*可选项*，而可选的东西很容易丢。工具在手边，人就会顺手把认知工作交给它[[17]](#参考文献)；也有初步证据提示，整件事都靠模型做，留在人身上的东西会更少[[18]](#参考文献)（小样本预印本，研究的是写作不是阅读；算信号，不算结论）。

我们觉得有用的问题不是“要不要让 AI 替我读”，而是“我想在哪一层要帮助”。

<p align="center"><img src="docs/img/levels.svg" alt="阅读的四档深度" width="860"></p>

- **词这一层。** 只拿掉词汇障碍，别的不动：这就是小字。
- **句这一层。** 一个词有十个义项时，由模型挑出这句话里的那个；它在你的阅读内部帮忙，不替你读。
- **篇这一层。** 艾德勒对“检视阅读”和“分析阅读”的区分[[19]](#参考文献)，对应阅读卡片的四档：值不值得读、主张什么、怎么搭起来的、哪些段落必须自己读。每条都连回原文段落。

每一层都是机器搭脚手架，读者自己读。

### 研究没有说明的

没有任何研究评估过忘言本身。上面的结论说的是词注、附带学习和自适应支持的一般规律；我们没有做过实验来证明用忘言的人学到的词更多。我们*确实*测过的数字，连同它们的局限，写在下一节。

## 它是怎么工作的

<p align="center"><img src="docs/img/pipeline.svg" alt="校准、选词、选义、放手" width="860"></p>

**8.8 万个词的难度值。** 对每个词，我们让语言模型估计“通过四级的中国成年人里有多少人认识它”，共打 12 遍：全词表 3 遍，再把水平相近的词放在一起打 9 遍（和大量生僻词混在一批时，模型对常见词只分得出个大概）。评分再用开放的词频和 CEFR 等级数据做平滑。在一份独立的中国学习者词汇测验数据上，它与实测难度的等级相关系数是 0.76，单看词频只有 0.61。

**读者模型只有两个数。** 你的总体能力，以及你的词汇向技术英语偏多少——整天读机器学习论文的人，早就认识 *gradient* 和 *embedding*，却未必认识 *rudder*。

<p align="center"><img src="docs/img/model.svg" alt="认识一个词的概率与词的难度" width="860"></p>

```
P(你认识 w) = σ( θ − 2·(g_w − ω·t_w) )        给 w 加小字  ⇔  P ≤ 0.55
```

`g_w` 是这个词的通用难度，`t_w` 是它在技术文体里比平常多见多少，`θ` 是你的能力，`ω` 是你的技术偏向；后两个由校准作答和阅读中的行为按最大后验估计。你查过或标记过的词另有一本逐词的账，优先于模型。

**先显示最常见的意思。** 词典的义项不是按常用程度排的（我们用的词典里，*calculus* 的第一义是“结石”）。对 19,530 个词，我们让模型*从词典已有的义项里*选出最常见的那个——只许选，不许写——两遍、选项顺序打乱，只保留两遍一致的答案。

**然后由句子来定。** 配置了模型后，词、它所在的句子和词典候选一起发过去；回答要通过格式、候选编号和原文引用三道校验，才会替换预览。滚动预算让长页面的花费有上限，结果在本机缓存 30 天。

**从不改动网页。** 静态网页上，小字插在词后面；在 React、Vue 这类应用里，小字用 CSS Highlight API 画在单独的图层上，网页自己的文字节点原封不动，复制出来的内容里也不会有中文。

更多细节：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · 数据来源与许可：[DATA-SOURCES.md](DATA-SOURCES.md)。

**我们测了什么，以及局限。** 难度表对比学习者测验数据：等级相关 0.76（741 个留出词）。在一位读者自己的标注上——五段文字共 290 个词，其中 61 个不认识——模型把“不认识”排在“认识”前面的 AUC 是 0.90。这只是一位读者，请把它当作“可行”的证据，不要当作基准。

## 安装

忘言是 Chrome 扩展（Manifest V3），只在 Chrome 上测试过。Edge、Brave 等 Chromium 内核浏览器用的是同一套扩展机制，按同样的步骤应当可以加载，但我们没有验证；Firefox 和 Safari 暂不支持。

**用安装包（不需要任何开发工具）。** 在 [Releases](../../releases) 下载 `fishtrap-x.y.z.zip`，解压；打开 `chrome://extensions`，打开**开发者模式**，点**加载已解压的扩展程序**，选解压出来的文件夹。

**从源码。**

```sh
npm ci
npm run prepare:resources   # 下载并校验词典（约 66 MB），生成索引
```

然后同样方式加载 `extension/` 文件夹。需要 Node.js 22.13 以上和 Python 3。

## 配置模型（可选，三步）

<img src="docs/img/popup.png" alt="弹窗：模型与密钥" width="300" align="right">

不配置模型也有词典小字。想让小字按句子核对、想要阅读卡片，就：

1. 点扩展图标，选平台——DeepSeek、阿里云百炼、硅基流动、智谱、Kimi、OpenRouter、OpenAI，或任何 OpenAI 兼容的地址（包括你自己的 Ollama）。
2. 贴上 API key。每个平台旁边都有去申请 key 的链接。
3. 点**保存并测试**。提示已连通就好了。

模型名已经预填，也可以读取平台的模型列表来选。只填基础地址就行，`/v1/chat/completions` 会自动补上。

配置之后会发送什么：要核对的词和它所在的句子；生成阅读卡片时，是那个网页的正文——只发给你填的地址。用小模型读一天，一般只花几分钱。

<br clear="right">

## 怎么用

| 你做什么 | 它做什么 |
|---|---|
| 照常读 | 你大概不认识的词带一个小字。小字后面有 `?`，表示词典里有多个义项、还没有模型确认是哪一个。 |
| 点带小字的词 | 打开词卡：本句义、全部义项、为什么选它。 |
| 点没有小字的词 | 打开词卡；停留 1.5 秒以上算一次“查过”，这个词和类似的词以后会更早加注。 |
| 在词卡上按 `a`，或双击小字 | “我认识。”这个词的小字在所有页面消失，对你水平的估计也略微上调。一键可撤销。 |
| 在词卡上按 `d` | “以后多提示。” |
| 划选一段文字 | 翻译所选内容。 |
| 鼠标停在文章右侧的小标签上 | 打开阅读卡片。 |

### 几个例子

**一篇本专业之外的论文。** 术语你都懂，通用学术词汇不熟。校准之后忘言学到的正是这一点：*stochastic*、*latent* 不标；*albeit*、*ostensibly*、*commensurate* 标。阅读卡片的“框架”告诉你哪几节该细读。

**早上的新闻。** 政治、经济新闻里有不少课本很少教的词——*filibuster*、*incumbent*、*windfall*。词典先给一个释义；你的模型再根据句子，把 *incumbent* 从“义不容辞的”改成“现任者”。

**一篇长文。** 读了二十分钟，你点了六次“我认识”。这六个词在文章后半段不再出现小字，明天的阅读里也不再出现。

**校准。** 三十个词，认识或不认识，大约两分钟。其中四个不是真词。

<p align="center"><img src="docs/img/calibrate.png" alt="词汇量校准" width="620"></p>

## 隐私

- **配置模型之前，没有任何内容离开你的电脑。** 不配置，就一个请求都不发。
- **密钥不会接触网页。** 它存在扩展自己的存储里，网页脚本读不到，也不会写进导出文件。
- **我们没有服务器。** 没有账号、没有同步、没有统计。请求从你的浏览器直接发到你选的平台。
- **数据可以全部带走。** 在“我的数据”页导出、导入或清除全部设置和学习记录。
- **避开敏感页面。** 阅读卡片不处理内网地址、带密码框的页面、邮箱和支付网站。

## 和其他做法的区别

| | 整页翻译 | 弹出式词典 | 生词高亮 | AI 总结 | **忘言** |
|---|---|---|---|---|---|
| 读的是原文 | 否 | 是 | 是 | 否——读的是总结 | **是** |
| 不必逐词打断 | 是 | 否 | 是 | 是 | **是** |
| 适应*你*的词汇 | 否 | 否 | 固定等级词表 | 否 | **每位读者一个模型，边读边更新** |
| 意思贴合句子 | 有时 | 你自己选 | 很少 | — | **由你自己的模型核对** |
| 学会之后帮助退场 | 否 | — | 很少 | 否 | **这是设计目标** |
| 不需要账号和服务器 | 很少 | 常见 | 很少 | 很少 | **始终如此** |
| 把你送回原文 | 否 | — | — | 很少 | **每一条都连着原文段落** |

## 愿景

“AI 时代的科学阅读”，对我们来说就是一句话：语言模型最有价值的用法，不是替人把书读了，而是让真正的阅读比原本*早一点成为可能*、*瞄得更准*——然后让开。

接下来想做的：

- **更多母语。** 读者模型与语言无关，难度表和释义则不是。以西班牙语、日语、韩语为母语的英语读者，是最自然的下一批。
- **证据。** 认真做一次研究：自适应、会淡出的词注，是否比固定词注更有利于记住。我们宁愿知道，而不是假定。
- **义项级的难度。** *bank* 很简单，“bank the fire”里的 *bank* 不简单。难度应该挂在意思上，而不是拼写上。
- **不止是词。** 连接词、习语和句子结构对读者的阻碍，不比生词小。

如果你教书、研究二语习得，或者只是经常读非母语的东西，我们很想听听你的看法。

## 坦白讲的局限

- 界面目前只有中文；难度表是为母语是中文、水平大致在四级到六级之间的学习者做的。
- 不配置模型时，小字是脱离句子的词典义，多义词可能不贴切。
- 模型的回答和阅读卡片是生成的文字，可能出错。界面始终标明一个意思的来源。
- 每天在用它的人还很少。难免有毛糙的地方，欢迎告诉我们。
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
