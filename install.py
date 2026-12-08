#!/usr/bin/python3
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

if os.name == "nt":
    import winreg

HOST_NAME = "local.reading_companion"
ROOT = Path(__file__).resolve().parent
BROWSERS = {"chromium": "chromium", "chrome": "google-chrome", "edge": "microsoft-edge"}
WINDOWS_REGISTRY = {
    "chromium": r"Software\Chromium\NativeMessagingHosts",
    "chrome": r"Software\Google\Chrome\NativeMessagingHosts",
    "edge": r"Software\Microsoft\Edge\NativeMessagingHosts",
}


def extension_id():
    extension = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256(base64.b64decode(extension["key"])).hexdigest()[:32]
    return digest.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop"))


def manifest(host_path):
    return {
        "name": HOST_NAME,
        "description": "阅读搭档本地组件",
        "path": str(host_path),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{extension_id()}/"],
    }


def install_windows(browser, uninstall):
    registry_path = WINDOWS_REGISTRY[browser] + "\\" + HOST_NAME
    install_dir = ROOT / ".native_messaging"
    host_path = install_dir / "launch_host.cmd"
    manifest_path = install_dir / f"{HOST_NAME}.json"
    key_path = winreg.HKEY_CURRENT_USER
    try:
        with winreg.OpenKey(key_path, registry_path, 0, winreg.KEY_READ) as key:
            registered_manifest, _ = winreg.QueryValueEx(key, "")
    except FileNotFoundError:
        registered_manifest = None

    if uninstall:
        if registered_manifest and Path(registered_manifest).resolve() != manifest_path.resolve():
            raise SystemExit(f"注册项指向其他安装：{registered_manifest}")
        if registered_manifest:
            winreg.DeleteKey(key_path, registry_path)
        for path in (manifest_path, host_path):
            path.unlink(missing_ok=True)
        try:
            install_dir.rmdir()
        except OSError:
            pass
        print("已移除阅读搭档本地组件注册。")
        return

    if registered_manifest and Path(registered_manifest).resolve() != manifest_path.resolve():
        raise SystemExit(f"注册项指向其他安装：{registered_manifest}")
    python = Path(sys.executable).resolve()
    install_dir.mkdir(parents=True, exist_ok=True)
    host_path.write_text(
        "@echo off\r\n" + f'"{python}" -u "{ROOT / "native_host.py"}"\r\n',
        encoding="utf-8",
    )
    data = manifest(host_path)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=install_dir, delete=False) as output:
        json.dump(data, output, ensure_ascii=False, indent=2)
        output.write("\n")
    Path(output.name).replace(manifest_path)
    with winreg.CreateKeyEx(key_path, registry_path, 0, winreg.KEY_SET_VALUE) as key:
        winreg.SetValueEx(key, "", 0, winreg.REG_SZ, str(manifest_path))
    print(f"已注册 {browser} 本地组件：{registry_path}")
    print(f"在扩展管理页加载已解压目录：{ROOT / 'extension'}")
    print(f"扩展 ID：{data['allowed_origins'][0].split('/')[2]}")


def main():
    parser = argparse.ArgumentParser(description="注册或移除阅读搭档本地组件")
    parser.add_argument("--browser", choices=BROWSERS, default="chromium")
    parser.add_argument("--profile-root", type=Path, help="浏览器用户数据根目录，和 --user-data-dir 相同")
    parser.add_argument("--uninstall", action="store_true")
    args = parser.parse_args()
    if os.name == "nt":
        if args.profile_root is not None:
            parser.error("Windows 使用当前用户的浏览器注册表，不需要 --profile-root。")
        install_windows(args.browser, args.uninstall)
        return
    if args.profile_root is not None and not args.profile_root.is_absolute():
        parser.error("--profile-root 必须是绝对路径。")
    config = Path(os.environ.get("CHROME_CONFIG_HOME") or os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    profile = args.profile_root or config / BROWSERS[args.browser]
    target = profile / "NativeMessagingHosts" / f"{HOST_NAME}.json"
    data = manifest(ROOT / "native_host.py")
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
