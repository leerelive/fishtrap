<p align="center"><img src="docs/img/banner.svg" alt="Fishtrap 忘言 — once you have the meaning, forget the words" width="100%"></p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.es.md">Español</a> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT licence" src="docs/img/badge-code.svg"></a>
  <a href="DATA-SOURCES.md"><img alt="Data: CC BY-SA 4.0 and others" src="docs/img/badge-data.svg"></a>
  <img alt="Chrome Manifest V3" src="docs/img/badge-chrome.svg">
  <img alt="No account, no server, no telemetry" src="docs/img/badge-telemetry.svg">
</p>

> 荃者所以在鱼，得鱼而忘荃……言者所以在意，得意而忘言。
> *The fish trap exists because of the fish; once you have the fish, you can forget the trap. Words exist because of meaning; once you have the meaning, you can forget the words.*
> — Zhuangzi, 4th century BCE

**Fishtrap (忘言) is a Chrome extension for science-based reading in the age of AI.** A model can now read anything for you. Fishtrap makes the opposite bet: you still do the reading, with exactly the help that research shows to work, and no more. It helps at two scales.

- **In the sentence — on English pages.** While you read papers, news, documentation and essays, it puts a small Chinese gloss beside the few words you probably do not know, and nothing beside the ones you do. As you learn a word, its gloss disappears.
- **Across the page — on any article, English or Chinese.** An AI page card tells you in one line what the text says, then its key points, its structure, and which paragraphs deserve a close read — each linked back to the source — so you can decide how deep to go before you spend the hour.

Both follow one rule: the tool supplies the scaffold, you do the reading. Its goal is to become unnecessary, one word at a time.

> **Note:** today the glosses and the interface are in Chinese: Fishtrap was built first for Chinese-speaking readers of English. The reader model itself does not depend on the language, and other gloss languages are welcome as contributions.

<p align="center"><img src="docs/img/demo.gif" alt="Demo: a page, the same page with glosses, a word card, marking a word as known, the gloss gone, then an AI page card on a real article" width="820"></p>

## Why this exists

Reading used to be the only way in. Now a model will summarise anything in seconds, and the easiest thing is to stop reading altogether. The summary is useful; what goes missing is everything you would have built by reading the text yourself — the vocabulary, the argument held in mind, the judgement of what was worth your time.

Fishtrap is an answer to that drift. It asks what help a reader actually needs, takes the answer from research rather than from what a model happens to be able to do, and gives that much and no more. Two cases matter most.

### Reading English as a second language

It usually offers three bad choices.

| What people do | What it costs |
|---|---|
| **Look every word up** | Each lookup takes you out of the sentence you were holding in mind. After the fifth one you have lost the paragraph. |
| **Translate the whole page** | You understand the content and practise nothing. The English never enters your head. |
| **Push through and guess** | Works when you know almost every word. Below that, comprehension collapses and so does the pleasure. |

Fishtrap takes a fourth path: **stay in the original text, and remove only the obstruction.** A two-character gloss beside *ephemeral* costs you a fraction of a second, keeps the sentence intact, and leaves every other word for you to read on your own.

### Reading anything, when a summary is one click away

A summary answers "what does it say?" and quietly removes the question "should I read it, and how closely?" Fishtrap's page cards are built for the second question. They give one line, the key points, the outline and a close-reading guide — and every item links to the paragraph it came from, so the card sends you *into* the text instead of standing in for it. This works on Chinese and English articles alike.

## What you get

**Glosses chosen for you, not for an average learner.** A learner model estimates, word by word, the probability that *you* know it. A two-minute adaptive check gives it a starting point; every lookup and every "I know this" refines it. Two readers on the same page see different glosses.

<p align="center"><img src="docs/img/notes.png" alt="A page with small Chinese glosses after the hard words" width="760"></p>

**The right meaning for this sentence.** A bundled dictionary gives an instant gloss with no network at all. If you add your own model key, each gloss is then checked against the sentence it sits in and corrected when the dictionary's default sense does not fit.

