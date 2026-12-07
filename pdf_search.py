"""Rank pages from Poppler's text layer using English words and CJK character n-grams."""

from collections import Counter
import math
import re
import unicodedata


HAN = "\u3400-\u9fff\uf900-\ufaff"
HANS = re.compile(f"[{HAN}]+")
HAN_SPACE = re.compile(f"(?<=[{HAN}])\\s+(?=[{HAN}])")
WORDS = re.compile(f"[{HAN}]+|[a-z][a-z0-9-]*|[0-9]{{3,}}")
QUESTION_WORDS = re.compile(r"在什么地方|从哪里找|在哪里|从何找|在哪一页|是什么关系|之间(?:的)?关系|(?:是)?什么|怎么|怎样|如何|哪里|哪些|哪一页|之间|[的与和及]")
STOP = set(
    "where when what how which does this that from with into find book page chapter answer "
    "什么 怎么 怎样 哪里 哪一 哪些 在哪 可以 能够 告诉 帮我 找找 出处 答案 这本 本书 有关 问题 "
    "是什么 怎么样 在哪里 找答案 为我 该去 哪一页".split()
)


def normalize(text):
    return HAN_SPACE.sub("", unicodedata.normalize("NFKC", text).casefold())


def terms(text):
    for word in WORDS.findall(normalize(text)):
        if HANS.fullmatch(word):
            for width in (2, 3):
                for start in range(len(word) - width + 1):
                    yield word[start:start + width]
        elif len(word) > 1:
            yield word


def snippet(text, weights, phrases):
    """Keep the paragraphs around the best local hit and a short preview from the hit."""
    compact = re.sub(r"[ \t]+", " ", text.strip())
    if len(compact) <= 260:
        return compact, " ".join(compact.split())[:170]

    best = 0
    highest = 0
    for offset in range(0, len(compact), 120):
        window = compact[offset:offset + 230]
        score = sum(weights.get(term, 0) for term in set(terms(window)))
        normalized = normalize(window)
        score += sum(weight for phrase, weight in phrases.items() if phrase in normalized)
        if score > highest:
            highest, best = score, offset
    start = max(0, best - 250)
    end = min(len(compact), best + 1300)
    evidence = ("…\n" if start else "") + compact[start:end] + ("\n…" if end < len(compact) else "")
    preview = " ".join(compact[best:best + 185].split())
    return evidence, preview


def rank_pages(pages, question, *, limit=6):
    cleaned = QUESTION_WORDS.sub(" · ", question)
    query = set(terms(cleaned)) - STOP
    if not query or not pages:
        return []
    counts = [Counter(terms(text)) for text in pages]
    lengths = [sum(count.values()) for count in counts]
    mean = sum(lengths) / len(pages) or 1
    weights = {}
    for term in query:
        frequency = sum(term in count for count in counts)
        if frequency:
            weight = math.log1p((len(pages) - frequency + 0.5) / (frequency + 0.5))
            weights[term] = weight * (1.35 if len(term) == 3 and HANS.fullmatch(term) else 1)

    normalized_pages = [normalize(text) for text in pages]
    phrases = {}
    for phrase in set(HANS.findall(normalize(cleaned))):
        if not 3 <= len(phrase) <= 12 or phrase in STOP:
            continue
        frequency = sum(phrase in text for text in normalized_pages)
        if frequency:
            phrases[phrase] = 6 * math.log1p((len(pages) - frequency + 0.5) / (frequency + 0.5))

    ranked = []
    for page, (count, length) in enumerate(zip(counts, lengths), 1):
        norm = 1.2 * (0.35 + 0.65 * length / mean)
        score = sum(
            weight * 2.2 * count[term] / (count[term] + norm)
            for term, weight in weights.items() if count[term]
        )
        for phrase, weight in phrases.items():
            hits = normalized_pages[page - 1].count(phrase)
            score += weight * hits / (hits + 0.55)
        if score:
            ranked.append((page, score))
    ranked.sort(key=lambda item: (-item[1], item[0]))

    selected = []
    for phrase in sorted(phrases, key=phrases.get, reverse=True):
        if len(selected) >= limit or any(phrase in normalized_pages[page - 1] for page in selected):
            continue
        candidates = [(page, score) for page, score in ranked if phrase in normalized_pages[page - 1]]
        page, _ = max(candidates, key=lambda item: (normalized_pages[item[0] - 1].count(phrase), item[1]))
        selected.append(page)
    selected.extend(page for page, _ in ranked if page not in selected)

    matches = []
    for page in selected[:limit]:
        evidence, preview = snippet(pages[page - 1], weights, phrases)
        matches.append({"page": page, "text": evidence, "preview": preview})
    return matches
