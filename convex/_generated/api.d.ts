/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as billing from "../billing.js";
import type * as ingest from "../ingest.js";
import type * as lib_plans from "../lib/plans.js";
import type * as lib_random from "../lib/random.js";
import type * as lib_secrets from "../lib/secrets.js";
import type * as sites from "../sites.js";
import type * as traps from "../traps.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  billing: typeof billing;
  ingest: typeof ingest;
  "lib/plans": typeof lib_plans;
  "lib/random": typeof lib_random;
  "lib/secrets": typeof lib_secrets;
  sites: typeof sites;
  traps: typeof traps;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
