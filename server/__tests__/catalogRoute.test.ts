/**
 * `GET /api/catalog` and its projections (ADR-0002, ADR-0003).
 *
 * These are contract tests, not smoke tests: the endpoint exists so a consumer
 * in another repository can read the catalog without studying this codebase.
 * What matters is that the payload is the committed artifact and that the
 * projections carry the fields each consumer was promised.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

interface FakeRequest {
    headers: Record<string, string | undefined>;
}

interface FakeResponse {
    statusCode: number;
    jsonData: unknown;
    status(code: number): FakeResponse;
    json(data: unknown): FakeResponse;
}

type Handler = (req: FakeRequest, res: FakeResponse) => void;
type Middleware = (req: FakeRequest, res: FakeResponse, next: () => void) => void;

// Hoisted so the auth mock can read them; vi.mock factories run before the
// remaining top-level declarations.
const { VALID_JWT, SERVICE_TOKEN } = vi.hoisted(() => ({
    VALID_JWT: 'valid-session-jwt',
    SERVICE_TOKEN: 's'.repeat(40),
}));

const handlers: Record<string, Handler> = {};
const middlewares: Middleware[] = [];

vi.mock('express', () => {
    const router = {
        get: (path: string, handler: Handler) => {
            handlers[`GET ${path}`] = handler;
            return router;
        },
        use: (handler: Middleware) => {
            middlewares.push(handler);
            return router;
        },
    };
    return { default: { Router: () => router }, Router: () => router };
});

// Stands in for the real authMiddleware: rejects anything that is not the one
// session token these tests treat as valid.
vi.mock('../routes/auth.js', () => ({
    authMiddleware: (req: FakeRequest, res: FakeResponse, next: () => void) => {
        if (req.headers.authorization === `Bearer ${VALID_JWT}`) {
            next();
            return;
        }
        res.status(401).json({ error: 'Nicht autorisiert' });
    },
}));

const { default: router } = await import('../routes/catalog.js');

function createResponse(): FakeResponse {
    return {
        statusCode: 200,
        jsonData: undefined,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(data: unknown) {
            this.jsonData = data;
            return this;
        },
    };
}

/** Runs the router middleware, then the handler when the request got through. */
function runChain(path: string, authorization?: string): FakeResponse {
    const req: FakeRequest = { headers: authorization ? { authorization } : {} };
    const res = createResponse();

    for (const middleware of middlewares) {
        let advanced = false;
        middleware(req, res, () => { advanced = true; });
        if (!advanced) return res;
    }

    const handler = handlers[`GET ${path}`];
    if (!handler) throw new Error(`no handler registered for GET ${path}`);

    handler(req, res);
    return res;
}

function callGet(path: string): FakeResponse {
    return runChain(path, `Bearer ${VALID_JWT}`);
}

// The router variable exists mainly to prove the module loaded; the assertions
// go through the captured handlers.
void router;

describe('catalog authentication', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('rejects a request with no credential', () => {
        const res = runChain('/');

        expect(res.statusCode).toBe(401);
    });

    it('accepts a session JWT, as every other route does', () => {
        const res = runChain('/', `Bearer ${VALID_JWT}`);

        expect(res.statusCode).toBe(200);
        expect(res.jsonData).toBeDefined();
    });

    it('accepts the configured service token', () => {
        vi.stubEnv('CATALOG_SERVICE_TOKEN', SERVICE_TOKEN);

        const res = runChain('/', `Bearer ${SERVICE_TOKEN}`);

        expect(res.statusCode).toBe(200);
        expect(res.jsonData).toBeDefined();
    });

    it('rejects a bearer token that is neither a JWT nor the service token', () => {
        vi.stubEnv('CATALOG_SERVICE_TOKEN', SERVICE_TOKEN);

        const res = runChain('/', 'Bearer something-else-entirely');

        expect(res.statusCode).toBe(401);
    });

    it('ignores the service token when none is configured', () => {
        const res = runChain('/', `Bearer ${SERVICE_TOKEN}`);

        expect(res.statusCode).toBe(401);
    });

    it('ignores a configured service token shorter than 32 characters', () => {
        vi.stubEnv('CATALOG_SERVICE_TOKEN', 'too-short');
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const res = runChain('/', 'Bearer too-short');

            expect(res.statusCode).toBe(401);
            expect(consoleError).toHaveBeenCalled();
        } finally {
            consoleError.mockRestore();
        }
    });
});