**A word card when you want more.** Click any word for pronunciation, every dictionary sense, the sentence-level reading and *why this word was picked*. Press `a` for "I know this", `d` for "show me this more often".

<p align="center"><img src="docs/img/word-card.png" alt="The word card" width="760"></p>

**Page cards: decide how deeply to read before you start.** On articles and papers a small tab offers four depths — one line, key points, outline, close reading — and every point links back to the paragraph it came from.

<p align="center"><img src="docs/img/page-card.png" alt="A page card on a real article" width="760"><br><sub>Article shown: “Zhuangzi (book)”, Wikipedia, CC BY-SA 4.0. The card was generated by the reader’s own model.</sub></p>

**Your vocabulary follows you into Chinese pages.** When you read in Chinese, a few words you recently looked up appear beside their Chinese equivalents — a light, spaced reminder (at most three per page, once a day per word).

**Private by construction.** No account, no server of ours, no telemetry. Your words, your calibration and your key stay in your browser. Nothing is sent anywhere until you configure a model, and then only to the address you typed.

Also included: whole-page translation on demand, translation of existing video captions, a standalone PDF reader with side-by-side translation, and export / import / erase for all of your data.

## The idea in one picture

<p align="center"><img src="docs/img/fade.svg" alt="The gloss fades as the word becomes familiar" width="860"></p>

Most learning tools measure success by how much you use them. Fishtrap measures it by how much less you need it. A gloss that is still there after you have learned the word is not help; it is noise.

## The science behind it

We built the smallest tool consistent with what is known about how adults acquire words.

### 1 · Vocabulary grows mostly through reading, a little at a time

