# ppt-to-presentation

把一份 PPT 转换成带旁白的介绍视频：解读 PPT → 写讲稿 → 审稿 → 合成 → 成片检查。

## Language

**Outline**:
对一份 PPT 的结构化解读：每页的标题、正文、备注与页面图。
_Avoid_: 解析结果、deck JSON

**Script**:
逐页的讲稿，每段绑定一个页码。是人可审、可手改的产物，只由 agent 写。
_Avoid_: 旁白稿、narration JSON

**Plan**:
render 的产物：每页的音频、帧时间轴与缓存证据。**Script** 不含时长，时长只在 **Plan** 里。
_Avoid_: 渲染计划、manifest

**key**:
**Plan** 里每页的缓存证据，证明某个音频文件是由这段讲稿、这个音色合成的。
_Avoid_: hash、指纹（那是 **deckFingerprint**）

**scriptHash**:
**Script** 内容的摘要（页码与旁白的配对），与段的书写顺序无关。成片是否过期的判据之一。
_Avoid_: 稿子哈希

**deckFingerprint**:
源 PPT 文件的摘要。成片是否过期的另一个判据，防"旧稿配新图"。
_Avoid_: deck hash

**tailPadSec**:
每页旁白结束后的静音时长，即页间停顿。
_Avoid_: 尾部 pad、音频填充

**Sequence**:
把一页放到成片时间轴指定位置并限定时长的容器；每页一个。
_Avoid_: 片段、segment（那是 **Plan** 里的页条目）

**时长 band**:
单页旁白时长的合理区间（5s–90s）。超出只告警，不拦截。
_Avoid_: 时长阈值

**审稿门**:
render 之前的硬性检查：未通过则不允许合成。
_Avoid_: review 步骤、校验

**硬门 / 告警**:
硬门是"错了就是错了"的项，退出码非 0；告警是判断题，只打印不拦截。
_Avoid_: error / warning、阻断项
