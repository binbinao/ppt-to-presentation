# QA 与音色参考

配套 `SKILL.md` 的参考文件：两层 QA 的判据与阈值、edge-tts 多音字/断句的能力边界、按 deck 底色选音色的规则，以及已踩过的坑（>9 页页图、WSS 重试、字幕、拼图）。SKILL.md 讲"怎么做"，这里讲"为什么这么定、边界在哪、坏了怎么查"。

文中的阈值与规则都对应可查的源码（给了文件与函数名），改代码时一并改这里。

## 0. 三条诚实边界（先读）

1. **静态分析只给信号，语义判断是 LLM 的活。** `src/review/narration.ts` 能数出超长句、多音字风险词、英文串，但判断不了"通顺不通顺""这段有没有编造"。所以 `build/script-qa.md` 末尾附了 6 项 **LLM 自审清单**，必须逐项确认后才能 render。
2. **edge-tts 无法做音素级多音字控制。** CLI 把文本 XML-escape 进 `<speak>`，SSML / `<phoneme>` 标签会被字面朗读。可行手段只有"检测 → 改写 → 试听"。
3. **客观 PASS ≠ 主观合格。** `bun run qa` 退出码 0 只说明数值指标在阈值内；页面观感、读音对错、节奏必须靠看拼图 + 试听。交付说明里如实写，不写"全部通过"。

## 1. 第一层：文字稿 review（`bun run review`）

### 1.1 硬门（exit 1，阻断 render）

| 门 | 判据 | 源码 |
|---|---|---|
| schema | `ScriptSchema`：deck 字段非空、`deck.slideCount === segments.length`、每段 narration 非空且非纯空白 | `src/schema.ts` |
| 页↔稿对齐 | `segments[].slide` 必须覆盖 1..slideCount，无重复无缺页（按字段对齐，不按数组顺序） | `src/draft/align.ts` |
| 空段 | `narration.trim().length === 0` | `src/review/index.ts` |
| 段间衔接 | 除首页外，每段段首 24 字内必须有承接词 | `src/review/transitions.ts` |
| deck 指纹 | `build/deck-fingerprint.txt` 与 `outline.deck.fingerprint` 不符（文件不存在则跳过；outline 无指纹则放行） | `src/parse/fingerprint.ts` |
| 上轮审稿遗留 | `build/review-notes.json` 里未 `resolved` 的 `blocker`/`major`；文件读不懂（坏 JSON / 坏 severity）同样阻断 | `src/review/notes.ts` |

- `nit` 级问题只打印 `[note]` 告警，**硬门失败时也会打印**，不会被问题清单淹没。
- `build/review-notes.json` 没有脚本写，由 agent 按 SKILL.md 步骤 3 手写；读侧的门是硬的。
- **硬门不过时不写 `build/script-qa.md`** —— 报告在过门之后才生成。

### 1.2 信号（只进报告，不阻断）

`analyzeNarration(slide, text)`（`src/review/narration.ts`）逐页产出：

| 信号 | 判据 | 写稿时怎么办 |
|---|---|---|
| `long-sentence` | 按 `[，。！？；：、,.!?;:\n]` 切分后，最长无标点片段 **> 34 字**（`LONG_CLAUSE_THRESHOLD`） | 补逗号/句号断开 |
| `no-final-punct` | 去掉首尾空白后不以 `。！？!?` 结尾 | 补句末标点，否则朗读收尾悬空 |
| `awkward-punct` | 出现连续两个以上 `，`/`,` 或 `。！？!?` | 删掉多余标点 |
| `polyphone` | 命中 13 组多音字风险词（见 §2.2） | 改写规避，或标记后试听 |
| `latin` | 去重后的 `[A-Za-z][A-Za-z0-9.\-]*` 串 | 尽量中文化；保留的确保是常见读音 |

- **裸数字不是 issue。** `\d[\d.,]*%?` 只被收集进 `numbers`、计入报告的"数字 N 个"，不出现在逐页"主要信号"里（`bare-number` 这个类型声明了但没有代码发出它）。报告里的数字个数是内容符合性复核的抓手，不是告警。
- 这些信号**都不影响退出码**。报告里有超长句、英文串、多音字，review 照样 exit 0 —— 改不改由 agent 判断。

### 1.3 段间衔接是弱校验

