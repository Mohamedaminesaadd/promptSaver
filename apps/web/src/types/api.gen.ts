/**
 * PromptOS API types, generated from the FastAPI OpenAPI schema.
 * Do not edit by hand: run `npm run gen:api` (or `make gen-api`) after changing the API.
 */

export interface paths {
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Liveness
         * @description The API process is up. Does not touch the database.
         */
        get: operations["get_health"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Readiness
         * @description Database connectivity, required extensions, migrations, vault directory and
         *     configuration. Returns 503 with the same report when a required check fails.
         */
        get: operations["get_readiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** FieldError */
        FieldError: {
            /**
             * Field
             * @description Location of the invalid value, e.g. `query.limit`
             */
            field: string;
            /** Message */
            message: string;
            /**
             * Type
             * @description Machine-readable validation error type
             */
            type?: string | null;
        };
        /** HealthResponse */
        HealthResponse: {
            /**
             * Status
             * @constant
             */
            status: "ok";
            /**
             * Service
             * @constant
             */
            service: "promptos-api";
            /** Version */
            version: string;
            /**
             * Environment
             * @enum {string}
             */
            environment: "development" | "test" | "production";
        };
        /** ProblemDetails */
        ProblemDetails: {
            /**
             * Type
             * @description URI identifying the problem type
             */
            type: string;
            /** Title */
            title: string;
            /** Status */
            status: number;
            /**
             * Code
             * @description Stable machine-readable error code
             */
            code: string;
            /** Detail */
            detail?: string | null;
            /**
             * Instance
             * @description Request path that caused the problem
             */
            instance?: string | null;
            /** Request Id */
            request_id?: string | null;
            /** Errors */
            errors?: components["schemas"]["FieldError"][] | null;
        };
        /** ReadinessCheck */
        ReadinessCheck: {
            /**
             * Name
             * @enum {string}
             */
            name: "database" | "extensions" | "migrations" | "vault" | "configuration" | "worker";
            /**
             * Status
             * @enum {string}
             */
            status: "ok" | "warn" | "fail" | "not_initialized";
            /**
             * Required
             * @description A failing required check makes the service not ready
             */
            required: boolean;
            /** Detail */
            detail: string;
            /** Duration Ms */
            duration_ms: number;
        };
        /** ReadinessReport */
        ReadinessReport: {
            /**
             * Status
             * @enum {string}
             */
            status: "ready" | "not_ready";
            /** Version */
            version: string;
            /**
             * Checked At
             * Format: date-time
             */
            checked_at: string;
            /** Checks */
            checks: components["schemas"]["ReadinessCheck"][];
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    get_health: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
    get_readiness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadinessReport"];
                };
            };
            /** @description One or more required checks failed. */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadinessReport"];
                };
            };
            /** @description Error response (RFC 9457 Problem Details). */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ProblemDetails"];
                };
            };
        };
    };
}
