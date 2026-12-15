# 动刻 MotionNotch · 用 Godot 验证动作

[English guide](README.en.md) · 演示右上角可选择简体中文 / English，只对当前运行有效。切换不会重置角色、扣血、预输入或顿帧。项目名称和原始引擎错误保留原文。

1. 在本机 Godot 4 中导入本目录的 `project.godot`，按 F5。播放器位于 `addons/forgeframe/forgeframe_player.gd`，测试场景位于 `demo.tscn`。本例不附带引擎。
2. 用空格攻击，拖动「木桩距离」比较命中与打空。R 复位，F 检查可取消窗口。拖动时间线只查看姿势，不重放命中效果。
3. 点「导入项目…」，选择 [移帧后的结果](../examples/reordered.forgeframe.json)，或在网页用「导出 → Godot 动作数据」另存的 JSON。图集 ZIP 的 atlas.json 不是项目文件。
4. 选第一段动作，检查时间线的刀光和攻击框。对同一木桩每次攻击至多结算一次。攻击框使用轴对齐矩形；示例不是完整游戏的碰撞、移动或多段伤害系统。

无头测试在项目根目录运行 `python3 tests/godot_contract.test.py`、`python3 tests/event_roundtrip.py` 和 `python3 tests/bilingual_roundtrip.py`。实际测试版本为 Godot 4.7.2，无头模式不验证声音和屏幕呈现。网页骨架请先烘焙成精灵帧再导入。

[返回使用说明](../README.md)

### 读取短帧时长

在项目根目录执行 `python3 tests/hold_roundtrip.py`。v1 JSON 与播放器按毫秒计算。使用 `make_sprite_frames()` 时，在 1 倍速下，实际毫秒数为「相对时长 ÷ 动画 FPS × 1000」。有小于 10 毫秒的帧时，工具会等比例提高整段动画的 FPS 和各帧权重，避开 Godot 的相对时长下限 0.01。其他片段保持 1 FPS。请从资源读取 FPS，不要写死。极端数值超出资源精度时检查空返回与 `last_error`。资源只处理图像时序，战斗提示仍由播放器执行。
