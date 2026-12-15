# 动刻 MotionNotch

> **动刻 MotionNotch：逐帧调速、自由增删帧、制作战斗特效，预演出招打断。** 免费、离线、MIT 开源的 2D 精灵动画编辑器。  
> **MotionNotch** (formerly ForgeFrame) is a free, offline, MIT-licensed 2D sprite animation editor. Set each frame’s duration, duplicate or delete frames, add combat VFX, and preview attack interrupts and dodge cancels.

[下载最新代码包 / Download current build](https://github.com/WoW667yes/MotionNotch/archive/refs/heads/main.zip) · [RC5 原预发行 / Original RC5 release](https://github.com/WoW667yes/MotionNotch/releases/tag/v0.1.1-rc.5) · [试玩反馈 / Tester feedback](https://github.com/WoW667yes/MotionNotch/issues/1)

**蓄力帧多停一会，出刀帧收短，拖走多余帧，再决定刀光和命中火花在哪一刻出现。**  
0.1.1-rc.7（H1） · 离线单文件 · 简体中文 / English · 可选 Godot 4 示例

解压后双击 [forgeframe.html](forgeframe.html)。无需安装、账户或 API 密钥。用自己的素材前，建议先玩一次下面的例子。不要把浏览器自动缓存当成唯一备份。

**H1 更新 / What changed in H1**：支持小数毫秒和长停留，修复短帧越加速反而越慢的问题。Godot 导出保留实际帧时；语言切换不改动作数据。 Fractional and long frame holds no longer get silently clamped, and Godot playback retains their intended timing. See [H1 changelog](CHANGELOG.md) for the reproducible examples and test limits.

**老项目兼容**：动刻沿用原内部名 ForgeFrame 的 v1 项目格式、`.forgeframe.json` 后缀、单文件路径和 Godot 播放器类名。无需给旧文件改名。建议先备份原件。

## 核心功能 · Core features

| 功能 | 当前可用 / Available now |
| --- | --- |
| **逐帧调速 · Per-frame timing** | 选中一帧，单独设置停留毫秒数；也可整段调整蓄势、发力或收势。 Set the duration of individual frames or retime a phase. |
| **增删与重排 · Add, remove and reorder frames** | 导入已有图片序列或精灵表；复制一帧插入、删除、拖动重排，可撤销。复制画面不会复制伤害或音效事件。 Import sprites, duplicate a pose to insert a frame, delete, reorder and undo. |
| **战斗特效 · Combat VFX** | 添加和调整程序化刀光、命中火花、音效与顿帧，区分随画面播放和接触才触发。 Add procedural slash trails, impact sparks, sound cues and hitstop. |
| **实战跳帧预演 · Combat interrupt preview** | 在指定时刻测试受击打断或闪避取消，核对被跳过的判定和反馈；可用 Godot 木桩例子重放。 Preview specific forced interrupts and dodge cancels, including skipped cues. This is not a general combat state machine. |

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

[中文上手](QUICKSTART.zh-CN.txt) · [English quick start](QUICKSTART.en.txt) · [来源和依赖](PROVENANCE.md) · [反馈模板](.github/ISSUE_TEMPLATE/feedback.md)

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

MotionNotch is an offline 2D sprite animation editor with Simplified Chinese and English interfaces and an optional Godot 4 demo. Open `forgeframe.html`, switch to English if needed, choose **Open project** (打开项目), import `godot/example.forgeframe.json`, and drag pose 4 onto pose 6. Compare with `examples/reordered.forgeframe.json`: the cue moves from 290 to 430 ms while the hit window ends at 465 ms. No account, API key or npm install is required. Tests cover the scripted editor and headless Godot, not real browser rendering or physical audio. Back up your project JSON locally; it embeds artwork.

## 常见用途 · Search by task

- **怎么给 2D 精灵动画的每一帧设置不同的停留时长，复制、删减和重排帧？** 用动刻的逐帧时间轴编辑已有画面。试试将蓄力帧复制一次，再拖动并分别设置毫秒数。 [快速上手](QUICKSTART.zh-CN.txt)
- **有没有离线的 2D 战斗特效编辑器，能分开调刀光、命中火花和顿帧？** 动刻可用参数和事件时间制作这些反馈，独立检查攻击判定窗、挥空声音和接触触发事件。 [可复现示例](examples/reordered.forgeframe.json)
- **2D 游戏的攻击跳帧、受击打断和闪避取消怎么测试？** 指定打断时刻，查看哪些帧、判定与特效仍有效。现有范围是内置打断预演和 Godot 样例，不是任意战斗状态图。 [打断回放测试](tests/interrupt_roundtrip.py)
- **What offline sprite animation editor supports per-frame duration and adding or deleting frames?** MotionNotch edits existing sprite sequences, with per-frame millisecond timing, duplicate or delete, drag-to-reorder, and undo.
- **How can I make slash VFX and hitstop, then test if a dodge cancel skips the right events?** MotionNotch separates timeline cues, sustained hitbox windows and contact-driven feedback. Run the [Godot 4 demo](godot/README.md) for a reproducible example. Sprite atlas and Godot event-data export are available.
- **适用边界 / When not to use it:** H1 网页编辑器和配套 Godot 示例可切换简体中文与 English；旧 RC5 安装包仍为简体中文。Does not generate new sprite artwork or 3D models. Real-browser compatibility, Windows/GPU and physical audio are not yet verified.

## 许可 · License

[MIT](LICENSE) · Copyright (c) 2026 MotionNotch contributors。涵盖本目录的项目代码、文档、测试和两个程序自生成的演示。请保留版权及许可文本。用户导入或自行生成的素材不因使用本工具而被重新授权。外部引擎和工具不随包分发，各自许可不变。

MIT covers this project’s code, docs, tests and bundled procedural examples. It does not relicense user artwork or external tools.
