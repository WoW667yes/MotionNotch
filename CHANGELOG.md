# 更新记录 · Changelog

## 0.1.1-rc.7 (H1)

- **双语界面 / Bilingual UI:** 网页编辑器和 Godot 示例可在简体中文与 English 之间切换，语言不写进动作数据。 Chinese and English UI for the offline editor and the bundled Godot demo; language does not change motion data.
- **精确帧时 / Precise frame timing:** 4.167 ms 点 ×0.8 得到 3.3336 ms，不再回跳到 10 ms；长停留也不再被默默截到 5000 ms。 Fractional and long holds are preserved instead of being silently clamped.
- **Godot 导出 / Godot export:** 资源时基适配短帧。实测 0.25、6000、2.5 ms 三帧连排后，刀光和挥空在 6002.75 ms 各触发一次。删掉原画面再补帧，旧事件不会搭上新帧。 The adapted resource timebase preserves short holds; replacing a deleted pose does not resurrect its cues.
- **验证范围 / Validation:** 16 targeted editor tests and 241 export checks passed with Node 24 and Godot 4.7.2 headless. 真浏览器鼠标和下载、实机声音、Windows 未验。 Real-browser input and downloads, audible playback and Windows are unverified.

项目格式仍为 v1，原 RC5 标签与下载不变。 Project format v1 and the original RC5 release remain unchanged.