Most words an educated adult knows were picked up from context over thousands of encounters, not taught [[1]](#references). In a second language, one pass through a text teaches only a small share of its unknown words: a 2023 meta-analysis of incidental learning from meaning-focused input found average gains of 9–18% of target words on immediate tests and 6–17% on delayed ones [[2]](#references). Reading works slowly, so *volume* matters, as does anything that keeps you reading [[3]](#references).

### 2 · But only if the text is readable

Comprehension depends steeply on the share of words you know. Classic studies put comfortable unassisted reading at about 98% of running words, with 95% as a floor [[4]](#references)[[5]](#references); the exact threshold is debated, the direction is not. At 90%, every line holds an unknown word.

### 3 · A gloss is the smallest intervention that works

A meta-regression of 42 studies (359 effect sizes, 3,802 learners) found that reading with glosses leads to more vocabulary learning than reading without, across proficiency levels, and that first-language glosses are at least as effective as target-language ones [[6]](#references). In a classic comparison, marginal glosses produced more incidental learning than dictionary access, largely because readers seldom look words up [[7]](#references). A gloss effectively raises your coverage of *this* text from 90% to 98% without changing a word.

### 4 · Meeting a word again in new sentences makes it stick

The number of encounters correlates with learning (r ≈ .34 across studies) [[8]](#references), and varied contexts build a richer representation than one repeated definition. Hence glossing the live web rather than drilling a deck: the next *ephemeral* arrives in a different article.

### 5 · What happens in the brain

After about three exposures in informative sentences, the brain's electrical response to a novel word becomes indistinguishable from that to a known one [[9]](#references); this response, the N400, indexes how easily a word's meaning is integrated into a sentence [[10]](#references). But a fresh trace is fragile: current models describe two complementary systems, rapid initial learning supported by the hippocampus and slow integration into long-term neocortical vocabulary, helped by sleep [[11]](#references)[[12]](#references). In practice: **quick, low-cost first contact, then many spaced re-encounters over days.** A gloss supplies the first; ordinary reading the second.

### 6 · Help that outstays its welcome becomes a cost

Support that helps a novice starts to *hurt* once it is no longer needed, because redundant information still has to be processed: the expertise-reversal effect [[13]](#references). This is why the original account of scaffolding insists that support be withdrawn as competence grows [[14]](#references), and why Fishtrap has one fixed rule: **a gloss for a word you know must not be shown.**

### 7 · So the tool has to know you

Fishtrap uses the logic of item response theory [[15]](#references): each word has a difficulty, each reader an ability, and the probability of knowing a word is a logistic function of the difference. The first estimate comes from a yes/no vocabulary check with pseudowords mixed in to catch over-claiming, a format validated in tests such as LexTALE [[16]](#references). After that, every lookup and every "I know this" is further evidence.

### 8 · Reading in the age of AI: three layers

Now that a model can summarise or translate anything, reading is *optional*, and what is optional is easily lost. People readily offload cognitive work to tools at hand [[17]](#references), and early evidence suggests that leaning on a model for a whole task can leave less behind in the person [[18]](#references) (a small preprint about writing, not reading: a signal, not a verdict).

We think the useful question is not "should AI read for me?" but "at which layer do I want help?"

<p align="center"><img src="docs/img/levels.svg" alt="Four depths of reading" width="860"></p>

- **The word layer.** Remove the lexical obstruction and nothing else: the gloss.
- **The sentence layer.** When a word has ten senses, a model picks the one this sentence means, working inside your reading instead of replacing it.
- **The document layer.** Adler's distinction between inspectional and analytical reading [[19]](#references) maps onto the four depths of a page card: is it worth reading, what does it claim, how is it built, which paragraphs must I read myself. Each point links back to its source paragraph.

At every layer the machine supplies the scaffold and the reader does the reading.

### What the research does not show

No study has evaluated Fishtrap itself. The claims above are about glossing, incidental learning and adaptive support in general; we have not run a trial showing that Fishtrap users learn more words. What we *have* measured is reported in the next section, with its limits.

## How it works

<p align="center"><img src="docs/img/pipeline.svg" alt="Calibrate, choose words, choose the meaning, let go" width="860"></p>

**A difficulty value for 88,000 words.** For each word we asked a language model to estimate what share of Chinese adults who passed CET-4 would know it, in twelve passes: three over the whole vocabulary, then nine in which words of similar level are rated together (mixed with rare words, a model can only rank common words coarsely). The ratings are smoothed with open frequency and CEFR data. On an independent test set of Chinese learners' vocabulary knowledge, the result correlates 0.76 with measured difficulty, against 0.61 for word frequency alone.

**A reader model with two numbers.** Your general ability, and how far your vocabulary leans towards technical English — someone who reads machine-learning papers all day knows *gradient* and *embedding* long before *rudder*.

<p align="center"><img src="docs/img/model.svg" alt="Probability of knowing a word against its difficulty" width="860"></p>

```
P(you know w) = σ( θ − 2·(g_w − ω·t_w) )        gloss w  ⇔  P ≤ 0.55
```

`g_w` is the word's general difficulty, `t_w` how much more common it is in technical writing, `θ` your ability and `ω` your technical lean, both estimated by maximum a posteriori from your calibration answers and your behaviour while reading. A per-word ledger overrides the model for anything you have looked up or marked.

**The most common sense first.** Dictionaries do not list senses by frequency (*calculus* → "kidney stone" comes first in ours). For 19,530 words we had a model choose the most common sense *from the dictionary's own list* — never write one — in two passes with shuffled options, keeping only agreeing answers.

**Then the sentence decides.** With a model configured, the word, its sentence and the dictionary candidates are sent together; the answer must pass format, candidate and source-quote checks before it replaces the preview. A rolling budget keeps cost bounded on long pages, and results are cached locally for 30 days.

**It never edits the page.** On static pages the gloss is inserted after the word; on React, Vue and similar apps it is drawn in a separate layer with the CSS Highlight API, so the page's own text nodes are untouched and copy-paste never contains Chinese.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · data sources and licences: [DATA-SOURCES.md](DATA-SOURCES.md).

**What we measured, and its limits.** Difficulty table vs. learner test data: Spearman 0.76 (741 held-out words). On one reader's own labels — 290 words across five passages, 61 unknown — the model ranks unknown above known words with AUC 0.90. That is one reader; treat it as an existence proof, not a benchmark.

## Install

Fishtrap is a Chrome extension (Manifest V3) and is tested on Chrome only. Edge, Brave and other Chromium-based browsers use the same extension system and should load it the same way, but we have not verified them; Firefox and Safari are not supported yet.

**From a release (no build tools).** Download `fishtrap-x.y.z.zip` from [Releases](../../releases), unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the unzipped folder.

**From source.**

```sh
npm ci
npm run prepare:resources   # downloads and verifies the dictionary (~66 MB), builds the indexes
```

Then load the `extension/` folder the same way. Needs Node.js 22.13+ and Python 3.

## Set up a model (optional, three steps)

<img src="docs/img/popup.png" alt="The popup: model and key" width="300" align="right">

Without a model you already get dictionary glosses. To have them checked against each sentence, and to get page cards:

1. Click the extension icon and pick a platform — DeepSeek, Alibaba Bailian, SiliconFlow, Zhipu, Moonshot, OpenRouter, OpenAI, or any OpenAI-compatible address (including your own Ollama).
2. Paste your API key. There is a link to where each platform issues keys.
3. Press **保存并测试** (save and test). When it reports that it is connected, you are done.

The model name is prefilled; you can also load the platform's model list and choose. A base address is enough — `/v1/chat/completions` is completed for you.

What is sent once you do this: the word to check with its surrounding sentence, and, for page cards, the text of that page — only to the address you entered. Typical cost for a day of reading is a few cents on a small model.

<br clear="right">

## Using it

| You do | It does |
|---|---|
| Just read | Words you probably do not know carry a small gloss. A trailing `?` means the dictionary had several senses and no model has confirmed one yet. |
| Click a glossed word | Opens its card: sentence-level meaning, all senses, why it was picked. |
| Click a word with no gloss | Opens its card and, if you stay 1.5 s, counts as a lookup: that word and others like it get glossed sooner. |
| Press `a` on a card, or double-click a gloss | "I know this." The gloss is removed everywhere, and the estimate of your level moves up a little. Undo is one click. |
| Press `d` on a card | "Show me this more often." |
| Select a passage | Translates the selection. |
| Hover the tab at the right edge of an article | Opens the page card. |

### Examples

**A paper in your own field.** You know the terms of art, not the general academic vocabulary. After calibration Fishtrap learns exactly that: *stochastic* and *latent* are left alone; *albeit*, *ostensibly* and *commensurate* get glosses. The page card's outline tells you which sections to read closely.

**The morning news.** Politics and economics bring words textbooks rarely teach — *filibuster*, *incumbent*, *windfall*. The dictionary gives a first gloss instantly; your model corrects *incumbent* from "obligatory" to "current office-holder" because of the sentence it is in.

**A long essay.** Twenty minutes in, you have clicked "I know this" on six words. They are gone from the rest of the essay, and from tomorrow's reading too.

**Calibration.** Thirty words, yes or no, about two minutes. Four of them are not real words.

<p align="center"><img src="docs/img/calibrate.png" alt="The vocabulary check" width="620"></p>

## Privacy

- **Nothing leaves your machine until you configure a model.** Without one, no request is made at all.
- **Your key never touches a web page.** It lives in the extension's own storage, which page scripts cannot read, and is never written to exports.
- **We run no server.** There is no account, no sync, no analytics. Requests go straight from your browser to the provider you chose.
- **You can leave with everything.** Export, import or erase all settings and learning records from the "my data" page.
- **Not on sensitive pages.** Page cards skip private addresses, pages with password fields, and mail and payment sites.

## How it differs

| | Full-page translators | Pop-up dictionaries | Word highlighters | AI summarisers | **Fishtrap** |
|---|---|---|---|---|---|
| You read the original text | No | Yes | Yes | No — you read the summary | **Yes** |
| No interruption per word | Yes | No | Yes | Yes | **Yes** |
| Adapts to what *you* know | No | No | Fixed level lists | No | **Per-reader model, updated as you read** |
| Meaning fits the sentence | Sometimes | You choose | Rarely | — | **Checked by your own model** |
| Help recedes as you learn | No | — | Rarely | No | **By design** |
| Works with no account or server | Rarely | Often | Rarely | Rarely | **Always** |
| Sends you back into the text | No | — | — | Rarely | **Every point links to its paragraph** |

## Vision

Science-based reading for the age of AI means one thing to us: the most valuable use of a language model is not to do the reading for people, but to make real reading *possible* a little earlier and *better aimed* than it otherwise would be — and then to get out of the way.

Where this goes next:

- **More first languages.** The reader model is language-independent; the difficulty table and glosses are not. Spanish, Japanese and Korean readers of English are the obvious next tables.
- **Evidence.** A proper study of whether adaptive, fading glosses improve retention over static ones. We would rather know than assume.
- **Sense-level difficulty.** *Bank* is easy; *bank* as in "bank the fire" is not. Difficulty should attach to meanings, not spellings.
- **Reading, not just words.** Connectives, idioms and sentence structure obstruct readers as much as vocabulary does.

If you teach, study second-language acquisition, or simply read a lot in a language that is not your own, we would like to hear what you see.

## Roadmap (TODO)

Planned but not done yet, roughly in priority order.

- [ ] **Text inside images.** English in screenshots, charts, posters and memes is out of reach today. Plan: recognise the text locally, gloss the words *you* are likely to miss, offer a full translation, and let you flip back to the original image.
- [ ] **Papers.** Dedicated handling for arXiv HTML and PDF papers: reading cards per section (abstract, method, experiments, conclusion), terms explained once on first use, and figures, equations and citations that link back to where they are.
- [ ] **X (Twitter) articles and threads.** Treat a whole thread as one piece of writing: find the actual text, drop the interface noise, give a one-line summary and key points, and gloss words at your level as usual.
- [ ] **Zhihu articles and answers.** Reading cards for Chinese pages too: structure and close-reading pointers for an article; on a question page, a summary of each answer side by side so you can compare views; plus review of English words you looked up recently.
- [ ] **Per-site understanding.** All of the above is one idea: a thin adapter for each site you read often that knows where the text is and how it is structured, so understanding, translation and reading cards fit that kind of content. More sites (Medium, Substack, WeChat articles, Reddit) as people ask.

Tell us in an issue which one you want first, or which site you would like supported.

## Honest limitations

- The interface is in Chinese only, and the difficulty table is built for Chinese-speaking learners between roughly CET-4 and CET-6.
- Without a model, glosses are dictionary senses out of context; polysemous words can be off.
- Model answers and page cards are generated text and can be wrong. The interface always says where a meaning came from.
- It has been used daily by a very small number of people. Expect rough edges, and please report them.
- No scanned PDFs, no captions for videos that have none.

## Development

```sh
npm test                 # every offline test: mock model, isolated Chromium, no network, no key
npm run lint
npm run package          # builds dist/fishtrap-x.y.z.zip
```

[CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md) (Chinese).

## Licence

Code: [MIT](LICENSE). The bundled dictionary (ECDICT, MIT) and the derived word-level data (CC BY-SA 4.0; CEFR-J under its own terms) keep the terms of their sources; credits and details are in [DATA-SOURCES.md](DATA-SOURCES.md).

## References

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
18. Kosmyna, N., et al. (2025). Your brain on ChatGPT: Accumulation of cognitive debt when using an AI assistant for essay writing task. *arXiv:2506.08872* (preprint).
19. Adler, M. J., & Van Doren, C. (1972). *How to read a book* (rev. ed.). Simon & Schuster.
