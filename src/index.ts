import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-nvd-cpes";
const VERSION = "0.1.0";
const SUBJECT_KIND = "nvd.cpe";
const DEFAULT_API_URL = "https://services.nvd.nist.gov/rest/json/cpes/2.0";
const DEFAULT_SEARCH_URL = "https://nvd.nist.gov/products/cpe/search/results";

interface Config {
  apiUrl: string;
  searchUrl: string;
  keyword: string;
  apiKey?: string;
  query?: string;
  limit: number;
}

interface NvdCpeTitle {
  title?: string;
  lang?: string;
}

interface NvdCpeReference {
  ref?: string;
  type?: string;
}

interface NvdCpeDeprecatedBy {
  cpeName?: string;
  cpeNameId?: string;
}

interface NvdCpe {
  deprecated?: boolean;
  cpeName?: string;
  cpeNameId?: string;
  lastModified?: string;
  created?: string;
  titles?: NvdCpeTitle[];
  refs?: NvdCpeReference[];
  deprecatedBy?: NvdCpeDeprecatedBy[];
}

interface NvdCpeProduct {
  cpe: NvdCpe;
}

interface NvdCpeResponse {
  resultsPerPage?: number;
  startIndex?: number;
  totalResults?: number;
  format?: string;
  version?: string;
  timestamp?: string;
  products?: NvdCpeProduct[];
}

interface ParsedCpeName {
  part?: string;
  vendor?: string;
  product?: string;
  version?: string;
  update?: string;
  edition?: string;
  language?: string;
  swEdition?: string;
  targetSw?: string;
  targetHw?: string;
  other?: string;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readRequiredKeyword(raw: string | undefined): string {
  const keyword = raw?.trim();
  if (!keyword) throw new Error("NVD_CPE_KEYWORD is required");
  return keyword;
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("NVD_CPE_API_URL"), DEFAULT_API_URL),
    searchUrl: normalizeBaseUrl(optionalEnv("NVD_CPE_SEARCH_URL"), DEFAULT_SEARCH_URL),
    keyword: readRequiredKeyword(optionalEnv("NVD_CPE_KEYWORD")),
    apiKey: optionalEnv("NVD_CPE_API_KEY"),
    query: optionalEnv("NVD_CPE_QUERY"),
    limit: readPositiveInt(optionalEnv("NVD_CPE_LIMIT"), 20, 500),
  };
}

function listPath(config: Pick<Config, "keyword" | "limit">): string {
  const params = new URLSearchParams({
    keywordSearch: config.keyword,
    resultsPerPage: String(Math.min(config.limit, 500)),
  });
  return `?${params.toString()}`;
}

function getPath(cpeNameId: string): string {
  const params = new URLSearchParams({ cpeNameId: cpeNameId.trim().toUpperCase() });
  return `?${params.toString()}`;
}

function cpeSubjectId(cpe: NvdCpe): string {
  const cpeNameId = cpe.cpeNameId?.trim().toUpperCase();
  if (!cpeNameId) throw new Error("NVD CPE product is missing cpeNameId");
  return `${SUBJECT_KIND}:${cpeNameId}`;
}

function parseCpeSubjectId(id: string): string {
  if (!id.startsWith(`${SUBJECT_KIND}:`)) {
    if (id.trim()) return id.trim().toUpperCase();
    throw new Error(`expected id '${SUBJECT_KIND}:<cpe-name-id>', got '${id}'`);
  }
  const cpeNameId = id.slice(`${SUBJECT_KIND}:`.length).trim().toUpperCase();
  if (!cpeNameId) throw new Error(`expected id '${SUBJECT_KIND}:<cpe-name-id>', got '${id}'`);
  return cpeNameId;
}

function toIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`;
  const millis = Date.parse(normalized);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function englishTitle(cpe: NvdCpe): string | undefined {
  return cpe.titles?.find((title) => title.lang === "en")?.title ?? cpe.titles?.[0]?.title;
}

function parseCpeName(cpeName: string | undefined): ParsedCpeName {
  if (!cpeName?.startsWith("cpe:2.3:")) return {};
  const parts = cpeName.split(":");
  return {
    part: parts[2],
    vendor: parts[3],
    product: parts[4],
    version: parts[5],
    update: parts[6],
    edition: parts[7],
    language: parts[8],
    swEdition: parts[9],
    targetSw: parts[10],
    targetHw: parts[11],
    other: parts[12],
  };
}

function normalizeCpeComponent(value: string | undefined): string | undefined {
  if (!value || value === "*" || value === "-") return undefined;
  return value;
}

function nativeStatus(cpe: NvdCpe): string {
  return cpe.deprecated ? "deprecated" : "active";
}

function statusFromCpe(cpe: NvdCpe): SubjectStatus {
  return cpe.deprecated ? "cancelled" : "ready";
}

function priorityFromCpe(cpe: NvdCpe): number {
  return cpe.deprecated ? 2 : 3;
}

function partLabel(part: string | undefined): string {
  if (part === "a") return "application";
  if (part === "o") return "operating-system";
  if (part === "h") return "hardware";
  return part ?? "unknown";
}

function labelsFromCpe(cpe: NvdCpe): string[] {
  const parsed = parseCpeName(cpe.cpeName);
  const labels = new Set<string>(["nvd", "cpe", nativeStatus(cpe), `part:${partLabel(parsed.part)}`]);
  const vendor = normalizeCpeComponent(parsed.vendor);
  const product = normalizeCpeComponent(parsed.product);
  const version = normalizeCpeComponent(parsed.version);
  if (vendor) labels.add(`vendor:${vendor}`);
  if (product) labels.add(`product:${product}`);
  if (version) labels.add(`version:${version}`);
  return [...labels];
}

function searchUrl(config: Config, cpe: NvdCpe): string {
  const keyword = cpe.cpeName ?? englishTitle(cpe) ?? config.keyword;
  const params = new URLSearchParams({
    keyword,
    namingFormat: "2.3",
    orderBy: "CPEURI",
    status: "FINAL,DEPRECATED",
  });
  return `${config.searchUrl}?${params.toString()}`;
}

function subjectFromCpe(config: Config, cpe: NvdCpe, fetchedAt = new Date().toISOString()): Subject {
  const parsed = parseCpeName(cpe.cpeName);
  const timestamp = toIso(cpe.lastModified) ?? toIso(cpe.created) ?? fetchedAt;
  const title = englishTitle(cpe) ?? cpe.cpeName ?? cpe.cpeNameId ?? "NVD CPE";
  return {
    id: cpeSubjectId(cpe),
    kind: SUBJECT_KIND,
    title: `NVD CPE ${title}`,
    description: `NVD Common Platform Enumeration product dictionary entry for ${title}.`,
    status: statusFromCpe(cpe),
    created_at: toIso(cpe.created) ?? timestamp,
    updated_at: timestamp,
    labels: labelsFromCpe(cpe),
    assignee: normalizeCpeComponent(parsed.vendor),
    url: searchUrl(config, cpe),
    native_status: nativeStatus(cpe),
    priority: priorityFromCpe(cpe),
    custom: {
      cpe_name_id: cpe.cpeNameId,
      cpe_name: cpe.cpeName,
      title,
      deprecated: Boolean(cpe.deprecated),
      created: cpe.created,
      last_modified: cpe.lastModified,
      part: partLabel(parsed.part),
      vendor: normalizeCpeComponent(parsed.vendor),
      product: normalizeCpeComponent(parsed.product),
      version: normalizeCpeComponent(parsed.version),
      update: normalizeCpeComponent(parsed.update),
      edition: normalizeCpeComponent(parsed.edition),
      language: normalizeCpeComponent(parsed.language),
      sw_edition: normalizeCpeComponent(parsed.swEdition),
      target_sw: normalizeCpeComponent(parsed.targetSw),
      target_hw: normalizeCpeComponent(parsed.targetHw),
      other: normalizeCpeComponent(parsed.other),
      references: cpe.refs,
      deprecated_by: cpe.deprecatedBy,
      api_url: `${config.apiUrl}${getPath(cpe.cpeNameId ?? "")}`,
      search_url: searchUrl(config, cpe),
      raw: cpe,
    },
  };
}

function matchesConfiguredFilters(config: Config, cpe: NvdCpe): boolean {
  if (!config.query) return true;
  const parsed = parseCpeName(cpe.cpeName);
  const needle = config.query.toLowerCase();
  const haystack = [
    cpe.cpeNameId,
    cpe.cpeName,
    englishTitle(cpe),
    nativeStatus(cpe),
    parsed.part,
    parsed.vendor,
    parsed.product,
    parsed.version,
    ...(cpe.refs ?? []).map((reference) => `${reference.ref ?? ""} ${reference.type ?? ""}`),
    ...(cpe.deprecatedBy ?? []).map((replacement) => `${replacement.cpeNameId ?? ""} ${replacement.cpeName ?? ""}`),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, cpe: NvdCpe, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, cpe)) return false;
  const subject = subjectFromCpe(config, cpe);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class NvdCpesClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`,
    };
    if (this.config.apiKey) headers.apiKey = this.config.apiKey;
    const response = await fetch(`${this.config.apiUrl}${path}`, { headers });
    const text = await response.text();
    if (!response.ok) throw new Error(`NVD CPE API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<NvdCpe[]> {
    const response = await this.requestJson<NvdCpeResponse>(listPath(this.config));
    return (response.products ?? []).map((product) => product.cpe);
  }

  async get(cpeNameId: string): Promise<NvdCpe> {
    const response = await this.requestJson<NvdCpeResponse>(getPath(cpeNameId));
    const match = (response.products ?? []).find((candidate) => candidate.cpe.cpeNameId?.toUpperCase() === cpeNameId.toUpperCase());
    if (!match) throw new Error(`NVD CPE not found: ${cpeNameId}`);
    return match.cpe;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: NvdCpesClient; config: Config } | null = null;
  const runtime = (): { client: NvdCpesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new NvdCpesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const cpes = await client.list();
      return {
        subjects: cpes.filter((cpe) => matchesFilters(config, cpe, params)).slice(0, config.limit).map((cpe) => subjectFromCpe(config, cpe)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromCpe(config, await client.get(parseCpeSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["active", "deprecated"],
        status_dispatch_hints: [
          { native_status: "active", status: "ready" },
          { native_status: "deprecated", status: "cancelled" },
        ],
        custom_fields: ["cpe_name_id", "cpe_name", "title", "deprecated", "created", "last_modified", "part", "vendor", "product", "version", "update", "edition", "language", "sw_edition", "target_sw", "target_hw", "other", "references", "deprecated_by", "api_url", "search_url", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export { NvdCpesClient, cpeSubjectId, englishTitle, getPath, labelsFromCpe, listPath, matchesConfiguredFilters, matchesFilters, nativeStatus, parseCpeName, parseCpeSubjectId, priorityFromCpe, searchUrl, statusFromCpe, subjectFromCpe, toIso };

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "NVD CPE product dictionary subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "NVD_CPE_KEYWORD", description: "Keyword used to query the NVD CPE API, for example openssl, nginx, or windows.", required: true },
    { name: "NVD_CPE_API_URL", description: `Optional NVD CPE API URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "NVD_CPE_SEARCH_URL", description: `Optional NVD CPE search URL base. Defaults to ${DEFAULT_SEARCH_URL}.`, required: false },
    { name: "NVD_CPE_API_KEY", description: "Optional NVD API key for higher rate limits.", required: false },
    { name: "NVD_CPE_QUERY", description: "Optional local text query applied to list calls.", required: false },
    { name: "NVD_CPE_LIMIT", description: "Optional list page size from 1 to 500. Defaults to 20.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
