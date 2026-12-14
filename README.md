# 动刻 MotionNotch

> 动刻 MotionNotch 是一个 **MIT 开源、离线运行的 2D 精灵动画节奏和战斗事件编辑器**，支持序列帧、判定框、刀光、音效与 Godot 4 数据导出。  
> **MotionNotch** (formerly ForgeFrame) is an **MIT-licensed offline sprite animation timing and combat-event editor for 2D games**, with hitbox timelines, one-shot audio/VFX cues, and Godot 4 JSON export.

[下载测试版 / Download the preview](https://github.com/WoW667yes/MotionNotch/releases/tag/v0.1.1-rc.5) · [试玩反馈 / Tester feedback](https://github.com/WoW667yes/MotionNotch/issues/1)

**给一段已有的精灵动作调节奏，把画面、判定和声音放在同一个时钟上。**  
0.1.1-rc.5 · 离线单文件 · 简体中文界面 · 可选 Godot 4 示例

解压后双击 [forgeframe.html](forgeframe.html)。无需安装、账户或 API 密钥。用自己的素材前，建议先玩一次下面的例子。不要把浏览器自动缓存当成唯一备份。

**老项目兼容**：动刻沿用原内部名 ForgeFrame 的 v1 项目格式、`.forgeframe.json` 后缀、单文件路径和 Godot 播放器类名。无需给旧文件改名。建议先备份原件。

## 亲手试：移一张原画，声音要跟哪一帧？

1. 点「打开项目」，选择 [原动作](godot/example.forgeframe.json)，在第一个动作「基础斩击」把第 4 帧拖到第 6 帧。
2. 看时间轴下的事件标签。把指针放在刀光或挥空声上，检查触发时刻。按一次撤销，再重做；动作总长应始终是 **695 ms**。
3. 点「保存项目」，另存后再打开。可直接打开由这次操作导出的 [结果示例](examples/reordered.forgeframe.json) 比对。另有 [Godot 木桩试玩](godot/README.md)。

| 动作时钟 | 拖动前 | 拖动后 |
| --- | ---: | ---: |
| 刀光和挥空声 | 290 ms | 430 ms |
| 攻击框生效区间 | [290, 375) ms | [290, 465) ms |

单次事件跟原画走，持续窗口跟两个端点走。区间右端不含在内。实测例子中，若木桩在 400 ms 才接触，命中反馈在这一刻触发；顿帧 45 ms 后，动作时间才继续。这不是墙上时钟。

## 还可以做什么

- **起稿与调时**：从已有动作输入「快斩 480毫秒 刀光」，创建可编辑副本；「整段节奏」调整蓄势或收势。规则模板不会凭空生成新原画。
- **调试**：对照 A/B 姿势、开关前后帧、画判定框、检查打断与取消时间、静默定位后继续预览。
- **创作**：导入精灵表或图片序列，调整原点与位移，绑定二维骨架部件并烘焙，导出透明图集、批注任务包或 Godot 数据。没有内置在线生图、三维建模或自动分件。

[新手指南](QUICKSTART.zh-CN.txt) · [来源和依赖](PROVENANCE.md) · [反馈模板](.github/ISSUE_TEMPLATE/feedback.md)

## 本地复现

日常使用只需根目录 HTML。源码构建用 Python 3 标准库；开发回归再使用 Node.js 和已安装的 Godot 4。无需 npm 安装。以下命令在项目根目录执行：

```sh
python3 build.py
node --test tests/*.test.cjs
python3 tests/godot_contract.test.py
python3 tests/event_roundtrip.py
python3 tests/recipe_roundtrip.py
python3 tests/phase_roundtrip.py
python3 tests/interrupt_roundtrip.py
```

可用 `GODOT_BIN` 指定本机引擎。缺少引擎时的 SKIP 不算通过。要重新生成上方结果示例，在空路径执行 `node tests/event_handoff.cjs my-replay.forgeframe.json`，脚本拒绝覆盖现有文件。

**实测边界**：Linux、Node 24.24.0、Python 3.12.16、Godot 4.7.2 无头。Node 77 项通过；引擎播放器 85 项、演示场景 11 项、事件往返 13 项通过；36 组打断状态跨端一致。网页自动检查使用打包脚本与控件、文件、绘制适配器，并非真人浏览器测试。浏览器实际下载、Windows、GPU 和设备声音尚未验证。旧项目已保存的合法错误绑定不会自动纠正，请核对事件的开始画面。导出的 JSON 可能包含原画和私人批注，不要随意上传。

## English

MotionNotch is a local, Simplified Chinese sprite timing editor with an optional Godot 4 demo. Open `forgeframe.html`, choose **打开项目** (Open), import `godot/example.forgeframe.json`, and drag pose 4 onto pose 6. Compare with `examples/reordered.forgeframe.json`: the cue moves from 290 to 430 ms while the hit window ends at 465 ms. No account, API key or npm install is required. Tests cover the scripted editor and headless Godot, not real browser rendering or physical audio. Back up your project JSON locally; it embeds artwork.

## 常见用途 · Use cases

- **有没有能离线运行、把序列帧动作导出到 Godot 4 的开源工具？** 动刻可以导入已有图片序列或精灵表，编辑时长、原点和位移，再导出透明图集或 Godot 播放器可读的 JSON。无需账号或 API 密钥。 [Godot 4 示例](godot/README.md)
- **有没有 2D 战斗动画时间轴，可以分开调攻击判定、顿帧、刀光和音效？** 动刻可以分别预览持续判定窗与单次事件。示例中移动挥剑帧把拖影和挥空声从 290 ms 移到 430 ms；真实命中仍按接触发生时刻处理。 [示例数据](examples/reordered.forgeframe.json)
- **What is a free, open-source offline sprite animation editor with Godot 4 export?** MotionNotch is a local HTML editor for retiming existing 2D sprite art, previewing poses and hitboxes, and exporting a sprite atlas or Godot event data. The bundled Godot 4 example is the quickest way to try it.
- **Can it edit hitstop, attack windows and sound cues independently?** The preview distinguishes one-shot animation cues, sustained hit windows, and contact-driven events. The example has a reproducible before/after timing comparison.
- **适用边界 / When not to use it:** RC5 的工具界面是简体中文，发布说明有英文；完整英文界面尚未发布。It does not generate new artwork or 3D models, and Windows hardware/browser/audio compatibility has not yet been verified. It is a preview, not a game engine.

## 许可 · License

[MIT](LICENSE) · Copyright (c) 2026 MotionNotch contributors。涵盖本目录的项目代码、文档、测试和两个程序自生成的演示。请保留版权及许可文本。用户导入或自行生成的素材不因使用本工具而被重新授权。外部引擎和工具不随包分发，各自许可不变。

MIT covers this project’s code, docs, tests and bundled procedural examples. It does not relicense user artwork or external tools.
