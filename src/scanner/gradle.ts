import fs from "node:fs";

export interface GradleModuleInfo {
  file: string;
  plugins: string[];
  namespace?: string;
  applicationId?: string;
  minSdk?: number;
  targetSdk?: number;
  compileSdk?: number;
  compose: boolean;
  dependencies: { config: string; coordinate: string }[];
}

const num = (s: string, re: RegExp) => {
  const m = s.match(re);
  return m ? Number(m[1]) : undefined;
};
const str = (s: string, re: RegExp) => s.match(re)?.[1];

const DEP_CONFIGS = [
  "implementation", "api", "kapt", "ksp", "annotationProcessor", "compileOnly", "runtimeOnly",
  "debugImplementation", "releaseImplementation", "testImplementation", "androidTestImplementation",
  "kaptTest", "kaptAndroidTest",
];

export function parseGradle(file: string, relPath: string): GradleModuleInfo {
  const src = fs
    .readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const plugins = new Set<string>();
  for (const m of src.matchAll(/\bid\s*\(?\s*['"]([^'"]+)['"]/g)) plugins.add(m[1]);
  for (const m of src.matchAll(/apply\s+plugin:\s*['"]([^'"]+)['"]/g)) plugins.add(m[1]);
  for (const m of src.matchAll(/\balias\(libs\.plugins\.([\w.]+)\)/g)) plugins.add(`libs.plugins.${m[1]}`);

  const deps: GradleModuleInfo["dependencies"] = [];
  const depRe = new RegExp(
    `\\b(${DEP_CONFIGS.join("|")})\\s*\\(?\\s*(?:platform\\()?\\s*` +
      `(?:['"]([^'"]+)['"]|(libs\\.[\\w.]+)|project\\(\\s*['"]([^'"]+)['"]\\s*\\))`,
    "g",
  );
  for (const m of src.matchAll(depRe)) {
    const coordinate = m[2] ?? m[3] ?? (m[4] ? `project:${m[4]}` : "");
    if (coordinate) deps.push({ config: m[1], coordinate });
  }
  return {
    file: relPath,
    plugins: [...plugins],
    namespace: str(src, /namespace\s*=?\s*['"]([^'"]+)['"]/),
    applicationId: str(src, /applicationId\s*=?\s*['"]([^'"]+)['"]/),
    minSdk: num(src, /minSdk(?:Version)?\s*=?\s*(\d+)/),
    targetSdk: num(src, /targetSdk(?:Version)?\s*=?\s*(\d+)/),
    compileSdk: num(src, /compileSdk(?:Version)?\s*=?\s*(\d+)/),
    compose: /compose\s*=?\s*true/.test(src) || deps.some((d) => d.coordinate.includes("compose")),
    dependencies: deps,
  };
}

/** Modules declared in settings.gradle(.kts), e.g. include ':app', ':core' */
export function parseSettingsModules(file: string): string[] {
  if (!fs.existsSync(file)) return [];
  const src = fs.readFileSync(file, "utf8");
  const out = new Set<string>();
  for (const line of src.split(/\r?\n/)) {
    if (!/^\s*include\b/.test(line)) continue;
    for (const m of line.matchAll(/['"]:?([^'"]+)['"]/g)) out.add(m[1].replace(/:/g, "/"));
  }
  return [...out];
}
