# Repository Guidelines

> 状态：五步流水线已实现并通过单测；端到端冒烟见文末"验证状态"。

## Project Overview

ppt-to-presentation：把一份 PPT（.pptx）自动转换成带旁白的介绍视频的 superpowers 风格技能。五步流水线：

1. **parse** — 解读 PPT：提取逐页标题/正文/备注 + 高保真页面图，产出 `build/outline.json`
2. **draft** — agent 在对话中按页写旁白，产出 `build/script.json`（页↔稿映射）；CLI 做 schema + 对齐校验
3. **review** — 审稿门：agent 自审（通顺/合理/逻辑/一致/匹配）+ `bun run review` 硬门（退出码非 0 禁止渲染）
4. **render** — edge-tts 逐段合成旁白并回填时长，Remotion 渲染逐页画面，ffmpeg 拼接 → `output/video.mp4`
5. **qa** — 成片客观检查（音画同步/音轨覆盖/抽帧/字幕/黑屏）→ `build/video-qa.md` + `build/qa-contact-sheet.jpg`

## Architecture & Data Flow

```mermaid
flowchart LR
    A[deck.pptx] --> B[bun run parse]
    B --> C[build/outline.json<br/>+ build/slides/slide-N.png]
    C --> D[agent 写稿<br/>LLM]
    D --> E[build/script.json]
    E --> F{bun run review<br/>审稿门}
    F -- 非0: 问题清单 --> D
    F -- 0 --> G[bun run render]
    G --> H[edge-tts<br/>build/audio/segment-N.mp3]
    G --> I[Remotion<br/>output/segment-N.mp4]
    H --> I
    I --> J[ffmpeg concat<br/>output/video.mp4]
    J --> K[bun run qa<br/>build/video-qa.md<br/>+ qa-contact-sheet.jpg]
    D -. 自审问题 .-> N[build/review-notes.json]
    N -. 下轮硬门 .-> F
```

- **步骤间只经 JSON 文件耦合**（`build/`），每步可独立重跑；`script.json` 是人可审可手改的枢纽。
- **agent/脚本分工**：写稿与审稿是 LLM 工作（编排见 SKILL.md）；解析、校验、TTS、渲染、客观 QA 是 Bun 脚本。
- **审稿是循环**：review 输出编号问题清单，agent 携清单修订 draft，不整体重来；agent 自审发现的问题落盘到 `build/review-notes.json`，下一轮 review 把未 resolved 的 blocker/major 当硬门拦下。
- **环境开关**：`PPT2VID_SUBTITLES=0`（不烧字幕，标准交付形态）、`PPT2VID_VOICE`（覆盖自动选定的音色）、`REMOTION_BROWSER`（指定 Chrome 路径）。

## Key Directories

