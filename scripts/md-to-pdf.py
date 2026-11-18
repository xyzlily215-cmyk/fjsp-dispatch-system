#!/usr/bin/env python3
"""把提交用的 Markdown 文档转成 PDF（HTML 中间产物 + Chrome headless 打印）。

只支持本仓库提交文档用到的 Markdown 子集：ATX 标题、表格、无序/有序列表、
引用块、围栏代码块、图片、行内 `code` / **bold** / 链接。
用法: python3 scripts/md-to-pdf.py <input.md> <output.pdf>
"""
import html
import os
import re
import subprocess
import sys
import tempfile

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

CSS = """
@page { size: A4; margin: 18mm 16mm; }
body { font-family: -apple-system, "PingFang SC", "Helvetica Neue", sans-serif;
       font-size: 10.5pt; line-height: 1.75; color: #1f2329; }
h1 { font-size: 20pt; margin: 0 0 6pt; border-bottom: 2px solid #3b5bdb; padding-bottom: 6pt; }
h2 { font-size: 15pt; margin: 18pt 0 8pt; color: #1c3faa; page-break-after: avoid; }
h3 { font-size: 12pt; margin: 13pt 0 6pt; color: #27304a; page-break-after: avoid; }
p { margin: 5pt 0; }
ul, ol { margin: 5pt 0; padding-left: 20pt; }
li { margin: 2.5pt 0; }
table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 9.5pt;
        page-break-inside: avoid; }
th, td { border: 1px solid #c9cfdb; padding: 5pt 7pt; text-align: left; vertical-align: top; }
th { background: #eef2fb; font-weight: 600; }
code { font-family: "SF Mono", Menlo, monospace; font-size: 9pt;
       background: #f1f3f7; padding: 1pt 4pt; border-radius: 3px; }
pre { background: #f6f8fa; border: 1px solid #dfe3eb; border-radius: 5px;
      padding: 8pt 10pt; overflow-x: auto; page-break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8.5pt; line-height: 1.55; }
blockquote { margin: 8pt 0; padding: 6pt 12pt; border-left: 3px solid #3b5bdb;
             background: #f7f9ff; color: #3d4557; }
blockquote p { margin: 2pt 0; }
img { max-width: 100%; max-height: 165mm; display: block; margin: 8pt auto;
      border: 1px solid #dfe3eb; border-radius: 4px; page-break-inside: avoid; }
hr { border: none; border-top: 1px solid #dfe3eb; margin: 14pt 0; }
a { color: #1c3faa; word-break: break-all; }
"""


def inline(text, base_dir):
    """行内元素：先抽出 `code` 占位，避免其中的 * _ 被当成强调。"""
    spans = []

    def stash(m):
        spans.append(m.group(1))
        return f"\x00{len(spans) - 1}\x00"

    text = re.sub(r"`([^`]+)`", stash, text)
    text = html.escape(text, quote=False)

    # 图片在链接之前处理，否则 ![..](..) 的尾部会被链接规则吃掉
    def img(m):
        alt, src = m.group(1), m.group(2)
        if not src.startswith(("http://", "https://", "data:", "/")):
            src = "file://" + os.path.normpath(os.path.join(base_dir, src))
        return f'<img src="{html.escape(src, quote=True)}" alt="{html.escape(alt, quote=True)}">'

    text = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", img, text)
    text = re.sub(
        r"\[([^\]]+)\]\(([^)\s]+)\)",
        lambda m: f'<a href="{html.escape(m.group(2), quote=True)}">{m.group(1)}</a>',
        text,
    )
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<![a-zA-Z0-9*])\*([^*\n]+)\*(?![a-zA-Z0-9*])", r"<em>\1</em>", text)
    # 裸 URL（未写成 markdown 链接的）也变成可点链接
    text = re.sub(
        r"(?<!\")(?<!=)(https?://[^\s<>\"）)]+)",
        lambda m: f'<a href="{m.group(1)}">{m.group(1)}</a>',
        text,
    )
    return re.sub(r"\x00(\d+)\x00", lambda m: f"<code>{html.escape(spans[int(m.group(1))], quote=False)}</code>", text)


