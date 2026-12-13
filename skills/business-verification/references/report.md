# 端测证据

- 优先在会话支持的交付目录或个人任务的 evidence/ 保留核验过的独立原图，列明对应场景。能内联则用绝对路径 Markdown 图片，否则给 PNG 预览入口。DSH 桌面有 present 时可交付卡片。纯文本或预览不可用时生成 HTML。显式要求优先。
- 在本次私有目录准备 report-data.json。可含 status、summary、branch（字符串或数组）、env、images、issues、passed、cleanup。images 每项用 path（绝对路径）、title、note；issues 用 title、path、evidence、actual、expected。不要包含认证材料或可识别生产数据。
- 在该目录执行 `python3 ~/.agents/skills/business-verification/scripts/build-report.py --input report-data.json --output "$output_dir/e2e-report.html"`，output_dir 先设为本次可访问的交付目录。默认内联原图，支持缩放、平移与全屏。确认能访问报告再交付，纯文本给路径。
- 登录态尽量只留在临时会话。若需 state-save，事先确认清理范围，保存在本次私有目录，结束后按授权处置。人工复核确需保留窗口时明确说明。
