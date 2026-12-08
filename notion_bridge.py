"""The reading panel's fixed Notion operations through the installed ntn CLI."""

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from uuid import UUID

if os.name == "nt":
    import msvcrt
else:
    import fcntl

API_VERSION = "2026-12-01"
UNCERTAIN = "尚未核实写入结果。请先核对目标页，可以用「重新核对」检查这次操作。"


def identifier(value):
    try:
        return str(UUID(value))
    except (TypeError, ValueError, AttributeError) as error:
        raise ValueError("Notion 页面或操作 ID 无效。") from error


def api(method, path, payload=None, queries=()):
    executable = shutil.which("ntn")
    if not executable:
        local = Path.home() / ".local/bin/ntn"
        if not os.access(local, os.X_OK):
            raise ValueError("找不到 ntn。请确认本机 Notion CLI 已安装。")
        executable = str(local)
    args = [executable, "api", path, "-X", method, "--notion-version", API_VERSION, *queries]
    if payload is not None:
        args += ["--data", "@-"]
    try:
        result = subprocess.run(
            args, input=json.dumps(payload, ensure_ascii=False) if payload is not None else "",
            capture_output=True, encoding="utf-8", errors="replace", timeout=15, check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise ValueError("ntn 请求超时，请检查网络。") from error
    if result.returncode:
        error = (result.stdout + "\n" + result.stderr).lower()
        if any(item in error for item in ("unauthorized", "api token", "not logged in", "authentication", "credentials", "401")):
            raise ValueError("ntn 未能认证。请检查本机 Notion CLI 的登录或集成配置。")
        if any(item in error for item in ("restricted_resource", "object_not_found", "403", "404")):
            raise ValueError("Notion 页面不可访问。请检查页面是否已授权给当前连接。")
        raise ValueError(f"ntn 请求失败（退出码 {result.returncode}）。")
    try:
        data = json.loads(result.stdout)
    except ValueError as error:
        raise ValueError("ntn 没有返回有效的 JSON。") from error
    if not isinstance(data, dict) or data.get("object") == "error":
        raise ValueError("Notion 返回了错误，无法完成此操作。")
    return data


def rich_text(items):
    return "".join(item.get("plain_text") or item.get("text", {}).get("content", "") for item in items)


def metadata(page):
    data = api("GET", f"v1/pages/{page}")
    if data.get("in_trash") or data.get("archived"):
        raise ValueError("关联的 Notion 页面已归档或在回收站。")
    title = next(
        (rich_text(prop.get("title", [])) for prop in data.get("properties", {}).values()
         if prop.get("type") == "title"),
        "",
    )
    return {"title": title or "未命名页面", "url": data.get("url", "")}


def markdown(page):
    data = api("GET", f"v1/pages/{page}/markdown", queries=("markdown_version==v2",))
    text = data.get("markdown")
    if not isinstance(text, str):
        raise ValueError("Notion 未返回页面 Markdown。")
    return text, bool(data.get("truncated") or data.get("unknown_block_ids"))


def heading_ids(page, title):
    ids = []
    query = ("page_size==100",)
    for _ in range(15):
        data = api("GET", f"v1/blocks/{page}/children", queries=query)
        blocks = data.get("results")
        if not isinstance(blocks, list):
            raise ValueError("Notion 未返回可核对的页面块。")
        for block in blocks:
            if block.get("type") != "heading_2":
                continue
            if rich_text(block["heading_2"]["rich_text"]) == title:
                ids.append(identifier(block.get("id")))
        if not data.get("has_more"):
            return ids
        query = ("page_size==100", f"start_cursor=={data['next_cursor']}")
    raise ValueError("页面块太多，无法可靠核对新增段落。")


def normalized_text(text):
    return "".join(character for character in text if character.isalnum())


def validate_append(page, record, draft):
    found = [block for block in heading_ids(page, record["title"]) if block not in record["previous"]]
    if len(found) != 1:
        return None
    rendered, _ = markdown(page)
    headings = list(re.finditer(r"^##[ \t]+(.+?)\s*$", rendered, re.MULTILINE))
    for heading in reversed(headings):
        if re.sub(r"\\(.)", r"\1", heading[1]) == record["title"]:
            expected = normalized_text(draft)[:30]
            if expected and expected not in normalized_text(rendered[heading.end():]):
                return None
            return found[0]
    return None


def append_draft(request, page, state):
    operation = identifier(request.get("operationId"))
    title = request.get("title")
    draft = request.get("draft")
    if not isinstance(title, str) or not isinstance(draft, str):
        raise ValueError("Notion 草稿格式无效。")
    title = " ".join(title.split())
    draft = draft.strip()
    if not title or len(title) > 150 or not draft or len(draft) > 20000 or "\0" in title + draft:
        raise ValueError("请填写标题和草稿正文。")
    fingerprint = hashlib.sha256(json.dumps([page, title, draft], ensure_ascii=False).encode()).hexdigest()
    directory = state / "notion-operations"
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    descriptor = os.open(directory / (operation + ".json"), os.O_CREAT | os.O_RDWR, 0o600)
    with os.fdopen(descriptor, "r+", encoding="utf-8") as journal:
        if os.name == "nt":
            try:
                msvcrt.locking(journal.fileno(), msvcrt.LK_LOCK, 1)
            except OSError as error:
                raise ValueError("暂时无法锁定 Notion 操作记录，请稍后重新核对。") from error
        else:
            fcntl.flock(journal.fileno(), fcntl.LOCK_EX)
        previous = journal.read()
        if previous:
            record = json.loads(previous)
            if record["fingerprint"] != fingerprint:
                raise ValueError("草稿已变化，请重新预览后再操作。")
        else:
            if request.get("verifyOnly") is True:
                return {"ok": True, "verified": False, "safeToRetry": True}
            record = {"fingerprint": fingerprint, "title": title, "previous": heading_ids(page, title)}
            json.dump(record, journal, ensure_ascii=False)
            journal.flush()
            os.fsync(journal.fileno())
            escaped = re.sub(r"([\\`*_{}\[\]#<>~|$])", r"\\\1", title)
            try:
                api("PATCH", f"v1/pages/{page}/markdown", {
                    "type": "insert_content",
                    "markdown_version": "v2",
                    "insert_content": {"position": {"type": "end"}, "content": f"## {escaped}\n\n{draft}"},
                })
            except ValueError:
                # A timeout or a lost response can happen after the server has applied the insert.
                pass
        try:
            block = validate_append(page, record, draft)
        except ValueError:
            block = None
        if not block:
            return {"ok": True, "verified": False, "message": UNCERTAIN}
        return {"ok": True, "verified": True, "blockId": block}


def notion_request(request, state):
    page = identifier(request.get("pageId"))
    action = request["action"]
    if action == "notion_preview":
        return {"ok": True, **metadata(page)}
    if action == "notion_read":
        details = metadata(page)
        text, limited = markdown(page)
        return {"ok": True, **details, "markdown": text[:12000], "limited": limited or len(text) > 12000}
    return append_draft(request, page, state)
