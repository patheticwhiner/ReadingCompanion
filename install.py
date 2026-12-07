#!/usr/bin/python3
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import tempfile

HOST_NAME = "local.reading_companion"
ROOT = Path(__file__).resolve().parent
BROWSERS = {"chromium": "chromium", "chrome": "google-chrome", "edge": "microsoft-edge"}


def manifest():
    extension = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256(base64.b64decode(extension["key"])).hexdigest()[:32]
    extension_id = digest.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))
    return {
        "name": HOST_NAME,
        "description": "阅读搭档本地组件",
        "path": str(ROOT / "native_host.py"),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension_id}/"],
    }


def main():
    parser = argparse.ArgumentParser(description="注册或移除阅读搭档本地组件")
    parser.add_argument("--browser", choices=BROWSERS, default="chromium")
    parser.add_argument("--profile-root", type=Path, help="浏览器用户数据根目录，和 --user-data-dir 相同")
    parser.add_argument("--uninstall", action="store_true")
    args = parser.parse_args()
    config = Path(os.environ.get("CHROME_CONFIG_HOME") or os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    profile = args.profile_root or config / BROWSERS[args.browser]
    target = profile / "NativeMessagingHosts" / f"{HOST_NAME}.json"
    data = manifest()
    if target.exists() and json.loads(target.read_text(encoding="utf-8")) != data:
        parser.error(f"{target} 指向其他安装。请先处理原有注册。")
    if args.uninstall:
        target.unlink(missing_ok=True)
        print(f"已移除注册 {target}")
        return
    if not os.access(data["path"], os.X_OK):
        parser.error(f"本地组件缺少执行权限，请运行 chmod +x '{data['path']}'")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=target.parent, delete=False,
    ) as output:
        json.dump(data, output, ensure_ascii=False, indent=2)
        output.write("\n")
    Path(output.name).replace(target)
    print(f"已注册 {target}")
    print(f"在扩展管理页加载 {ROOT / 'extension'}")
    print(f"扩展 ID {data['allowed_origins'][0].split('/')[2]}")


if __name__ == "__main__":
    main()
