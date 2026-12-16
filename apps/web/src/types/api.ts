/** Friendly aliases for generated API types. Never edit api.gen.ts by hand. */
import type { components, paths } from "./api.gen";

export type { components, paths };

type Schemas = components["schemas"];

export type ProblemDetails = Schemas["ProblemDetails"];
export type FieldError = Schemas["FieldError"];
export type HealthResponse = Schemas["HealthResponse"];
export type ReadinessReport = Schemas["ReadinessReport"];
export type ReadinessCheck = Schemas["ReadinessCheck"];
export type CheckStatus = ReadinessCheck["status"];