```
SKILL.md                                   # 技能入口（当前版）：编排、写作要求、审稿门
.claude/skills/ppt-to-presentation/SKILL.md # 技能注册副本——截至 2026-11-21 落后于根目录版
src/
├── schema.ts        # Zod schema：Outline/Script/ReviewNote + validateOutline/validateScript
├── band.ts          # durationBand/durationBandWarnings：<5s / >90s 告警（draft/review 共用）
├── doctor.ts        # CLI：bun run doctor —— 外部依赖版本/可用性检查
├── parse/
│   ├── pptx.ts      # JSZip + fast-xml-parser 解 pptx XML：sldIdLst 顺序、<a:t> 文本、rels 关联备注
│   ├── slides.ts    # soffice → pdf → pdftoppm 出页图，归一化 slide-N.png
│   ├── fingerprint.ts # deckFingerprint/checkDeckFingerprint：pptx sha256 短哈希，防旧稿配新图
│   └── index.ts     # CLI：bun run parse <deck.pptx>
├── draft/
│   ├── align.ts     # checkAlignment：slide 字段对齐不变式（draft/review 共用）
│   └── index.ts     # CLI：bun run draft [script.json]（schema+对齐+时长 band 告警）
├── review/
│   ├── narration.ts # analyzeNarration/analyzeScript：多音字/英文串/裸数字/断句信号
│   ├── transitions.ts # checkTransitions/transitionProblems：段首承接词硬门
│   ├── notes.ts     # parseReviewNotes/checkReviewNotes：审稿问题落盘与分级拦截（schema 在 src/schema.ts）
│   └── index.ts     # CLI 审稿门：bun run review [script.json]
├── render/
│   ├── tts.ts       # edge-tts 合成（重试/续传/时长 sanity）+ ffprobe 回填 durationSec
│   ├── voice.ts     # 按 deck 底色/题材选音色（VOICE_CATALOG、selectVoice）
│   ├── palette.ts   # sampleDeckPalette：ffmpeg 1x1 平均色采样
│   ├── segments.ts  # sortSegmentsBySlide/buildAudioLookup：按 slide 字段排序与查表
│   ├── subtitle.ts  # subtitleFromNarration：字幕取旁白首句（render 与 qa 共用）
│   ├── remotion/    # index.ts（registerRoot 入口）+ Root.tsx（每页一个 Composition）+ SlideComposition.tsx
│   └── index.ts     # CLI：bun run render → output/video.mp4
└── qa/index.ts      # CLI：bun run qa → build/video-qa.md + build/qa-contact-sheet.jpg
tests/               # bun test：9 套 68 用例（见 Testing & QA）
fixtures/            # sample.pptx（make-fixture.ts 生成）
references/          # linux-setup.md
```

## Development Commands

```bash
bun install                  # 安装依赖
bun run doctor               # 前置：外部 CLI 版本/可用性检查（退出码非0=缺依赖）
bun run parse <deck.pptx>    # 步骤1：build/outline.json + 页图
bun run draft build/script.json   # 步骤2：schema+对齐校验（退出码非0=按清单修订）
bun run review build/script.json  # 步骤3：审稿门（退出码0才可渲染）
bun run render build/script.json  # 步骤4：TTS+Remotion+ffmpeg → output/video.mp4
bun run qa                   # 步骤5：成片 QA → build/video-qa.md + 拼图
bun test                     # 全量测试（68 用例）
bunx tsc --noEmit            # 类型检查（无 npm script，直接跑 tsc）
bunx remotion studio src/render/remotion/index.ts   # 可视化预览（本机须加 --rspack）
```

## Code Conventions & Common Patterns

- **Bun 唯一运行时**，TS strict + `noUncheckedIndexedAccess`；shell 用 `Bun.$`，文件用 `Bun.file`。
- **数据契约**：`src/schema.ts` 单一事实源；slide 页码 1 起始、与 PPT 页码对齐；`durationSec` 只由 render 回填，禁止手填。
- **映射不变式**：`segments[].slide` 必须覆盖 1..slideCount、无重复无缺页——`checkAlignment` 强制，禁止按数组顺序隐式对齐。
- **错误处理**：可预期错误抛带上下文 `Error`（含页码/路径），库层不打日志；CLI 层 catch 后 `console.error` + `process.exit(1)`。
- **CLI 模式**：每个步骤一个 `index.ts`，`process.argv` 取参，退出码即门信号。
- **门与告警分层**：硬门（exit 1）只放"错了就是错了"的项（schema/对齐/空段/段间无承接/deck 指纹/未 resolved 的 blocker·major/`review-notes.json` 损坏）；判断题（时长 band、nit）只 `console.warn`。nit 在硬门失败时也照常打印，免得 agent 只看到一半信息。
- **Remotion props**：`Composition` 用 zod schema（`slidePropsSchema`）+ 推导泛型；页面图/音频经 `staticFile` 解析；入口是 `remotion/index.ts` 而非 `Root.tsx`。

## Important Files

