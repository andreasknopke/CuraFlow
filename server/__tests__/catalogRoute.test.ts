/**
 * `GET /api/catalog` and its projections (ADR-0002, ADR-0003).
 *
 * These are contract tests, not smoke tests: the endpoint exists so a consumer
 * in another repository can read the catalog without studying this codebase.
 * What matters is that the payload is the committed artifact and that the
 * projections carry the fields each consumer was promised.
 */

import { describe, expect, it, vi } from 'vitest';

interface Handler {
    (req: unknown, res: unknown): void;
}

const handlers: Record<string, Handler> = {};

vi.mock('express', () => {
    const router = {
        get: (path: string, handler: Handler) => {
            handlers[`GET ${path}`] = handler;
            return router;
        },
        use: () => router,
    };
    return { default: { Router: () => router }, Router: () => router };
});

vi.mock('../routes/auth.js', () => ({
    authMiddleware: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const { default: router } = await import('../routes/catalog.js');

function callGet(path: string) {
    const handler = handlers[`GET ${path}`];
    if (!handler) throw new Error(`no handler registered for GET ${path}`);

    const res = {
        statusCode: 200,
        jsonData: undefined as unknown,
        contentType: '',
        sendData: undefined as unknown,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(data: unknown) {
            this.jsonData = data;
            return this;
        },
        type(value: string) {
            this.contentType = value;
            return this;
        },
        send(data: unknown) {
            this.sendData = data;
            return this;
        },
    };

    handler({}, res);
    return res;
}

// The router variable exists mainly to prove the module loaded; the assertions
// go through the captured handlers.
void router;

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
