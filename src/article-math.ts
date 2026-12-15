import katex from "katex";

/** A run of article text: plain, or TeX between `$` or `$$` delimiters. */
export type MathPart = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean };

// `$$ … $$`, or `$ … $` with no space inside the delimiters and no digit right after the
// closing one, so prices such as "$5 and $10" stay text. A backslash escapes the next
// character: `\$` neither opens nor closes a formula, and `\\$` does close one.
// An opening `$` is escaped only after an odd run of backslashes.
const MATH_PATTERN = /(?<!(?:^|[^\\])(?:\\\\)*\\)\$\$((?:\\[\s\S]|[^\\])+?)\$\$|(?<!(?:^|[^\\])(?:\\\\)*\\)\$((?:\\.|[^\s$\\])(?:(?:\\.|[^$\\\n])*?(?:\\.|[^\s$\\]))?)\$(?!\d)/g;

const SKIPPED_ANCESTORS = "pre,code,script,style,textarea,math,svg,.katex";

export function splitMath(text: string): MathPart[] {
  const parts: MathPart[] = [];
  let last = 0;
  for (const match of text.matchAll(MATH_PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ kind: "text", text: text.slice(last, index) });
    const display = match[1] !== undefined;
    // Inline TeX already starts and ends without whitespace, so a trailing `\ ` keeps its space.
    const tex = display ? match[1].replace(/^\s+/, "").replace(/(?<!\\)\s+$/, "") : match[2];
    parts.push({ kind: "math", tex, display });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/**
 * MathML only: it needs no stylesheet or fonts, and survives the sanitizer, which strips `style`.
 * KaTeX adds no display wrapper in this mode, so display formulas get the one the CSS styles.
 */
function mathMarkup(tex: string, display: boolean): string | null {
  try {
    const markup = katex.renderToString(tex, { output: "mathml", displayMode: display, throwOnError: true, strict: "ignore" });
    return display ? `<span class="katex-display">${markup}</span>` : markup;
  } catch {
    return null;
  }
}

/**
 * Replaces `$…$` and `$$…$$` in sanitized article HTML with MathML. Code and TeX that
 * does not parse stay as written. A formula must sit inside one text node.
 */
export function renderArticleMath(html: string): string {
  if (!html.includes("$")) return html;
  const document = new DOMParser().parseFromString(html, "text/html");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text.data.includes("$") && !text.parentElement?.closest(SKIPPED_ANCESTORS)) targets.push(text);
  }

  let changed = false;
  for (const text of targets) {
    const parts = splitMath(text.data);
    const fragment = document.createDocumentFragment();
    let replaced = false;
    for (const part of parts) {
      const markup = part.kind === "math" ? mathMarkup(part.tex, part.display) : null;
      if (part.kind === "text" || markup === null) {
        const original = part.kind === "text" ? part.text : part.display ? `$$${part.tex}$$` : `$${part.tex}$`;
        fragment.append(document.createTextNode(original));
        continue;
      }
      const template = document.createElement("template");
      template.innerHTML = markup;
      fragment.append(template.content);
      replaced = true;
    }
    if (!replaced) continue;
    text.replaceWith(fragment);
    changed = true;
  }
  return changed ? document.body.innerHTML : html;
}
