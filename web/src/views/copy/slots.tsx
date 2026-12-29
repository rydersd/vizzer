// A format code directly after its percent sign. "4% to" and "50 % der" are prose.
const CODE = /%(?:(\d+)\$)?[-+#0]*\d*(?:\.\d+)?(?:hh|ll|[hlqzt])?([@diouxXeEfFgGaAcs])|%%/g;

type Slot = { code: string; label: string };

/** Words of a text, with each value the app fills in named "text" or "number". */
export function splitSlots(text: string): (string | Slot)[] {
  const codes = [...text.matchAll(CODE)];
  const slots = codes.filter((match) => match[2]);
  // Without a value the text is shown as it is, so its percent signs are plain ones.
  if (!slots.length) return [text];
  const parts: (string | Slot)[] = [];
  let end = 0;
  let next = 1;
  for (const match of codes) {
    if (match.index > end) parts.push(text.slice(end, match.index));
    end = match.index + match[0].length;
    if (!match[2]) {
      parts.push("%");
      continue;
    }
    const position = match[1] ?? String(next++);
    const name = "@cs".includes(match[2]) ? "text" : "number";
    parts.push({ code: match[0], label: slots.length > 1 ? `${name} ${position}` : name });
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}

/** Only values, digits and signs: there is no word to translate. */
export const hasNoWords = (text: string) =>
  !splitSlots(text).some((part) => typeof part === "string" && /\p{L}/u.test(part));

export function SlotText({ text }: { text: string }) {
  return splitSlots(text).map((part, index) =>
    typeof part === "string" ? part : (
      <span className="copy-slot" title={part.code} key={index}>{part.label}</span>
    ),
  );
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