- 窗口 = 段首 24 字，必须包含承接词表里的一个词（`所以`/`但是`/`还有`/`更`/`而`/`因为`/`如果`/`回到`/`接下来`/`先说`…）。
- 段首命中禁用式（`另外`/`此外`/`再者`/`下一…`/`secondly`，或 `第 N 个方向/点/方面…`）时，即使窗口里另有承接词也判为硬起。
- 它只能证明"写稿时回头接了上一页"，证明不了逻辑真的接上。论证关系仍须逐段通读。
- 这道门曾经只是告警，后来改成硬门：逐页硬起读起来像清单，单页质量再好也救不了。

### 1.4 产物

`build/script-qa.md`：逐页统计表（字数/句数/最长无标点/主要信号）、多音字清单、段间衔接表、6 项 LLM 自审清单（通顺性 / 文字悦听 / 多音字 / 内容符合性 / 段间衔接 / 音色匹配）。

## 2. 多音字与断句

### 2.1 为什么不能直接注音

edge-tts CLI 把文本 XML-escape 后包进 `<speak><prosody>`，SSML 与 `<phoneme>` 标签会被**字面朗读**。没有 `<phoneme>` 这条路——写了只会被念成标签本身。

### 2.2 风险词表（`POLYPHONE_RISKS`，13 组）

| 字 | 两种读音 | 检测的词 |
|---|---|---|
| 行 | háng / xíng | 行业、银行、行长、行列 |
| 重 | chóng / zhòng | 重复、重来、重叠、重新 |
| 长 | cháng / zhǎng | 长大、长程、长文、长短、增长 |
| 率 | lǜ / shuài | 幻觉率、效率、概率、命中率、比率 |
| 差 | chā / chà / cī | 差距、差不多、偏差、误差 |
| 降 | jiàng / xiáng | 降至、降低、下降、投降 |
| 只 | zhī / zhǐ | 只学、只有、只是 |
| 都 | dōu / dū | 都在、都是、全都 |
| 干 | gàn / gān | 干活、干部、干净 |
| 模 | mó / mú | 模型、模式、模拟、模样 |
| 调 | diào / tiáo | 调度、调整、调研、空调 |
| 还 | hái / huán | 还有、还原、归还 |
| 为 | wèi / wéi | 为了、认为、作为、为难 |

神经语音多数能按上下文读对；这张表列的是"技术稿 + 数字/专名"上下文里偶发误读的组合，**命中不等于读错**。

### 2.3 可行链路

1. **检测**：`bun run review` 把命中的词连同读音提示写进 `build/script-qa.md`。
2. **改写规避**（首选）：行业→产业、重新→再次、长程→长距离（谨慎）、幻觉率→幻觉比例。
3. **保留并标记**：确实要保留的词留在报告里，成片后试听确认。
4. **试听**：抽查风险词、数字、英文专名。

曾用 `faster_whisper` tiny 模型试过：对专名/数字误识严重（「混元Hy4」→「同學會員還四」），只配做粗检，**不接硬门**。

### 2.4 断句

- 写稿目标每句 ≤ 25 字；机器阈值是"无标点片段 > 34 字"（`LONG_CLAUSE_THRESHOLD`）。
- 实测中文语速 ≈ 4.5 字/秒。`sanityCheckDuration`（`src/render/tts.ts`）用它反查 TTS 产物：字数 ≥ 20 时，实际时长 < 预期 × 0.6 判"可能被截断"，> 预期 × 2 判"检查旁白内容"。只告警，不失败。

## 3. 音色：按 deck 底色选

### 3.1 优先级（`selectVoice`，`src/render/voice.ts`）

```
PPT2VID_VOICE（在 5 个目录音色内才生效） > moodOverride > deck 底色 > 标题/正文关键词
```

### 3.2 底色采样（`sampleDeckPalette`，`src/render/palette.ts`）

- 取页图索引 `[0, 2, 8, 11]`（第 1、3、9、12 页：封面 + 章节页）最多 4 张，至少会采到第 1 页。内容页多为白底，会稀释企业蓝，所以不采。
- `ffmpeg -v error -i <png> -vf scale=1:1 -f rawvideo -pix_fmt rgb24 -` 取前 3 字节求平均。
- `classifyPalette`：`cool = b > r + 20 && b >= g`；`dark = (r + g + b) / 3 < 150`。
- `moodFromPalette`：**冷色且深调 → technical**；否则不判，落到关键词。

### 3.3 关键词兜底（`inferDeckMood`）

- 标题 + 首段旁白里命中 20 个技术词（技术/发布/基准/模型/架构/参数/评测/调研/报告/方案/研发/工程/算法/部署/安全/审计/生产力/产品/平台/数据）**≥ 2 个** → technical。
- 命中 `营销|活动|趣味|卡通|故事|轻松|漫画|儿童` → lively。
- 都不命中 → general。

### 3.4 映射与覆盖

