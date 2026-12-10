# 单 Composition 整片渲染（决策 1-A）

render 从"每页一个 Composition、逐段出 mp4、ffmpeg concat 拼接"改为"一个 Composition 内用 `<Sequence>` 编排全部页、一次 `remotion render` 直接出 `output/video.mp4`"，断点续跑退到 TTS 层（`build/plan.json` 记录每页的 `key`），`durationSec` 从 `script.json` 移到 `plan.json`。spec 原本决定"短期保留逐段渲染（断点续跑/单页重渲），--auto 化之前再迁移"，本次提前迁移：逐段渲染要付 N 次 bundle + Chrome 冷启动，并且每段独立取整到整帧、独立编码 AAC、再流拷贝拼接，误差逐段累积；单 Composition 下每页起点落在整帧上、音视频同一次编码，误差不再累积，实测成片漂移 0.01s。它同时是跨页转场的结构前提——独立 mp4 之间没有重叠帧，转场在物理上不可能。

## Considered Options

- **保留逐段渲染，只加 `plan.json` 做续跑**：改动最小，但转场仍然不可能、漂移仍然累积，且 QA 只能继续用 1.5s 的宽容差。否决。
- **plan 作为 sidecar / 快照（与 script 并存、冲突时报错）**：多一份状态要保持一致。否决；plan 每次重算覆盖，是缓存索引也是时间轴。
- **时长继续留在 `script.json`**：render 必须回写 LLM 产物，改稿与改时长的边界模糊。否决。

## Consequences

- 画面改动要整片重渲，**丢掉单页重渲**；续跑只省 TTS。N 页 deck 的单页改稿成本上升。
- QA 容差从 1.5s 收紧到 0.1s：plan 与成片不一致现在只可能是真故障。
- 旧路径（`output/segment-N.mp4`、`segments.txt`、ffmpeg concat）已删除；盘上已有的旧文件不会自动清理。
