/** A time-of-death bin label, short enough for one line on a phone (9 December 2026): "< 5 min" → "<5m", "1–3 h" → "1–3h", "> 7 d" → ">7d". */
export const binShort = (label: string) =>
  label.replace(/ ?min\b/g, "m").replace(/ ([hd])\b/g, "$1").replace(/^([<>]) /, "$1").replace(/-/g, "–");
