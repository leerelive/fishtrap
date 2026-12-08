/** Pure text-layout heuristics. Coordinates are PDF page coordinates, not screen pixels. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

export function splitText(text, maxChars = 1600) {
  if (!Number.isInteger(maxChars) || maxChars < 1) throw new RangeError('maxChars must be positive');
  let rest = String(text || '').replace(/\s+/g, ' ').trim();
  const chunks = [];
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars + 1);
    const sentenceEnds = [...window.matchAll(/[.!?。！？;；](?=\s)/g)].map((match) => match.index + 1);
    let cut = sentenceEnds.filter((end) => end >= maxChars * 0.45).pop();
    if (!cut) cut = window.lastIndexOf(' ', maxChars);
    if (!cut || cut < maxChars * 0.3) cut = maxChars;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function union(a, b) {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

function joinItems(items) {
  let text = '';
  let previous;
  for (const item of items) {
    const gap = previous ? item.x - previous.right : 0;
    const needsSpace = previous && !/\s$/.test(text) && !/^\s|^[,.;:!?%)\]}]/.test(item.text)
      && !/[([{]$/.test(text) && (gap > Math.min(previous.h, item.h) * 0.12 || previous.spaceAfter);
    text += (needsSpace ? ' ' : '') + item.text;
    previous = item;
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Assemble text items into approximate paragraphs, preserving two-column reading order.
 * Repeated large gaps around the page center identify a gutter; full-width headings
 * divide the page into vertical bands. Tables, rotated text and complex magazine
 * layouts remain heuristic and may need manual selection.
 */
export function assembleTextBlocks(items, { pageWidth = 612, maxChars = 1600 } = {}) {
  const spans = [];
  for (const [index, item] of (items || []).entries()) {
    if (typeof item.str !== 'string' || !item.str.trim() || !Array.isArray(item.transform)) continue;
    const [a, b, c, d, x, y] = item.transform;
    if (![a, b, c, d, x, y].every(Number.isFinite)) continue;
    const h = Math.max(1, Math.abs(item.height || 0), Math.hypot(c, d), Math.hypot(a, b));
    const width = Math.max(0, Number.isFinite(item.width) ? Math.abs(item.width) : item.str.length * h * 0.5);
    spans.push({ text: item.str, x, y, h, right: x + width, index, spaceAfter: item.hasEOL,
      bbox: [x, y - h * 0.22, x + width, y + h * 0.85] });
  }
  if (!spans.length) return [];
  const typicalHeight = median(spans.map((span) => span.h)) || 12;
  spans.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const span of spans) {
    let row = rows.at(-1);
    if (!row || Math.abs(row.y - span.y) > Math.max(2, Math.min(row.h, span.h) * 0.35)) {
      row = { y: span.y, h: span.h, items: [] };
      rows.push(row);
    }
    row.items.push(span);
  }
  const fragments = [];
  const gutterCandidates = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let group = [];
    const emit = () => {
      if (!group.length) return;
      fragments.push({ text: joinItems(group), x: group[0].x, y: row.y,
        h: median(group.map((span) => span.h)), right: Math.max(...group.map((span) => span.right)),
        bbox: group.map((span) => span.bbox).reduce(union), itemIndices: group.map((span) => span.index) });
      group = [];
    };
    for (const span of row.items) {
      const previous = group.at(-1);
      if (previous) {
        const gap = span.x - previous.right;
        if (gap > Math.max(18, typicalHeight * 2, pageWidth * 0.035)) {
          if (gap > pageWidth * 0.06 && previous.right < pageWidth * 0.66 && span.x > pageWidth * 0.34) {
            gutterCandidates.push((previous.right + span.x) / 2);
          }
          emit();
        }
      }
      group.push(span);
    }
    emit();
  }
  const gutter = gutterCandidates.length >= 2 ? median(gutterCandidates) : null;
  let ordered;
  if (gutter !== null) {
    const wide = fragments.filter((line) => line.x < gutter && line.right > gutter);
    const columns = fragments.filter((line) => !wide.includes(line));
    const sortLines = (a, b) => b.y - a.y || a.x - b.x;
    wide.sort(sortLines);
    ordered = [];
    let ceiling = Infinity;
    const appendBand = (floor) => {
      const band = columns.filter((line) => line.y <= ceiling && line.y > floor);
      ordered.push(...band.filter((line) => line.right <= gutter).sort(sortLines).map((line) => ({ ...line, column: 'left' })),
        ...band.filter((line) => line.right > gutter).sort(sortLines).map((line) => ({ ...line, column: 'right' })));
    };
    for (const line of wide) {
      appendBand(line.y);
      ordered.push({ ...line, column: 'wide' });
      ceiling = line.y;
    }
    appendBand(-Infinity);
  } else ordered = fragments.map((line) => ({ ...line, column: 'single' }));

  const paragraphs = [];
  let paragraph;
  let previous;
  for (const line of ordered) {
    if (!line.text) continue;
    const gap = previous ? previous.y - line.y : 0;
    const breakBefore = !paragraph || previous.column !== line.column || gap < -1
      || gap > Math.max(previous.h, line.h) * 1.8
      || (Math.abs(previous.y - line.y) < 2 && line.x - previous.right > typicalHeight * 2)
      || Math.abs(previous.h - line.h) > typicalHeight * 0.3
      || (line.x - paragraph.x > typicalHeight * 1.2 && /[.!?。！？]$/.test(previous.text));
    if (breakBefore) {
      paragraph = { text: line.text, bbox: [...line.bbox], itemIndices: [...line.itemIndices], x: line.x };
      paragraphs.push(paragraph);
    } else {
      paragraph.text += ' ' + line.text;
      paragraph.bbox = union(paragraph.bbox, line.bbox);
      paragraph.itemIndices.push(...line.itemIndices);
    }
    previous = line;
  }
  return paragraphs.flatMap((paragraph) => splitText(paragraph.text, maxChars).map((text) => ({
    text, bbox: paragraph.bbox, itemIndices: paragraph.itemIndices
  })));
}