| mood | 音色 | 气质 |
|---|---|---|
| technical | `zh-CN-YunyangNeural` | 男，News，沉稳专业 |
| lively | `zh-CN-YunxiNeural` | 男，明快 |
| general | `zh-CN-XiaoxiaoNeural` | 女，温暖 |

- 目录里另有 `zh-CN-YunjianNeural`（男，激情）、`zh-CN-XiaoyiNeural`（女，轻快），只有 `PPT2VID_VOICE` 能选到。
- **不在目录里的音色会被静默忽略**：`PPT2VID_VOICE` 只在取值属于这 5 个之一时生效。写错或写了目录外的音色（如 `Yunxia`、方言）不会报错，而是悄悄回到自动选择。
- 选择理由打印在 render 的 `[tts] voice=… — …`，并写进 `build/script-qa.md`。底色是客观依据，不合适就用 `PPT2VID_VOICE` 覆盖。
- `resolveVoice` 靠读 `build/outline.json` 采样底色；outline 缺失或不可读时退回关键词线索。

### 3.5 写稿语气跟着音色走

技术类用克制、笃定、播报式陈述；不用"啦/哦/超赞"等轻快口语。

## 4. 第二层：成片 qa（`bun run qa`）

### 4.1 硬门（exit 1）

- `build/plan.json` 不存在 → 尚未 render。
- `plan.segments.length !== plan.slideCount` → render 中断（plan 是逐段重写的前缀，可能只含前几页）。
- **成片过期**（`stalenessProblems`，`src/qa/timeline.ts`）：`scriptHash` 与当前 `build/script.json` 不符；或 deck 指纹不符——**任一侧缺指纹也算不符**，只有两侧都没有才放行。

硬门先于任何 ffprobe/ffmpeg 调用。

过期判定比对的是 **plan 与磁盘上的 script/outline**，不直接核对成片文件（不看 mtime，也不数帧）。成片与 plan 的绑定只靠下面 0.1s 的时长漂移间接保证：一份总时长恰好相同的旧成片能通过这道门。

### 4.2 客观检查（写进报告，不改退出码）

| 检查 | 判据 | 阈值 |
|---|---|---|
| 时长漂移 | 成片时长 vs `plan.totalFrames / plan.fps` | `AV_TOLERANCE_SEC = 0.1`（比较带 `1e-9` 浮点余量） |
| 音轨 | 无音频流 / 音视频时长差 | 同上 0.1s |
| 抽帧 | 每页时间窗中点 `ffmpeg -y -ss <mid> -i output/video.mp4 -frames:v 1` | exit ≠ 0 记问题 |
| 黑帧 | `ffprobe -f lavfi -i movie=<jpg>,signalstats` 取 `YAVG` | `YAVG < 12`；signalstats 不可用时静默跳过 |
| 字幕（仅 `plan.subtitles` 为真） | 重复 / 超长 / 空 | 去重后种类数 < 页数；单条 > 28 字；`subtitle === ""` |
| 拼图 | `contactSheetFilter` 生成的滤镜图 | ffmpeg exit ≠ 0 |

- 字幕三项**只在烧字幕时查**；`plan.subtitles=false` 时跳过，报告注明"已按用户要求关闭"。
- 报告结论写 PASS 或"需复核 N 项"，但退出码只看硬门。**退出码 0 不等于通过**，必须读 `build/video-qa.md` 的「结论」节。

### 4.3 为什么容差是 0.1s

单 Composition 一次编码：画面、音频、时间轴出自同一次 encode，不存在逐段取整（21–33ms）与 AAC priming 漂移的累积，0.1s 以外就是真故障（掉了一段音频、文件被截断）。逐段渲染 + ffmpeg concat 时代容差是 1.5s。2 页样例实测：漂移 0.01s、音轨差 0.00s。

`tailPadSec`（默认 0.4s，`PPT2VID_TAIL_PAD` 可调，0 关闭）是页间停顿，**不是同步补丁**：每页 `frames = ceil(durationSec × fps − 1e-9) + round(tailPadSec × fps)`，末页同样留。

### 4.4 产物与 agent 必做

- `build/video-qa.md` — 音画同步 + 观览合适性 + 逐页时间轴/字幕表 + 结论。
- `build/qa-contact-sheet.jpg` — 每页中点抽帧，480×270 瓦片、每行 4 张。
- `build/qa-frames/fNN.jpg` — 单页帧。
- agent 必做：读报告 → **用 vision 打开拼图逐页目视** → 有条件时试听 → 主观项如实写进交付说明。
- 字幕唯一性是按 plan 的预测值，不是从成片 OCR；页面观感与读音对错数值判不了。

