import fs from "node:fs";
import path from "node:path";
import type { ResourceEntry, ResourceGroup } from "./types.js";

/** Where a resource file lives, derived purely from its path. */
interface ResLoc {
  kind: ResourceGroup["kind"];
  key: string; // grouping key
  dir: string;
  variant: string;
  resType?: string;
}

/**
 * Classify a resource path (posix, relative to android root).
 * - res/<type>[-qualifiers]/file   → group per (module, type); qualifier dirs become variants
 * - assets/<top>/**                → group per (module, top-level asset dir) – e.g. 7552 pronunciations in assets/pron/a..z
 * - assets/<file>                  → group per (module, ext)
 */
export function classifyResource(rel: string): ResLoc | undefined {
  const parts = rel.split("/");
  const resIdx = parts.lastIndexOf("res");
  const assetsIdx = parts.indexOf("assets");
  if (assetsIdx >= 0 && (resIdx < 0 || assetsIdx < resIdx)) {
    const base = parts.slice(0, assetsIdx + 1).join("/");
    const rest = parts.slice(assetsIdx + 1);
    if (rest.length > 1) {
      return { kind: "assets", key: `${base}/${rest[0]}`, dir: `${base}/${rest[0]}/`, variant: rest[0] };
    }
    const ext = path.extname(rest[0]).toLowerCase() || "(none)";
    return { kind: "assets", key: `${base}/*${ext}`, dir: `${base}/`, variant: ext };
  }
  if (resIdx >= 0 && parts.length - resIdx === 3) {
    const base = parts.slice(0, resIdx + 1).join("/");
    const qdir = parts[resIdx + 1];
    const resType = qdir.split("-")[0];
    return { kind: "res", key: `${base}/${resType}`, dir: `${base}/${resType}/`, variant: qdir, resType };
  }
  return undefined;
}

export function isResourcePath(rel: string): boolean {
  return classifyResource(rel) !== undefined;
}

function countValueKeys(file: string): number {
  try {
    const xml = fs.readFileSync(file, "utf8");
    return (xml.match(/<(string|color|dimen|bool|integer|item|style|plurals|string-array|integer-array|array|declare-styleable|attr)\b/g) ?? []).length;
  } catch {
    return 0;
  }
}

export interface GroupBuildInput {
  androidRoot: string;
  files: string[]; // posix relative resource paths
  codeTexts: { path: string; text: string }[];
}

export function buildResourceGroups(input: GroupBuildInput): { groups: ResourceGroup[]; entries: ResourceEntry[] } {
  const byKey = new Map<string, { loc: ResLoc; files: string[] }>();
  for (const f of input.files) {
    const loc = classifyResource(f);
    if (!loc) continue;
    const g = byKey.get(loc.key) ?? { loc, files: [] };
    g.files.push(f);
    byKey.set(loc.key, g);
  }
  const keys = [...byKey.keys()].sort();
  const groups: ResourceGroup[] = [];
  const entries: ResourceEntry[] = [];
  keys.forEach((key, i) => {
    const { loc, files } = byKey.get(key)!;
    const groupId = `RG-${String(i + 1).padStart(3, "0")}`;
    let totalBytes = 0;
    let keyCount = 0;
    const exts = new Set<string>();
    const variants = new Set<string>();
    for (const f of files) {
      const abs = path.join(input.androidRoot, f);
      const bytes = fs.statSync(abs).size;
      totalBytes += bytes;
      const ext = path.extname(f).toLowerCase();
      exts.add(ext || "(none)");
      const vloc = classifyResource(f)!;
      variants.add(vloc.variant);
      if (loc.resType === "values") keyCount += countValueKeys(abs);
      entries.push({ path: f, groupId, ext, bytes });
    }
    groups.push({
      groupId,
      kind: loc.kind,
      resType: loc.resType,
      dir: loc.dir,
      variants: [...variants].sort(),
      ext: [...exts].sort(),
      count: files.length,
      totalBytes,
      samples: pickSamples(files, 5),
      keyCount: loc.resType === "values" ? keyCount : undefined,
      referencedBy: findReferences(loc, files, input.codeTexts),
    });
  });
  return { groups, entries };
}

function pickSamples(files: string[], n: number): string[] {
  if (files.length <= n) return files.map((f) => path.posix.basename(f));
  const step = files.length / n;
  return Array.from({ length: n }, (_, i) => path.posix.basename(files[Math.floor(i * step)]));
}

/** Heuristic clues only: which code files mention this group (R.<type>., @type/, asset dir names). */
function findReferences(loc: ResLoc, files: string[], code: { path: string; text: string }[]): string[] {
  const needles: string[] = [];
  if (loc.kind === "res" && loc.resType) {
    if (loc.resType === "values") needles.push("R.string.", "R.color.", "R.dimen.", "stringResource(", "@string/", "@color/");
    else needles.push(`R.${loc.resType}.`, `@${loc.resType}/`);
  } else if (loc.kind === "assets") {
    if (loc.variant.startsWith(".")) {
      for (const f of files.slice(0, 50)) needles.push(path.posix.basename(f));
    } else {
      needles.push(`"${loc.variant}/`, `"${loc.variant}"`, `/${loc.variant}/`, `'${loc.variant}/`);
    }
  }
  const out: string[] = [];
  for (const c of code) {
    if (needles.some((n) => c.text.includes(n))) out.push(c.path);
    if (out.length >= 30) break;
  }
  return out;
}
