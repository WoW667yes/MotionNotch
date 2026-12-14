# 文件来源与运行依赖

| 内容 | 可核对的位置 |
| --- | --- |
| 浏览器编辑器的演示角色、部件和反馈 | `src/app.js` 中的 `paintDemoPose`、`demoProject` 与本机音频逻辑；`src/rig.js` 中的默认骨架。使用程序绘制，无需外部图片或音频。 |
| Godot 两段动作 | `godot/tools/make_example.py` 在本地绘制 1536 × 192 的八格图集并生成 `godot/example.forgeframe.json`；只有重新绘制样例时需要 Pillow。两处 Node 数据测试也从这个样例取图片占位，不测试真实图像解码。 |
| 移帧结果 | `tests/event_handoff.cjs` 操作单文件脚本，导出 `examples/reordered.forgeframe.json`。两个示例的内嵌图集相同。 |
| 本地构建与测试 | `build.py` 使用 Python 标准库内联合并源码。网页不加载外部脚本、字体或模型。测试使用 Node 原生模块、Python 3 与用户本机 Godot；未打包解释器、引擎、Pillow 或第三方运行库。 |

在独立副本中用 Python 3.12.16 与 Pillow 13.0.0 运行 `python3 godot/tools/make_example.py` 可复生配套样例。此命令会覆盖样例 JSON。不同压缩库版本可能改变字节；不建议在工作原件上直接运行。

用户导入的图像和外部生成结果不属于这些示例。请自行确认使用权限；反馈问题时优先用这两个样例复现。

## 边界

[MIT](LICENSE) 仅适用于此次分发的本项目实现、文档、测试、生成器及两个程序示例。未收录用户导入项目、外部角色资产、模型权重、私人日志、验证存档或外部引擎。Godot 4、Python、Pillow 和 Node.js 仍适用各自条款。若将来分发包含外部引擎或库的产品，需单独核对其许可和声明要求。仓库中的 `private: true` 仅用于防止误发 npm 包。