describe('GET /api/catalog', () => {
    it('serves the full catalog with a version and capabilities', () => {
        const res = callGet('/');
        const body = res.jsonData as { catalogVersion: number; capabilities: unknown[] };

        expect(body.catalogVersion).toBe(1);
        expect(Array.isArray(body.capabilities)).toBe(true);
        expect(body.capabilities.length).toBeGreaterThan(0);
    });

    it('includes every capability the flow projection also exposes', () => {
        const full = callGet('/').jsonData as { capabilities: Array<{ id: string }> };
        const flow = callGet('/flow').jsonData as { capabilities: Array<{ id: string }> };

        expect(flow.capabilities.map((c) => c.id)).toEqual(full.capabilities.map((c) => c.id));
    });

    it('carries the preconditions a planner needs, including rule ids and severities', () => {
        const full = callGet('/').jsonData as {
            capabilities: Array<{ id: string; preconditions: Array<{ kind: string; ruleId?: string; severity?: string }> }>;
        };
        const assign = full.capabilities.find((c) => c.id === 'shift.assign');

        expect(assign).toBeDefined();
        const validation = assign!.preconditions.filter((p) => p.kind === 'validation');
        expect(validation.length).toBeGreaterThan(0);
        for (const p of validation) {
            expect(typeof p.ruleId).toBe('string');
            expect(['blocker', 'warning']).toContain(p.severity);
        }
    });
});

describe('GET /api/catalog/flow', () => {
    it('gives every capability a German label and its aliases', () => {
        const body = callGet('/flow').jsonData as {
            capabilities: Array<{ id: string; label: string; aliases: string[]; status: string }>;
        };

        expect(body.capabilities.length).toBeGreaterThan(0);
        for (const c of body.capabilities) {
            expect(c.label.length).toBeGreaterThan(0);
            expect(c.aliases.length).toBeGreaterThan(0);
            // A gap must never be presented as if it were a feature.
            expect(['verified', 'draft', 'gap']).toContain(c.status);
        }
    });

    it('omits preconditions and effects, which the flow generator does not use', () => {
        const body = callGet('/flow').jsonData as { capabilities: Array<Record<string, unknown>> };

        for (const c of body.capabilities) {
            expect(c.preconditions).toBeUndefined();
            expect(c.effects).toBeUndefined();
        }
    });
});

describe('GET /api/catalog/index', () => {
    it('answers existence questions with aliases, module, endpoints and status', () => {
        const body = callGet('/index').jsonData as {
            capabilities: Array<{ id: string; aliases: string[]; module: string; endpoints: string[]; status: string }>;
        };

        expect(body.capabilities.length).toBeGreaterThan(0);
        for (const c of body.capabilities) {
            expect(c.aliases.length).toBeGreaterThan(0);
            expect(c.module.length).toBeGreaterThan(0);
            expect(Array.isArray(c.endpoints)).toBe(true);
            expect(['verified', 'draft', 'gap']).toContain(c.status);
        }
    });

    it('omits preconditions, which a dedupe question does not need', () => {
        const body = callGet('/index').jsonData as { capabilities: Array<Record<string, unknown>> };

        for (const c of body.capabilities) {
            expect(c.preconditions).toBeUndefined();
        }
    });
});

describe('GET /api/catalog/navigator', () => {
    it('gives every capability a German label and the page that shows it', () => {
        const body = callGet('/navigator').jsonData as {
            capabilities: Array<{ id: string; label: string; aliases: string[]; ui: string | null }>;
        };

        expect(body.capabilities.length).toBeGreaterThan(0);
        for (const c of body.capabilities) {
            expect(c.label.length).toBeGreaterThan(0);
            expect(c.aliases).toContain(c.label);
            // Whether a capability has a page is a real answer, so null is
            // allowed; a wrong page is not (catalog:check gates the value).
            expect(c.ui === null || c.ui.length > 0).toBe(true);
        }
    });

    it('points shift assignment at the schedule page', () => {
        const body = callGet('/navigator').jsonData as {
            capabilities: Array<{ id: string; ui: string | null }>;
        };
        const assign = body.capabilities.find((c) => c.id === 'shift.assign');

        expect(assign?.ui).toBe('Schedule');
    });

    it('omits preconditions, effects and endpoints, which are not navigation', () => {
        const body = callGet('/navigator').jsonData as { capabilities: Array<Record<string, unknown>> };

        for (const c of body.capabilities) {
            expect(c.preconditions).toBeUndefined();
            expect(c.effects).toBeUndefined();
            expect(c.endpoints).toBeUndefined();
        }
    });
});