def split_row(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def convert(md, base_dir):
    lines = md.split("\n")
    out, i = [], 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()

        if stripped.startswith("```"):
            i += 1
            buf = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1
            out.append("<pre><code>" + html.escape("\n".join(buf), quote=False) + "</code></pre>")
            continue

        if not stripped:
            i += 1
            continue

        if re.fullmatch(r"-{3,}|\*{3,}|_{3,}", stripped):
            out.append("<hr>")
            i += 1
            continue

        m = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if m:
            lvl = len(m.group(1))
            out.append(f"<h{lvl}>{inline(m.group(2), base_dir)}</h{lvl}>")
            i += 1
            continue

        # 表格：当前行与下一行分隔线都是 | 开头
        if (
            stripped.startswith("|")
            and i + 1 < len(lines)
            and re.fullmatch(r"\|[\s:|-]+\|", lines[i + 1].strip())
        ):
            header = split_row(stripped)
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i].strip()))
                i += 1
            th = "".join(f"<th>{inline(c, base_dir)}</th>" for c in header)
            body = "".join(
                "<tr>" + "".join(f"<td>{inline(c, base_dir)}</td>" for c in r) + "</tr>" for r in rows
            )
            out.append(f"<table><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table>")
            continue

        if stripped.startswith(">"):
            buf = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                buf.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            inner = "".join(f"<p>{inline(b, base_dir)}</p>" for b in buf if b.strip())
            out.append(f"<blockquote>{inner}</blockquote>")
            continue

        if re.match(r"^[-*+]\s+", stripped) or re.match(r"^\d+\.\s+", stripped):
            ordered = bool(re.match(r"^\d+\.\s+", stripped))
            tag = "ol" if ordered else "ul"
            items, cur = [], None
            while i < len(lines):
                raw = lines[i]
                s = raw.strip()
                mk = re.match(r"^(?:[-*+]|\d+\.)\s+(.*)$", s)
                if mk and not raw.startswith(("    ", "\t")):
                    if cur is not None:
                        items.append(cur)
                    cur = [mk.group(1)]
                    i += 1
                elif cur is not None and raw.startswith(("    ", "\t")) and s:
                    # 列表项下的缩进续行（含代码块）并入当前项
                    if s.startswith("```"):
                        i += 1
                        buf = []
                        while i < len(lines) and not lines[i].strip().startswith("```"):
                            buf.append(re.sub(r"^(?: {3,4}|\t)", "", lines[i]))
                            i += 1
                        i += 1
                        cur.append("\x01<pre><code>" + html.escape("\n".join(buf), quote=False) + "</code></pre>")
                    else:
                        cur.append(s)
                        i += 1
                elif cur is not None and not s and i + 1 < len(lines) and lines[i + 1].startswith(("    ", "\t")):
                    i += 1
                else:
                    break
            if cur is not None:
                items.append(cur)
            li = []
            for parts in items:
                txt = "".join(
                    p[1:] if p.startswith("\x01") else inline(p, base_dir) + " "
                    for p in parts
                )
                li.append(f"<li>{txt.strip()}</li>")
            out.append(f"<{tag}>" + "".join(li) + f"</{tag}>")
            continue

        buf = []
        while i < len(lines) and lines[i].strip() and not re.match(
            r"^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>|\||```)", lines[i]
        ):
            buf.append(lines[i].strip())
            i += 1
        if buf:
            out.append(f"<p>{inline(' '.join(buf), base_dir)}</p>")
        else:
            i += 1
    return "\n".join(out)


def main():
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    src, dst = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    if not os.path.exists(CHROME):
        print(f"错误: 未找到 Chrome: {CHROME}", file=sys.stderr)
        return 1
    base_dir = os.path.dirname(src)
    with open(src, encoding="utf-8") as f:
        body = convert(f.read(), base_dir)
    page = f"<!DOCTYPE html>\n<html lang='zh-CN'><head><meta charset='utf-8'>\n<style>{CSS}</style>\n</head><body>\n{body}\n</body></html>\n"

    with tempfile.TemporaryDirectory() as tmp:
        html_path = os.path.join(base_dir, ".md-to-pdf.tmp.html")
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(page)
        try:
            subprocess.run(
                [CHROME, "--headless", "--disable-gpu", "--no-pdf-header-footer",
                 f"--user-data-dir={tmp}", f"--print-to-pdf={dst}", f"file://{html_path}"],
                check=True, capture_output=True, timeout=180,
            )
        finally:
            os.path.exists(html_path) and os.remove(html_path)
    print(f"已生成 {dst} ({os.path.getsize(dst) / 1048576:.1f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