## 5. 字幕

- 取自**该页旁白首句**（`subtitleFromNarration`，`src/render/subtitle.ts`）：先按 `[。！？!?\n]` 取首句，再按 `[，,；;]` 取首分句，超过 26 字截断加 `…`。render 与 qa 共用同一个纯函数。
- **不用 `slide.title`**：企业模板常把公司名放在每页第一个形状里，16 页会全一样。
- 坑：旁白以逗号/分号开头时首分句为空 → 字幕为空 → 该页不画字幕条（`Root.tsx` 里 `subtitles && segment.subtitle`），而 qa 在烧字幕时会报"N 页字幕为空"。写稿别用逗号开头。
- 开关：`PPT2VID_SUBTITLES !== "0"` 才开字幕 —— **不传就烧**。render 时读一次并写进 `plan.subtitles`，qa 读 plan 而不是环境变量，所以换环境重跑 qa 不会改变结论。本 skill 的标准交付形态是 `PPT2VID_SUBTITLES=0`（干净页图）。

## 6. 踩坑清单

### 6.1 >9 页页图错乱（`src/parse/slides.ts`）

- pdftoppm 对多页输出不补零的 `slide-1.png … slide-16.png`；按字符串排序会变成 `1,10,11,…,16,2,3,…`。
- 更隐蔽的是"源和目标同目录改名"：边改名边把还没轮到的源文件踩掉，最后只剩 9 张错乱图。
- 现在的做法：全部 `rename` 进临时子目录 `.raw/` → 按文件名里的数字自然数序排序 → 逐个改回 `slide-N.png` → 删 `.raw/`。
- parse 前先 `rm -rf build/slides` 清上一轮残留。
- parse 还会断言"提取的页数 == 渲染出的图数"：LibreOffice 会跳过隐藏页，不等就说明页图与文字错位，直接失败。

### 6.2 edge-tts WSS 断连留 0 字节（`src/render/tts.ts`）

- WSS 流中途掉线会留一个 **0 字节 mp3**，ffprobe 读不到时长就抛错；只看子进程退出码会误判成功。
- `synthesizeSegment`：最多 4 次，每次以 `probeDurationSec(out) > 0` 为通过条件，退避 `800 × i` ms，全失败才抛带上下文的 Error。
- 续跑靠 `build/plan.json`：每页 `key = sha256(JSON.stringify([voice, narration]))` 前 16 位；plan 里同页 key 相同**且** mp3 存在、非空、时长为正才复用。plan 每合成一段就原子重写（`.tmp` + rename），所以中断后的部分 plan 是合法的，重跑只补没合成的页。`--force` 全部重合成。
- 画面改动（页图、字幕、页间停顿）要整片重渲——单 Composition 架构下没有单页重渲。
- edge-tts 需 ≥ 7.3.1，旧版被 Sec-MS-GEC 校验拒 403。

### 6.3 拼图（`src/qa/contact-sheet.ts`）

- 页码标签用 `drawbox` 画 7 段数码（`P1`、`P2`…），**不用 `drawtext`**：后者要 freetype/fontconfig，Homebrew 默认 bottle 等很多构建都没有，整张拼图会失败。
- 末行不满 4 张时用独立的 `color=c=black` 补位：一个 filter label 不能被消费两次。
- 单行拼图走 `null` 直通：`vstack` 至少要 2 个输入，`vstack=inputs=1` 会报 `Value 1.000000 for parameter 'inputs' out of range`。
- 输出单图加 `-update 1`。
- 用 `Bun.spawn(argv[])` 传数组，不用 `Bun.$` 拼字符串。

### 6.4 `Bun.$` 插值：字符串是一个参数，数组才是多个

``Bun.$`cmd ${flags}` `` 里 `flags` 是空格拼接的字符串时，会作为**一个** argv 传给子进程；是字符串数组时才拆成多个。render 的 remotion flags 曾因此被整串当成一个畸形参数。拼多参数一律传数组。

### 6.5 其它

- `--props=build/plan.json`：CLI 发现值指向存在的文件就按 JSON 读，**文件整个对象成为 input props**（不是 `{plan: …}`）。组合体里 `getInputProps()` 拿到的就是 plan 本身，`validatePlan` 再校验一次时间轴不变式。
- `bunx remotion studio` 预览也要带 `--props=build/plan.json`，否则报 `render: missing input props`。
- 本机约定：`--rspack` 必开、无 `remotion.config.ts`、`--browser-executable` 指向系统 Chrome（或 `REMOTION_BROWSER`）。
