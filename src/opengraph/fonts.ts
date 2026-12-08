import { readFile } from "node:fs/promises";

const FONT_SPECS = [
  { name: "Mona Sans", weight: 400, file: "MonaSans-400.ttf" },
  { name: "Mona Sans", weight: 600, file: "MonaSans-600.ttf" },
  { name: "Mona Sans", weight: 800, file: "MonaSans-800.ttf" },
  {
    name: "Mona Sans Expanded",
    weight: 700,
    file: "MonaSans-700-expanded.ttf",
  },
] as const;

const satoriFonts = await Promise.all(
  FONT_SPECS.map(async (spec) => ({
    name: spec.name,
    data: await readFile(
      new URL(`../assets/opengraph/fonts/${spec.file}`, import.meta.url),
    ),
    weight: spec.weight,
    style: "normal" as const,
  })),
);

export function getSatoriFonts(): Array<{
  name: string;
  data: Buffer;
  weight: number;
  style: "normal";
}> {
  return satoriFonts;
}
