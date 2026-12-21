// Single source for the public checker API and its same-origin browser client.
import { readFileSync, writeFileSync } from "node:fs";
import { profiles } from "../docs/check-profiles.js";
const { version } = JSON.parse(readFileSync("package.json"));
const str = { type: "string" },
  bool = { type: "boolean" };
const array = (items) => ({ type: "array", items });
const oneOf = (values) => ({ type: "string", enum: values });
const nullable = { type: ["string", "null"] };
const ref = (name) => ({ $ref: "#/components/schemas/" + name });
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
});
const states = object(
  Object.fromEntries(
    [
      "ad_storage",
      "analytics_storage",
      "ad_user_data",
      "ad_personalization",
    ].map((k) => [k, oneOf(["granted", "denied"])]),
  ),
  [],
);
const stores = (type) => object(Object.fromEntries(
  ["cookie", "localStorage", "sessionStorage", "indexedDB"].map(key => [key, type]),
));
const event = (kind, basis, fields, required = Object.keys(fields)) => object(
  { t: {type: "integer", minimum: 0}, kind: {const: kind}, basis: oneOf(basis), ...fields },
  ["t","kind","basis",...required],
);
const ms = {type:"integer",minimum:0,maximum:3600000};
const counts = {type:"object", additionalProperties:{type:"integer",minimum:0}};
const schemas = {
  PageState:object({requests:array(str),storage:array(str),writes:array(str),incompleteStores:array(str),recordedChoice:str,cmp:str,gcs:array(str)},["requests","storage","writes","gcs"]),
  DeepRun: object({
    truncated:bool,
    scenario:str, observed:bool, reason:str, requests:array(str), storage:array(str),
    incompleteStores:array(str), finalBoundary:bool, writes:array(str), gcs:array(str), recordedChoice:str, elapsedMs:ms,
  },["scenario","observed","requests","storage","writes","gcs"]),
  Lifecycle: object({
    store:oneOf(["cookie","localStorage","sessionStorage","indexedDB"]),vendor:str,
    action:oneOf(["created","expiry-extended","retained","deleted","setter-attempt","delete-attempt","read"]),
    writer:str, writerKind:oneOf(["first-party","tag-manager","vendor"]),ms,
  },["store","vendor","action"]),
  ReplayEvent: { oneOf: [
    event("request", ["observed"], {
      vendor: str, resource: oneOf(["script","xhr","fetch","ping","image","other"]),
      outcome: oneOf(["attempted","delivered"]),
    }),
    event("action", ["simulated"], {
      action: oneOf(["load","accept","reject","partial","reopen","withdraw","reload"]),
      applied: bool,
    }),
    event("signal", ["observed","simulated"], {
      signal: oneOf(["google-default","google-update","google-gcs","gpc"]),
      states, gcs: str,
    }, ["signal"]),
    event("storage", ["inferred"], {
      checkpoint: str, stores: stores(array(str)), added: stores(array(str)),
      removed: stores(array(str)), unrecognized: stores({type: "integer",minimum:0}),
    }),
  ] },
  Replay: object({
    version: {const:1}, mode: {const:"simulation"}, clock: {const:"relative-ms"},
    truncated: bool, events: {...array(ref("ReplayEvent")),maxItems:200},
  }),
  CheckerConfig: object({ ai: object({provider:str,available:bool}), siteKey: nullable, dashboard: nullable, runners: array(oneOf(["eu","asia","us"])) }, ["siteKey","dashboard"]),
  CheckInput: object(
    {
      url: { ...str, format: "uri", pattern: "^https://", maxLength: 2048 },
      approved: { const: true },
      ai: bool,
      journey: bool,
      pages: {...bool,description:"Compare up to three recognized linked public page types on desktop. Requires journey."},
      extended: bool,
      deep: { ...bool, description: "Requires journey. Includes follow-ups and bounded extra visits." },
      share: bool,
      runner: oneOf(["eu","asia","us"]),
      region: oneOf(Object.keys(profiles)),
      gpc: bool,
      token: { ...str, maxLength: 2048 },
    },
    ["url", "approved"],
  ),
  Observation: object(
    {
      scenario: str,
      replay: ref("Replay"),
      observed: bool,
      followUp: object({
        kind:oneOf(["reload","navigate","scroll","return"]), observed:bool,
        requests:array(str),storage:array(str),widgets:array(oneOf(["video","map","booking"])),
        persisted:{type:["boolean","null"]},
      }),
      observations: object({
        actionUpdate: states,
        forensics:object({requests:array(object({vendor:str,ms,kind:str,identifiers:array(str),consentOrder:str})),truncated:bool,
          banner:object({cmp:str,purposes:array(str),accept:bool,reject:bool,settings:bool,rejectSmaller:bool,clipped:bool,preselected:bool},["cmp"])},["requests","truncated"]),
        incompleteStores:array(str), lifecycle:array(ref("Lifecycle")),
        timing:object({finalBoundary:bool,elapsedMs:ms,actionStartMs:ms,actionEndMs:ms,requests:array(object({vendor:str,ms}))},["elapsedMs","requests"]),
        indicators: array(oneOf(["custom-queue","ads-data-redaction","url-passthrough","wait-for-update","duplicate-config","gtm","first-party-relay","enhanced-conversion-fields","advertising-fields"])),
        storage: array(object({vendor:str, action:oneOf(["created","renewed","deleted","retained","read","jar-read"]),writer:str,ms:{type:"integer",minimum:0,maximum:3600000}},["vendor","action"])),
        fields: array(object({vendor:str, kind:oneOf(["user_id","uid","email","custom_dimension"])})),
        commands: array(object({kind:oneOf(["default","update","request"]), ms:{type:"integer",minimum:0}, vendor:str}, ["kind","ms"])),
      },["storage","fields","commands"]),
      recordedChoice: oneOf(["all", "audience-only", "analytics-and-ads", "analytics-only", "necessary-only"]),
      requests: array(str),
      storage: array(str),
      google: object({ default: states, update: states }, []),
      hits: array(object({ gcs: nullable, gcd: nullable })),
      evidence: object({
        commands: array(oneOf(["config", "event", "default", "update"])),
        truncated: bool,
        unknownHosts: { type: "integer" },
        firstParty: array(str),
        regionalDefaults: bool,
      }, ["commands", "truncated", "unknownHosts", "firstParty"]),
    },
    ["scenario", "observed", "requests", "storage", "google", "hits"],
  ),
  CheckReport: object(
    {
      origin: str, pageScope:str,
      share: {oneOf:[object({id:{...str,format:"uuid"},created:{type:"integer"},expires:{type:"integer"}}),{type:"null"}]},
      ai: object({provider:str,status:oneOf(["assisted","unavailable","unused"]),actions:array(str),tips:array(str),review:oneOf(["agreed","disputed","unavailable"]),reviewedScenarios:array(str),reason:str,reviewReason:str,rankingFallback:bool,rankingFallbackReason:str,reviewFallback:bool,reviewFallbackReason:str,challenges:array(object({scenario:str,evidence:str,alternative:str,tip:str})),checks:array(object({scenario:str,evidence:str,alternative:str,tip:str}))},["provider","status","actions","tips"]),
      pageChecks:array(object({kind:oneOf(["contact","product","landing","booking","checkout"]),observed:bool,reason:str,initial:ref("PageState"),reject:ref("PageState")},["kind","observed"])),
      deep:object({runs:array(ref("DeepRun")),skipped:counts,requestSkips:counts},["runs","skipped"]),
      results: array(ref("Observation")),
      skipped: { type: "integer" },
      network: object({ runner: oneOf(["eu","asia","us"]), colo: nullable }),
      profile: object({
        id: str,
        label: str,
        locale: str,
        timezoneId: str,
        gpc: bool,
      }),
      suggestions: object({
        vendors: array(object({ name: str, purpose: str })),
        cookies: array(object({ name: str, vendor: str, purpose: str })),
      }),
      screenshots: object({ desktop: nullable, mobile: nullable }),
    },
    ["origin", "results", "skipped", "suggestions", "screenshots"],
  ),
  CheckError: object({ error: str }),
};
const { screenshots, share, ...savedFields } = schemas.CheckReport.properties;
schemas.SavedReport = object({...savedFields,created:{type:"integer"},expires:{type:"integer"}},["origin","results","skipped","suggestions","created","expires"]);
const json = (name) => ({ "application/json": { schema: ref(name) } });
const responses = (name) => ({
  200: { description: "Success", content: json(name) },
  default: { description: "Request failed", content: json("CheckError") },
});
const path = "/api/check";
const contract = {
  openapi: "3.1.0",
  info: { title: "ConsentUI browser checker", version },
  paths: {
    "/api/check/reports/{id}": {
      get: {
        operationId: "savedReport",
        description: "Read an opt-in report by link for 24 hours. Screenshots are omitted.",
        parameters: [{name:"id",in:"path",required:true,schema:{type:"string",format:"uuid"}}],
        responses: responses("SavedReport"),
      },
    },
    [path]: {
      get: {
        operationId: "checkerConfig",
        responses: responses("CheckerConfig"),
      },
      post: {
        operationId: "checkSite",
        description:
          "Requires same-origin browser request and permission for this site. Pass a fresh challenge token if configured.",
        requestBody: { required: true, content: json("CheckInput") },
        responses: responses("CheckReport"),
      },
    },
  },
  components: { schemas },
};
function ts(s) {
  if (s.oneOf) return s.oneOf.map(ts).join(" | ");
  if (s.$ref) return s.$ref.split("/").at(-1);
  if (s.enum) return s.enum.map((x) => JSON.stringify(x)).join(" | ");
  if ("const" in s) return JSON.stringify(s.const);
  if (Array.isArray(s.type)) return s.type.join(" | ");
  if (s.type === "array") return "Array<" + ts(s.items) + ">";
  if (s.type === "object" && s.additionalProperties) return "Record<string, "+ts(s.additionalProperties)+">";
  if (s.type === "object")
    return (
      "{ " +
      Object.entries(s.properties)
        .map(([k, v]) => k + (s.required.includes(k) ? "" : "?") + ": " + ts(v))
        .join("; ") +
      " }"
    );
  if (s.type === "integer") return "number";
  return s.type;
}
const client = `// Generated by npm run api:generate. Edit tools/check-contract.mjs.
${Object.entries(schemas)
  .map(([k, s]) => "export type " + k + " = " + ts(s) + ";")
  .join("\n")}

async function request<T>(input?: CheckInput, signal?: AbortSignal): Promise<T> {
  const response = await fetch("${path}", {
    method: input ? "POST" : "GET", mode: "same-origin", credentials: "omit",
    redirect: "error", cache: "no-store", signal,
    headers: input ? { "Content-Type": "application/json" } : {},
    body: input ? JSON.stringify(input) : undefined,
  });
  if (!response.ok) throw new Error("Consent check failed (" + response.status + ")");
  return response.json();
}
export const checkerConfig = (signal?: AbortSignal) => request<CheckerConfig>(undefined, signal);
export function checkSite(input: CheckInput, signal?: AbortSignal) {
  if (input.approved !== true) throw new Error("Site permission required");
  const url = new URL(input.url);
  if (url.protocol !== "https:" || url.port || url.username || url.password)
    throw new Error("Expected a public HTTPS site");
  url.search = url.hash = "";
  const { approved, region, runner, gpc, token, ai, share, extended, deep, pages, journey = true } = input;
  return request<CheckReport>({url:url.href, approved, region, runner, gpc, token, ai, share, extended, deep, pages, journey}, signal);
}
`;
for (const [file, source] of [
  ["docs/checker.openapi.json", JSON.stringify(contract, null, 2) + "\n"],
  ["src/checker.ts", client],
]) {
  if (!process.argv.includes("--check")) writeFileSync(file, source);
  else if (readFileSync(file, "utf8") !== source)
    throw Error("Run npm run api:generate for " + file);
}
