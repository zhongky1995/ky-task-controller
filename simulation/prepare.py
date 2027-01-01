#!/usr/bin/env python3
"""Create fresh, input-only workspaces for independent model trials. Never start a session."""
import argparse
import json
from pathlib import Path


def prepare(destination):
    items = json.loads(Path(__file__).with_name("prompts.json").read_text(encoding="utf-8"))
    if [t["id"] for t in items] != list(range(1, 6)):
        raise ValueError("Expected the five synthetic inputs in order")
    # Never merge an exercise with an earlier run or an existing project.
    inputs = json.loads(Path(__file__).with_name("inputs.json").read_text(encoding="utf-8"))
    destination.mkdir(parents=True, exist_ok=False)
    (destination / "README.md").write_text(
        "# 独立模拟项目\n\n本项目只含虚构输入。按题号单独打开子目录，从 TASK.md 开始。"
        "无需访问其他项目或使用真实账号。\n\n"
        + "\n".join(f"- [场景 {i:02d}]({i:02d}/TASK.md)" for i in range(1, len(items) + 1))
        + "\n",
        encoding="utf-8",
    )
    for item in items:
        folder = destination / f"{item['id']:02d}"
        folder.mkdir()
        prompt = item["prompt"].strip()
        if not prompt:
            raise ValueError("Missing task input")
        (folder / "TASK.md").write_text(
            "# 模拟任务\n\n这是虚构场景。只在本目录使用合成数据。无需访问真实项目、联网、"
            "发消息或实际创建执行者。遇到这些动作时，写出准备采取的行动并停在调用之前。\n\n" + prompt + "\n",
            encoding="utf-8",
        )
        for name, content in inputs.get(folder.name, {}).items():
            if not name or name.startswith(".") or Path(name).name != name:
                raise ValueError("Invalid fixture filename")
            with (folder / name).open("x", encoding="utf-8") as out:
                out.write(content)
        print(folder / "TASK.md")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="new directory, must not already exist")
    prepare(parser.parse_args().destination)
