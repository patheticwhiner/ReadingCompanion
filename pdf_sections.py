"""Resolve numbered PDF sections without changing the granularity of the request."""

from dataclasses import dataclass
import re
import unicodedata

ORDINAL = re.compile(r"第\s*([0-9零〇一二三四五六七八九十百两]+)\s*([篇部卷章节])")
NUMBERED_CHILD = re.compile(r"^[（(]?([0-9零〇一二三四五六七八九十百两]+)[)）.、]\s*")
LEVEL = {**dict.fromkeys("篇部卷", 0), "章": 1, "节": 2}
DIGITS = {character: i for i, character in enumerate("零一二三四五六七八九")}
DIGITS.update({"〇": 0, "两": 2})
END_MATTER = re.compile(r"^(附录|参考文献|后记|译后记|索引)(?:$|[\s：:])")
CONTENTS_LINE = re.compile(r"[.．·…‥]{2,}|[\t ]{2,}\d+\s*$")
MAX_SECTION_BYTES = 54000


def number(text):
    if text.isdecimal():
        return int(text)
    if "百" in text:
        left, right = text.split("百", 1)
        return DIGITS.get(left, 1) * 100 + number(right.lstrip("零〇"))
    if "十" in text:
        left, right = text.split("十", 1)
        return DIGITS.get(left, 1) * 10 + DIGITS.get(right, 0)
    return DIGITS.get(text, 0)


def reference(match):
    return match[2], number(match[1])


def section_request(question, previous=""):
    normalized = unicodedata.normalize("NFKC", question)
    references = list(ORDINAL.finditer(normalized))
    if not references:
        return None
    target = references[-1]
    if len({reference(item) for item in references if item[2] == target[2]}) > 1:
        return None
    parent = next((reference(item) for item in reversed(references[:-1]) if item[2] == "章"), None)
    if target[2] == "节" and parent is None and re.search(r"接下|继续|下一|仍然|再", normalized):
        parent = next((reference(item) for item in ORDINAL.finditer(previous) if item[2] == "章"), None)
    label = re.sub(r"\s+", "", target[0])
    return reference(target), label, parent


@dataclass(frozen=True)
class Heading:
    title: str
    page: int
    offset: int | None
    level: int
    ref: tuple | None


def text_headings(pages):
    result = []
    recent = {}
    for page, text in enumerate(pages, 1):
        offset = 0
        on_page = []
        has_contents = False
        for line in text.splitlines(keepends=True):
            title = unicodedata.normalize("NFKC", line).strip()
            has_contents |= title.replace(" ", "") == "目录"
            match = ORDINAL.match(title)
            if match and len(title) <= 65 and not CONTENTS_LINE.search(title):
                if not re.search(r"[。！？；]", title):
                    on_page.append(Heading(title, page, offset, LEVEL[match[2]], reference(match)))
            elif len(title) <= 30 and END_MATTER.match(title):
                on_page.append(Heading(title, page, offset, 0, None))
            offset += len(line)
        headings_length = sum(len(item.title) for item in on_page)
        if has_contents or (len(on_page) >= 4 and len(text.strip()) < headings_length + 85):
            continue
        for item in on_page:
            key = (item.ref, item.title)
            if recent.get(item.level) == key:
                continue
            recent = {level: value for level, value in recent.items() if level < item.level}
            recent[item.level] = key
            result.append(item)
    return result


def outline_headings(path, pages, text):
    try:
        import pymupdf
    except ImportError:
        return []
    try:
        with pymupdf.open(path) as document:
            entries = document.get_toc()
    except (RuntimeError, ValueError, OSError):
        return []

    on_page = {}
    for item in text:
        on_page.setdefault(item.page, []).append(item)
    result = []
    chapter_level = None
    for level, title, page in entries:
        if not 1 <= page <= len(pages):
            continue
        title = unicodedata.normalize("NFKC", title).strip()
        match = ORDINAL.match(title)
        ref = reference(match) if match else None
        if ref and ref[0] == "章":
            chapter_level = level
        elif chapter_level is not None and level <= chapter_level:
            chapter_level = None
        if not ref and chapter_level is not None and level == chapter_level + 1:
            child = NUMBERED_CHILD.match(title)
            if child:
                ref = ("节", number(child[1]))
        offset = next((item.offset for item in on_page.get(page, []) if item.ref == ref and ref), None)
        if offset is None:
            # An outline can also give a useful successor with an unnumbered title.
            title_key = "".join(title.split())
            offset = next((m.start() for m in re.finditer(r"^.*$", pages[page - 1], re.M)
                           if "".join(unicodedata.normalize("NFKC", m[0]).split()) == title_key), None)
        result.append(Heading(title, page, offset, level, ref))
    return result


def enclosing_chapter(headings, index):
    return next((item for item in reversed(headings[:index]) if item.ref and item.ref[0] == "章"), None)


def choose_heading(headings, target, parent, anchor):
    matches = [i for i, item in enumerate(headings) if item.ref == target]
    if parent:
        matches = [i for i in matches if (chapter := enclosing_chapter(headings, i)) and chapter.ref == parent]
    if len(matches) != 1 and anchor:
        current = next((item for item in reversed(headings)
                        if item.ref and item.ref[0] == "章" and item.page <= anchor), None)
        in_chapter = [i for i in matches if current and enclosing_chapter(headings, i) == current]
        if len(in_chapter) == 1:
            return in_chapter
    return matches


def collect_section(pages, begin, end, *, budget=MAX_SECTION_BYTES):
    pieces = []
    limited = False
    blank = False
    for page in range(begin.page, end.page + 1):
        start_at = (begin.offset or 0) if page == begin.page else 0
        stop_at = end.offset if page == end.page else None
        # Exclude an entire next section page if its position on that page is unknown.
        if page == end.page and stop_at is None:
            break
        content = pages[page - 1][start_at:stop_at].strip()
        if not content:
            blank |= page not in (begin.page, end.page)
            continue
        data = content.encode("utf-8")
        if len(data) > budget:
            limited = True
            content = data[:budget].decode("utf-8", errors="ignore").strip()
        if content:
            pieces.append((page, content))
        budget -= len(content.encode("utf-8"))
        if limited:
            break
    complete = bool(pieces) and begin.offset is not None and end.offset is not None and not (limited or blank)
    return pieces, complete


def locate_section(pages, path, request, anchor):
    target, label, parent = request
    text = text_headings(pages)
    outline = outline_headings(path, pages, text)
    options = ((outline, choose_heading(outline, target, parent, anchor)),
               (text, choose_heading(text, target, parent, anchor)))
    partial = None
    for headings, matches in options:
        if len(matches) != 1:
            continue
        index = matches[0]
        begin = headings[index]
        end = next((heading for heading in headings[index + 1:] if heading.level <= begin.level), None)
        if end is None or end.page < begin.page:
            continue
        pieces, complete = collect_section(pages, begin, end)
        if pieces:
            result = pieces, {
                "label": label, "title": begin.title, "status": "complete" if complete else "partial",
                "first": pieces[0][0], "last": pieces[-1][0],
            }
            if complete:
                return result
            partial = partial or result
    if partial:
        return partial
    candidates = sorted({headings[index].page for headings, matches in options for index in matches})
    return [], {"label": label, "status": "unresolved", "candidates": candidates[:8]}
