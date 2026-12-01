import { readFileSync, writeFileSync } from "node:fs";

/** The readable text and the URLs in a downloaded page script (the hackathon page renders its tracks from JavaScript). */
const file = process.argv[2];
const source = readFileSync(file, "utf8");
const urls = [...new Set(source.match(/https?:\/\/[^"'`\s)\\]+/g) ?? [])];
const strings = [...source.matchAll(/"((?:[^"\\]|\\.){20,})"|`((?:[^`\\]|\\.){20,})`/g)]
  .map((match) => (match[1] ?? match[2]).replace(/\\n/g, " ").replace(/\\"/g, '"'))
  .filter((text) => /[A-Za-z]{3,} [A-Za-z]{2,}/.test(text) && !/(?:^|\s)(?:flex|grid|px-|py-|text-|bg-|rounded|border|hover:|md:|lg:|w-|h-|mt-|mb-|gap-|items-|justify-)/.test(text));
const out = [...urls, "=====", ...new Set(strings)].join("\n");
writeFileSync(process.argv[3], out);
console.log(`${urls.length} urls, ${new Set(strings).size} strings`);
