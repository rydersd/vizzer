// The same codes as _SPECIFIER in copy_wording.py: position, named value, width, precision, type.
const CODE =
  /%(?:([1-9]\d*)\$)?(?:(#@[\p{L}\p{N}_.-]+@)|[-+ #0']*(\*(?:[1-9]\d*\$)?|[1-9]\d*)?(?:\.(\*(?:[1-9]\d*\$)?|\d*))?(?:hh|ll|[hljztLq])?([@diuoxXfFeEgGaAcCsSpnDUO]))/uy;

type Slot = { code: string; label: string };

/** Words of a text, with each value the app fills in named "text" or "number". */
export function splitSlots(text: string): (string | Slot)[] {
  const found: { index: number; code: string; name: string; position: string }[] = [];
  const percents: number[] = [];
  let next = 1;
  for (let index = text.indexOf("%"); index >= 0; index = text.indexOf("%", index)) {
    if (text[index + 1] === "%") {
      percents.push(index);
      index += 2;
      continue;
    }
    CODE.lastIndex = index;
    const match = CODE.exec(text);
    const after = match ? text.slice(index + match[0].length) : "";
    // "4% to" and "50 % der" are prose, "Count: % d" is not.
    if (!match || (/^% +[A-Za-z]+$/.test(match[0]) && (/\p{Nd}\s*$/u.test(text.slice(0, index)) || /^\p{L}/u.test(after)))) {
      index += 1;
      continue;
    }
    // A width or precision of * takes a value of its own.
    next += [match[3], match[4]].filter((size) => size === "*").length;
    const name = match[2] || !"@cCsS".includes(match[5]) ? "number" : "text";
    found.push({ index, code: match[0], name, position: match[1] ?? String(next++) });
    index += match[0].length;
  }
  // Without a value the text is shown as it is, so its percent signs are plain ones.
  if (!found.length) return [text];
  const parts: (string | Slot)[] = [];
  let end = 0;
  const words = (to: number) => {
    let part = "";
    for (const percent of percents.filter((at) => at >= end && at < to)) {
      part += text.slice(end, percent + 1);
      end = percent + 2;
    }
    part += text.slice(end, to);
    if (part) parts.push(part);
  };
  for (const { index, code, name, position } of found) {
    words(index);
    parts.push({ code, label: found.length > 1 ? `${name} ${position}` : name });
    end = index + code.length;
  }
  words(text.length);
  return parts;
}

/** The first characters of a text. A value counts as its label and is never cut. */
export function shorten(parts: (string | Slot)[], limit: number): (string | Slot)[] {
  const kept: (string | Slot)[] = [];
  for (const part of parts) {
    const letters = Array.from(typeof part === "string" ? part : part.label);
    if (letters.length > limit) return [...kept, typeof part === "string" ? letters.slice(0, limit).join("") + "…" : "…"];
    kept.push(part);
    limit -= letters.length;
  }
  return kept;
}

/** Only values, digits and signs: there is no word to translate. */
export const hasNoWords = (text: string) =>
  !splitSlots(text).some((part) => typeof part === "string" && /\p{L}/u.test(part));

export function SlotText({ text, limit = Infinity }: { text: string; limit?: number }) {
  return shorten(splitSlots(text), limit).map((part, index) =>
    typeof part === "string" ? part : (
      <span className="copy-slot" lang="en" title={part.code} key={index}>{part.label}</span>
    ),
  );
}

/** The wording in its own language, or "Missing" in the page's. */
export function Words({ text, language }: { text?: string; language: string }) {
  return text ? <span lang={language}><SlotText text={text} /></span> : "Missing";
}

export function SlotLegend({ text }: { text: string }) {
  const slots = splitSlots(text).filter((part) => typeof part !== "string");
  if (!slots.length) return null;
  return (
    <small className="copy-note">
      The app fills in{" "}
      {slots.map(({ code, label }, index) => (
        <span key={index}>
          {index ? ", " : ""}<code>{code}</code> (<span className="copy-slot">{label}</span>)
        </span>
      ))}
      . Keep {slots.length > 1 ? "these codes" : "this code"} in every language.
    </small>
  );
}
