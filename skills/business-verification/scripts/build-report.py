#!/usr/bin/env python3
"""将端测结论 JSON 与独立截图组装为单文件可缩放 HTML 报告。"""

import argparse
import base64
from datetime import datetime
import json
import mimetypes
import os
from pathlib import Path
import sys
from typing import Any, Dict, List


TEMPLATE_PLACEHOLDER = "__REPORT_DATA_JSON__"


def load_template(script_path: Path) -> str:
    """读取与脚本同技能目录下的 HTML 报告模板。"""
    template_path = script_path.resolve().parent.parent / "templates" / "report-template.html"
    if not template_path.is_file():
        raise FileNotFoundError(f"未找到报告模板文件: {template_path}")
    return template_path.read_text(encoding="utf-8")


def encode_image_data_uri(image_path: Path) -> str:
    """将单张截图编码为 data URI，保留原文件独立性，不拼接修改。"""
    mime_type, _ = mimetypes.guess_type(str(image_path))
    if not mime_type or not mime_type.startswith("image/"):
        mime_type = "image/png"
    encoded = base64.b64encode(image_path.read_bytes()).decode("ascii")
    return f"data:{mime_type};base64,{encoded}"


def process_images(
    images: List[Dict[str, Any]],
    output_dir: Path,
    inline: bool,
) -> List[Dict[str, Any]]:
    """校验并转换截图条目，确保每张图独立输出。"""
    processed: List[Dict[str, Any]] = []
    for idx, item in enumerate(images, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"images[{idx - 1}] 必须是对象")

        raw_path = item.get("path")
        if raw_path:
            img_path = Path(raw_path).expanduser().resolve()
            if not img_path.is_file():
                raise FileNotFoundError(f"截图文件不存在: {img_path}")
            if inline:
                src = encode_image_data_uri(img_path)
            else:
                src = Path(os.path.relpath(img_path, start=output_dir.resolve())).as_posix()
            filename = item.get("filename") or img_path.name
            original_path = str(img_path)
        elif item.get("src"):
            src = str(item["src"])
            filename = item.get("filename") or f"screenshot-{idx}.png"
            original_path = item.get("originalPath") or ""
        else:
            raise ValueError(f"images[{idx - 1}] 缺少 path 字段")

        processed.append(
            {
                "title": item.get("title") or filename,
                "note": item.get("note") or "",
                "filename": filename,
                "originalPath": original_path,
                "src": src,
            }
        )
    return processed


def build_report(input_path: Path, output_path: Path, inline: bool) -> Path:
    """读取报告 JSON 并生成独立 HTML 验收报告。"""
    if not input_path.is_file():
        raise FileNotFoundError(f"输入 JSON 不存在: {input_path}")

    data = json.loads(input_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("输入 JSON 根节点必须是对象")

    template = load_template(Path(__file__))
    if TEMPLATE_PLACEHOLDER not in template:
        raise ValueError(f"模板缺少占位符 {TEMPLATE_PLACEHOLDER}")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    raw_branch = data.get("branch")
    if isinstance(raw_branch, list):
        normalized_branch = " · ".join(str(item).strip() for item in raw_branch if str(item).strip())
        if normalized_branch:
            data["branch"] = normalized_branch
        else:
            data.pop("branch", None)
    elif isinstance(raw_branch, str):
        normalized_branch = raw_branch.strip()
        if normalized_branch:
            data["branch"] = normalized_branch
        else:
            data.pop("branch", None)

    images = data.get("images") or []
    data["images"] = process_images(images, output_path.parent, inline=inline)
    data.setdefault("generatedAt", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    data.setdefault("status", "warn" if data.get("issues") else "pending")

    safe_json = (
        json.dumps(data, ensure_ascii=False)
        .replace("<", "\\u003c")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )
    html = template.replace(TEMPLATE_PLACEHOLDER, safe_json, 1)
    output_path.write_text(html, encoding="utf-8")
    return output_path.resolve()


def main() -> int:
    parser = argparse.ArgumentParser(description="生成 Web E2E 单文件可缩放 HTML 报告")
    parser.add_argument("--input", required=True, help="报告数据 JSON 文件路径")
    parser.add_argument("--output", required=True, help="输出 HTML 文件路径")
    parser.add_argument(
        "--no-inline",
        action="store_true",
        help="不内联 base64，改为引用相对图片路径（默认内联以确保永不裂图）",
    )
    args = parser.parse_args()

    try:
        out_file = build_report(
            input_path=Path(args.input).expanduser(),
            output_path=Path(args.output).expanduser(),
            inline=not args.no_inline,
        )
    except Exception as exc:
        print(f"生成报告失败: {exc}", file=sys.stderr)
        return 1

    print(out_file)
    return 0


if __name__ == "__main__":
    sys.exit(main())
