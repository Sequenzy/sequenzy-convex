/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * To regenerate, run `npx convex codegen --component-dir ./src/component`.
 * @module
 */

import type * as lib from "../lib.js";
import type * as shared from "../shared.js";
import type * as webhook from "../webhook.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";
import { anyApi } from "convex/server";

const fullApi: ApiFromModules<{
  lib: typeof lib;
  shared: typeof shared;
  webhook: typeof webhook;
}> = anyApi as any;

export const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
> = anyApi as any;

export const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
> = anyApi as any;
