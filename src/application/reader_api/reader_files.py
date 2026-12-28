"""Read-only Markdown location and local image reference parsing."""

import re
import unicodedata


def heading_anchors(markdown):
    # This conservative subset has exactly the same IDs as V5's remark renderer.
    # For setext/front matter, nested markup or ambiguous headings, use offsets
    # only. Repeated plain headings are disambiguated by their global index.
    if re.search(r"(?m)^ {0,3}(?:[-=]{2,})\s*$", markdown):
        return []
    result = []
    offset = 0
    fence = None
    for line in markdown.splitlines(keepends=True):
        marker = re.match(r"^ {0,3}(`{3,}|~{3,})", line)
        if marker:
            if fence is None:
                fence = marker[1][0]
            elif marker[1][0] == fence:
                fence = None
        elif fence is None:
            if re.match(r"^\s*(?:>|[-+*]\s|\d+[.)]\s).*#", line):
                return []
            match = re.match(r"^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?\s*$", line)
            if match:
                text = match[1].strip()
                if any(char in text for char in "*_`[]<>\\&"):
                    return []
                slug = "".join(
                    char if unicodedata.category(char)[0] in "LN" else "\0"
                    for char in text
                )
                slug = re.sub("\0+", "-", slug)
                result.append((offset, f"section-{len(result)}-{slug}"))
        offset += len(line)
    return result


def location_index(markdown):
    tokens = list(re.finditer(r"\S+", markdown))
    normalized = " ".join(token[0] for token in tokens)
    offsets = []
    for token in tokens:
        if offsets:
            offsets.append(token.start() - 1)
        offsets.extend(range(token.start(), token.end()))
    return normalized, offsets, heading_anchors(markdown)


def locate(markdown, excerpt, index=None):
    normalized, offsets, headings = index or location_index(markdown)
    start = markdown.find(excerpt)
    if start >= 0:
        if markdown.find(excerpt, start + 1) >= 0:
            return None, None, ""
        end = start + len(excerpt)
        anchor = next(
            (anchor for offset, anchor in reversed(headings) if offset <= start), ""
        )
        return start, end, anchor
    # The original splitter folds whitespace. Match only a unique sequence of
    # non-whitespace characters and retain offsets into the actual full text.
    needle = " ".join(excerpt.split())
    start = normalized.find(needle)
    if not needle or start < 0 or normalized.find(needle, start + 1) >= 0:
        return None, None, ""
    end = offsets[start + len(needle) - 1] + 1
    start = offsets[start]
    anchor = next(
        (anchor for offset, anchor in reversed(headings) if offset <= start), ""
    )
    return start, end, anchor


def image_references(markdown):
    refs = {
        m[1].casefold(): m[2]
        for m in re.finditer(r"^\s{0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?", markdown, re.M)
    }
    paths = [
        m[1]
        for m in re.finditer(r"!\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+[^)]*)?\)", markdown)
    ]
    for match in re.finditer(r"!\[([^\]]*)\]\[([^\]]*)\]", markdown):
        key = (match[2] or match[1]).casefold()
        if key in refs:
            paths.append(refs[key])
    return sorted(set(paths))
