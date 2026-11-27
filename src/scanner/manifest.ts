import fs from "node:fs";

export interface ManifestComponent {
  kind: "activity" | "service" | "receiver" | "provider" | "application";
  name: string;
  exported?: string;
  intentFilters: { actions: string[]; categories: string[]; data: string[] }[];
  attrs: Record<string, string>;
}

export interface ManifestInfo {
  file: string;
  package?: string;
  permissions: string[];
  features: string[];
  components: ManifestComponent[];
}

const attrRe = /([\w:]+)\s*=\s*"([^"]*)"/g;

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(attrRe)) out[m[1]] = m[2];
  return out;
}

/** Regex-based AndroidManifest parser – good enough for inventory purposes (LLM reads the file anyway). */
export function parseManifest(file: string, relPath: string): ManifestInfo {
  const xml = fs.readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const info: ManifestInfo = { file: relPath, permissions: [], features: [], components: [] };
  const root = xml.match(/<manifest\b[^>]*>/);
  if (root) info.package = attrs(root[0])["package"];
  for (const m of xml.matchAll(/<uses-permission(?:-sdk-\d+)?\b[^>]*>/g)) {
    const n = attrs(m[0])["android:name"];
    if (n) info.permissions.push(n);
  }
  for (const m of xml.matchAll(/<uses-feature\b[^>]*>/g)) {
    const n = attrs(m[0])["android:name"];
    if (n) info.features.push(n);
  }
  const app = xml.match(/<application\b[^>]*>/);
  if (app) {
    const a = attrs(app[0]);
    info.components.push({ kind: "application", name: a["android:name"] ?? "", intentFilters: [], attrs: a });
  }
  const compRe = /<(activity|activity-alias|service|receiver|provider)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of xml.matchAll(compRe)) {
    const a = attrs(m[2]);
    const body = m[4] ?? "";
    const filters: ManifestComponent["intentFilters"] = [];
    for (const f of body.matchAll(/<intent-filter\b[^>]*>([\s\S]*?)<\/intent-filter>/g)) {
      const pick = (tag: string, key: string) =>
        [...f[1].matchAll(new RegExp(`<${tag}\\b[^>]*>`, "g"))]
          .map((x) => {
            const at = attrs(x[0]);
            return key === "*" ? Object.entries(at).map(([k, v]) => `${k}=${v}`).join(" ") : at[key];
          })
          .filter(Boolean) as string[];
      filters.push({ actions: pick("action", "android:name"), categories: pick("category", "android:name"), data: pick("data", "*") });
    }
    const kind = (m[1] === "activity-alias" ? "activity" : m[1]) as ManifestComponent["kind"];
    info.components.push({ kind, name: a["android:name"] ?? "", exported: a["android:exported"], intentFilters: filters, attrs: a });
  }
  return info;
}
