# ppt-to-presentation

把一份 PPT（.pptx）自动转换成带旁白的介绍视频的 superpowers 风格技能。

## 流程（五步）

1. **parse** — 解读 PPT：`bun run parse <deck.pptx>` → `build/outline.json` + `build/slides/slide-N.png`
2. **draft** — agent 写演讲稿逐页匹配 → `build/script.json`；`bun run draft` 校验 schema + 页↔稿对齐
3. **review** — 审稿门：agent 自审 + `bun run review`（退出码 0 才可渲染）
4. **render** — `bun run render`：edge-tts 逐段旁白（按 key 续跑）→ `build/plan.json` → Remotion 单 Composition 一次渲染 → `output/video.mp4`
5. **qa** — `bun run qa`：成片客观检查 → `build/video-qa.md` + `build/qa-contact-sheet.jpg`

前置：`bun run doctor` 检查外部依赖版本/可用性。

## 环境依赖

- Bun 1.4+（运行时）、Node 20.19+/22.12+（Remotion rspack 需要）
- LibreOffice（`soffice`）、poppler（`pdftoppm`）、`edge-tts`、`ffmpeg`
- Chrome for Testing / Google Chrome（Remotion 渲染；`--browser-executable` 可指向系统 Chrome）

## 快速开始

```bash
bun install
bun run parse deck.pptx
# 编辑 build/script.json（每页一段 narration，slide 字段对齐页码）
bun run draft build/script.json && bun run review build/script.json
bun run render build/script.json            # 加 --force 则忽略缓存全部重合成 TTS
bun run qa
```

环境开关：`PPT2VID_SUBTITLES=0`（不烧字幕）、`PPT2VID_VOICE`（覆盖音色）、`PPT2VID_TAIL_PAD`（页间停顿秒数，默认 0.4）、`REMOTION_BROWSER`（Chrome 路径）。

技能入口：`SKILL.md`（仓库根目录为当前版；`.claude/skills/ppt-to-presentation/` 是注册副本，含 `SKILL.md` 与 `references/` 下两份参考，2026-12-11 起与根目录逐字一致）。**改根目录版后要同步副本**，否则技能实际运行时读的是旧版。

## 已知环境注意事项

- **Remotion 必须用 rspack bundler**（CLI 已内置 `--rspack`）：本机 webpack 编译会挂起（progress 卡 ~6%），rspack 2 秒完成。Node ≥20.19 即可满足 rspack 要求。
- **不要创建 `remotion.config.ts`**：Remotion CLI 启动时经 esbuild JS API 加载它，本机 esbuild 服务进程会挂起（已删除，改用 CLI flag）。
- 渲染前自动把 `build/slides`、`build/audio` 同步到 `public/`（Remotion staticFile 的基准目录）。
- `--props=build/plan.json`：plan 文件的**整个 JSON 对象**就是 Remotion 的 input props（CLI 对存在的文件按 JSON 读，不是 `{plan: …}`）。
- 传给 `bunx remotion` 的 flags 在 ``Bun.$`…` `` 里必须是**字符串数组**；`.join(" ")` 的字符串会作为一个 argv 整体传过去，flag 全部失效且不报错。
- 渲染入口是 `src/render/remotion/index.ts`（调用 `registerRoot`），不是 `Root.tsx`。
- 本机 ffmpeg 未带 `drawtext` 滤镜（编译时缺 freetype/fontconfig）。拼图已不依赖它：页码标签改用 `drawbox` 画 7 段数码（`src/qa/contact-sheet.ts`），任何 ffmpeg 都能出图。
- Bun `.quiet()` 的 stdout 在部分版本返回 Buffer 而非 string，`tts.ts` 已做双形态兼容。

## 测试

```bash
bun test   # 124 用例 12 套，明细见 AGENTS.md「Testing & QA」
```

## 结构

详见 `AGENTS.md`（Repository Guidelines）与 `docs/superpowers/specs/2026-11-11-ppt-to-presentation-design.md`。
