"""Convert the two LAB references used by the Worker from Word to Markdown."""

import html
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile


NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def tag(name):
    return NS + name


def value(element, name, default=None):
    child = element.find(tag(name))
    return default if child is None else child.get(tag("val"), default)


def paragraph_text(paragraph):
    breaks = {tag("br"): "\n", tag("cr"): "\n", tag("tab"): "\t"}
    return "".join((node.text or "") if node.tag == tag("t") else breaks.get(node.tag, "")
                   for node in paragraph.iter())


def key(text):
    return "".join(char for char in unicodedata.normalize("NFKC", text)
                   if not char.isspace() and unicodedata.category(char) != "Cf")


def numbering(xml):
    abstracts = {node.get(tag("abstractNumId")): node for node in xml.findall(tag("abstractNum"))}
    definitions = {}
    for node in xml.findall(tag("num")):
        for level in abstracts[value(node, "abstractNumId")].findall(tag("lvl")):
            index = level.get(tag("ilvl"))
            override = next((item for item in node.findall(tag("lvlOverride"))
                             if item.get(tag("ilvl")) == index), None)
            start = value(level, "start", "1")
            if override is not None:
                start = value(override, "startOverride", start)
            definitions[node.get(tag("numId")), index] = (value(level, "numFmt"), int(start))
    return definitions


def render_table(table):
    rows = []
    merged = {}
    for row in table.findall(tag("tr")):
        cells = []
        next_merges = {}
        column = 0
        for cell in row.findall(tag("tc")):
            properties = cell.find(tag("tcPr"))
            width = 1 if properties is None else int(value(properties, "gridSpan", "1"))
            merge_property = None if properties is None else properties.find(tag("vMerge"))
            merge = None if merge_property is None else merge_property.get(tag("val"), "continue")
            paragraphs = [paragraph_text(p) for p in cell.findall(tag("p"))]
            content = "<br>".join(html.escape(text).replace("\n", "<br>") for text in paragraphs)
            if merge == "continue":
                previous = merged[column]
                previous[2] += 1
                if any(text.strip() for text in paragraphs):
                    previous[0] += "<br>" + content
                next_merges[column] = previous
            else:
                rendered = [content, width, 1]
                cells.append(rendered)
                if merge == "restart":
                    next_merges[column] = rendered
            column += width
        rows.append(cells)
        merged = next_merges
    lines = ["<table>"]
    for row in rows:
        cells = []
        for text, width, height in row:
            span = (f' colspan="{width}"' if width > 1 else "") + (f' rowspan="{height}"' if height > 1 else "")
            cells.append(f"<td{span}>{text}</td>")
        lines.append("<tr>" + "".join(cells) + "</tr>")
    return lines + ["</table>"]


def read_document(path):
    with ZipFile(path) as archive:
        body = ET.fromstring(archive.read("word/document.xml")).find(tag("body"))
        definitions = numbering(ET.fromstring(archive.read("word/numbering.xml")))
    blocks = []
    counters = defaultdict(int)
    for element in body:
        if element.tag == tag("tbl"):
            rows = ["".join(paragraph_text(p) for p in row.iter(tag("p"))) for row in element.findall(tag("tr"))]
            blocks.append((render_table(element), [*rows, "\n".join(rows)]))
        elif element.tag == tag("p"):
            raw = paragraph_text(element)
            if not key(raw):
                continue
            text = html.escape(raw.strip(), quote=False).replace("\n", "<br>")
            properties = element.find(tag("pPr"))
            list_properties = None if properties is None else properties.find(tag("numPr"))
            if list_properties is not None:
                item = value(list_properties, "numId"), value(list_properties, "ilvl", "0")
                form, start = definitions[item]
                if form not in ("bullet", "decimal"):
                    raise ValueError(f"Unsupported list format: {form}")
                marker = "-" if form == "bullet" else f"{start + counters[item]}."
                text = marker + " " + text
                counters[item] += 1
            elif not blocks:
                text = "# " + text
            elif ("\n" not in raw and len(raw) <= 38
                  and re.match(r"^\d{1,2}[.)]\s+\S", raw.strip())):
                text = "## " + text
            blocks.append(([text], [raw]))
    return blocks


def render(blocks):
    lines = []
    locations = []
    for block, _ in blocks:
        start = len(lines) + 1
        lines.extend(block)
        locations.append((start, len(lines)))
        lines.append("")
    return "\n".join(lines), locations


def excerpt_locations(blocks, locations, selections):
    by_anchor = defaultdict(list)
    for index, (_, anchors) in enumerate(blocks):
        for anchor in {key(text) for text in anchors}:
            by_anchor[anchor].append(index)
    excerpts = []
    for selection in selections:
        bounds = []
        for side in ("start", "end"):
            matches = by_anchor[key(selection[side])]
            next_text = selection.get(side + "Next")
            if next_text is not None:
                following = by_anchor[key(next_text)]
                matches = [index for index in matches if index + 1 in following]
            if len(matches) != 1:
                raise ValueError(f"Expected one source anchor for {selection['legacyLines']} {side}, found {len(matches)}")
            bounds.append(matches[0])
        start, end = bounds
        if start > end:
            raise ValueError(f"Reversed excerpt: {selection['legacyLines']}")
        excerpts.append({"legacyLines": selection["legacyLines"], "from": locations[start][0], "to": locations[end][1]})
    return excerpts


if __name__ == "__main__":
    references = Path(sys.argv[1])
    relation_text, _ = render(read_document(references / "합충형파해.docx"))
    blocks = read_document(references / "사주풀이 예시.docx")
    examples_text, locations = render(blocks)
    selections = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    print(json.dumps({
        "relations": relation_text,
        "examples": examples_text,
        "excerpts": excerpt_locations(blocks, locations, selections),
    }))
