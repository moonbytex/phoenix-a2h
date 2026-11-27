export type Lang = "kotlin" | "java" | "cpp" | "gradle" | "xml" | "aidl" | "other";

export interface SourceEntry {
  path: string; // posix, relative to android root
  module: string;
  pkg: string; // package / directory key (informational)
  lang: Lang;
  category: "code" | "layout" | "manifest" | "build" | "nav" | "xml-config";
  loc: number;
  bytes: number;
  tokensEst: number;
  sha1: string;
}

export interface ResourceEntry {
  path: string;
  groupId: string;
  ext: string;
  bytes: number;
}

export interface ResourceGroup {
  groupId: string;
  kind: "res" | "assets" | "other";
  resType?: string; // drawable / mipmap / values / raw / font ...
  dir: string; // representative dir (posix, with trailing /)
  variants: string[]; // e.g. qualifier dirs: values, values-zh, values-night
  ext: string[];
  count: number;
  totalBytes: number;
  samples: string[];
  keyCount?: number; // values/*.xml: total <string>/<color>/... entries
  referencedBy: string[];
}

export interface ProjectInfo {
  name: string;
  androidRoot: string;
  modules: string[];
  applicationId?: string;
  namespace?: string;
  minSdk?: number;
  targetSdk?: number;
  compose: boolean;
  langLoc: Record<string, number>;
  totalLoc: number;
  totalSourceFiles: number;
  totalResources: number;
  scannedAt: string;
}