| 文件 | 作用 |
|---|---|
| `SKILL.md` | 技能入口（当前版）：五步编排、写作要求、审稿清单、review-notes 约定 |
| `src/schema.ts` | outline/script/review-note Zod schema（接口契约，单一事实源） |
| `src/parse/pptx.ts` | pptx XML 解析核心（sldIdLst 顺序 + rels 备注关联） |
| `src/draft/align.ts` | 对齐不变式（draft 与 review 共用） |
| `src/review/index.ts` | 审稿门（编号问题清单 + 文字稿 QA 报告） |
| `src/review/notes.ts` | 审稿问题落盘解析与分级拦截（schema 借用 `src/schema.ts`） |
| `src/band.ts` | 时长 band 告警（draft 与 review 共用，放在 src/ 根以免 draft 反向依赖 review） |
| `src/render/tts.ts` | edge-tts + ffprobe 时长回填 |
| `src/render/voice.ts` | 按 deck 底色/题材选音色 |
| `src/qa/index.ts` | 成片 QA（音画同步/抽帧拼图） |
| `src/doctor.ts` | 外部依赖检查 |
| `src/render/remotion/SlideComposition.tsx` | 页面呈现组件（改动效在此） |
| `docs/superpowers/specs/2026-11-11-ppt-to-presentation-design.md` | 设计 spec |
| `docs/superpowers/plans/2026-11-11-ppt-to-presentation.md` | 实施计划 |
| `docs/superpowers/plans/2026-11-17-review-backlog.md` | 评审待办清单（①–⑤ 已落地，⑥ 部分） |

## Runtime/Tooling Preferences

- Bun 1.4+（`bun run` / `bun test` / `bunx`），不混用 npm/yarn lockfile。
- 外部 CLI 依赖（`bun run doctor` 可一键检查；SKILL.md 的环境前置检查用 `which` 手动确认）：`soffice`（LibreOffice）、`pdftoppm`（poppler）、`edge-tts`（pip ≥7.3.1）、`ffmpeg`、Node ≥20.19。Chrome 是可选项——`doctor` 只 WARN 不 FAIL（`src/doctor.ts` 里 `required: false`），缺系统 Chrome 时用 `npx remotion browser ensure`。
- 技能形态遵循 superpowers：spec → plan → TDD 执行。

## Testing & QA

- `bun test`，68 用例 9 套：schema（4）、parse/extractSlides（9）、align 不变式（4）、tts plan（3）、tts 续传与时长 sanity（8）、render 排序/查表（5）、时长 band + deck 指纹（8）、审稿问题落盘（8）、文字稿 QA（多音字/音色/字幕/段间衔接，19）。
- 测试只用纯函数与 fixture pptx；外部 CLI 路径（soffice/pdftoppm/edge-tts/ffmpeg）与 CLI 退出码由端到端冒烟覆盖，不做单测 mock。
- 审稿门退出码语义：`review` 非 0 = 不通过，是 render 的前置条件。

## 验证状态

- 单测：`bun test` 68/68 通过；`bunx tsc --noEmit` 无错误。
- **端到端全链路 ✅**（2026-11-17 实测）：`fixtures/sample.pptx` → parse（页图含内容）→ draft/review 门 → render → `output/video.mp4`（2.1MB，48.7s，1920×1080 h264+aac）。抽帧验证：两页 PPT 内容 + 字幕条正确渲染，音轨全程覆盖。
- ⚠️ 上述端到端之后又落了 2 个提交，**未重跑全链路**：`1c4cd22`（段间衔接硬门）、`26d281e`（`PPT2VID_SUBTITLES=0` 开关）。现有 `build/script.json` 在新硬门下 review 不通过（slide 2 段首无承接词），需修订稿子或重跑样例。
- 审稿落盘（`build/review-notes.json`）与 draft 时长 band 告警：单测覆盖纯函数，CLI 行为已在 `build/` 副本上冒烟（无文件放行 / major 阻断 / nit 告警且硬门失败时也打印 / 坏 severity 与坏 JSON 都进编号清单）。
- 渲染链路最终修（见 git log c433ae4）：composition 只收 `segmentIndex`（Remotion 会把 inputProps 与 defaultProps 同名合并，避免键冲突）、渲染前同步素材到 `public/`（staticFile 基准目录）、ffmpeg concat 加 `-y`（quiet 模式下交互询问会静默失败）。
- 本机环境特有约定（见 README"已知环境注意事项"）：`--rspack` 必开、无 remotion.config.ts、`--browser-executable` 指向系统 Chrome。
