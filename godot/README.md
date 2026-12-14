# 动刻 MotionNotch · 用 Godot 验证动作

1. 在本机 Godot 4 中导入本目录的 `project.godot`，按 F5。播放器位于 `addons/forgeframe/forgeframe_player.gd`，测试场景位于 `demo.tscn`。本例不附带引擎。
2. 用空格攻击，拖动「木桩距离」比较命中与打空。R 复位，F 检查可取消窗口。拖动时间线只查看姿势，不重放命中效果。
3. 点「导入项目…」，选择 [移帧后的结果](../examples/reordered.forgeframe.json)，或在网页用「导出 → Godot 动作数据」另存的 JSON。图集 ZIP 的 atlas.json 不是项目文件。
4. 选第一段动作，检查时间线的刀光和攻击框。对同一木桩每次攻击至多结算一次。攻击框使用轴对齐矩形；示例不是完整游戏的碰撞、移动或多段伤害系统。

无头测试在项目根目录运行 `python3 tests/godot_contract.test.py` 和 `python3 tests/event_roundtrip.py`。实际测试版本为 Godot 4.7.2，无头模式不验证声音和屏幕呈现。网页骨架请先烘焙成精灵帧再导入。

[返回使用说明](../README.md)
