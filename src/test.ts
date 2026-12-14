/// <reference types="vite/client" />
import type { TestConvex } from "convex-test";
import {
  componentsGeneric,
  type GenericSchema,
  type SchemaDefinition,
} from "convex/server";
import type { ComponentApi } from "./component/_generated/component.js";
import schema from "./component/schema.js";

const modules = import.meta.glob("./component/**/*.ts");

/**
 * Registers the Sequenzy component with a `convex-test` instance.
 */
export function register(
  t: TestConvex<SchemaDefinition<GenericSchema, boolean>>,
  name: string = "sequenzy",
): ComponentApi {
  t.registerComponent(name, schema, modules);
  return (componentsGeneric() as Record<string, unknown>)[name] as ComponentApi;
}

export default { register, schema, modules };
