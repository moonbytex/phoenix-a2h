import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// works from src/ (tsx) and dist/ (tsc; prompts are read from src/prompts)
const PROMPT_DIRS = [path.resolve(here, "../prompts"), path.resolve(here, "../../src/prompts")];

export type PromptVars = Record<string, string | number | boolean | undefined>;

let defaults: PromptVars = {};
/** Workspace-wide variables (androidDir, shotsDir, harmonyDir …) available to every template. */
export function setPromptDefaults(vars: PromptVars): void {
  defaults = { ...vars };
}

/** Load src/prompts/<name>.md and substitute {{var}} placeholders. Unknown vars are left visible. */
export function renderPrompt(name: string, vars: PromptVars): string {
  const dir = PROMPT_DIRS.find((d) => fs.existsSync(path.join(d, `${name}.md`)));
  if (!dir) throw new Error(`Prompt template not found: ${name}.md`);
  const tpl = fs.readFileSync(path.join(dir, `${name}.md`), "utf8");
  return fillTemplate(tpl, { ...defaults, ...vars });
}

export function fillTemplate(tpl: string, vars: PromptVars): string {
  return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k: string) => {
    const v = vars[k];
    return v === undefined ? m : String(v);
  });
}
