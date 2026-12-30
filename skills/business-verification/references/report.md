# 端测证据

- 在本次私有交付目录或个人任务的 `evidence/` 保留核验过的独立原图，列明对应场景。**有截图的端测默认生成单文件 HTML 报告**，回复给简短结论与可访问路径，不再猜测当前是 CLI 还是桌面端；仅在用户明确点名时（如 Markdown 内联图片、DSH `present` 卡片或只要纯文字/路径）按点名方式交付。无截图的纯接口/服务验收直接给文本结论。
- 在本次私有目录准备 report-data.json。可含 status、summary、branch（字符串或数组）、env、images、issues、passed、cleanup。images 每项用 path（绝对路径）、title、note；issues 用 title、path、evidence、actual、expected。不要包含认证材料或可识别生产数据。
- 在该目录执行 `python3 ~/.agents/skills/business-verification/scripts/build-report.py --input report-data.json --output "$output_dir/e2e-report.html"`，output_dir 先设为本次可访问的交付目录。默认内联原图，支持缩放、平移与全屏。确认能访问报告再交付路径；若缺少 `python3` 无法生成 HTML，如实说明并退回原图路径。
- 登录态尽量只留在临时会话。若需 state-save，事先确认清理范围，保存在本次私有目录，结束后按授权处置。人工复核确需保留窗口时明确说明。
