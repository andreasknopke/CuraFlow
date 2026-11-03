/**
 * `POST /api/assistant/ask` (ADR-0006).
 *
 * The resolver is mocked: what is under test here is the boundary — validation,
 * authentication and the response envelope — not the matching, which
 * `assistant.test.ts` covers.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeRequest {
    headers: Record<string, string | undefined>;
    body: unknown;
}

interface FakeResponse {
    statusCode: number;
    jsonData: unknown;
    status(code: number): FakeResponse;
    json(code: unknown): FakeResponse;
}

type Handler = (req: FakeRequest, res: FakeResponse) => void | Promise<void>;
type Middleware = (req: FakeRequest, res: FakeResponse, next: () => void) => void;

const routes: Record<string, Handler> = {};
const middlewares: Middleware[] = [];

vi.mock('express', () => {
    const router = {
        post: (path: string, handler: Handler) => {
            routes[`POST ${path}`] = handler;
            return router;
        },
        get: (path: string, ...args: unknown[]) => {
            routes[`GET ${path}`] = args[args.length - 1] as Handler;
            return router;
        },
        use: (handler: Middleware) => {
            middlewares.push(handler);
            return router;
        },
    };
    return { default: { Router: () => router }, Router: () => router };
});

vi.mock('../routes/auth.js', () => ({
    authMiddleware: (req: FakeRequest, res: FakeResponse, next: () => void) => {
        if (req.headers.authorization === 'Bearer good') {
            next();
            return;
        }
        res.status(401).json({ error: 'Nicht autorisiert' });
    },
    adminMiddleware: (_req: FakeRequest, res: FakeResponse, next: () => void) => {
        // The real one reads req.user, which this fake request does not set; the
        // authorisation itself is covered by auth middleware tests.
        next();
    },
}));

const askAssistant = vi.fn();
const probeModel = vi.fn();
vi.mock('../assistant/answer.js', () => ({
    askAssistant: (...args: unknown[]) => askAssistant(...args) as unknown,
    probeModel: () => probeModel() as unknown,
}));

const { default: router } = await import('../routes/assistant.js');
void router;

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

async function callAsk(body: unknown, authorization = 'Bearer good'): Promise<FakeResponse> {
    const req: FakeRequest = { headers: authorization ? { authorization } : {}, body };
    const res = createResponse();

    for (const middleware of middlewares) {
        let advanced = false;
        middleware(req, res, () => { advanced = true; });
        if (!advanced) return res;
    }

    const handler = routes['POST /ask'];
    if (!handler) throw new Error('no handler registered for POST /ask');
    await handler(req, res);
    return res;
}

async function callStatus(authorization = 'Bearer good'): Promise<FakeResponse> {
    const req: FakeRequest = { headers: authorization ? { authorization } : {}, body: undefined };
    const res = createResponse();

    for (const middleware of middlewares) {
        let advanced = false;
        middleware(req, res, () => { advanced = true; });
        if (!advanced) return res;
    }

    const handler = routes['GET /status'];
    if (!handler) throw new Error('no handler registered for GET /status');
    await handler(req, res);
    return res;
}

const ANSWER = {
    matched: true,
    capability: { id: 'shift.assign', label: 'Dienst eintragen', ui: 'Schedule', steps: ['a'] },
    suggestions: [],
    source: 'llm',
};

// The unit project does not run with `clearMocks`, so calls would otherwise
// leak between cases.
beforeEach(() => {
    askAssistant.mockReset();
    probeModel.mockReset();
});

describe('POST /api/assistant/ask', () => {
    it('requires authentication', async () => {
        const res = await callAsk({ question: 'Dienst eintragen' }, '');

        expect(res.statusCode).toBe(401);
        expect(askAssistant).not.toHaveBeenCalled();
    });

    it('returns the answer in a data envelope', async () => {
        askAssistant.mockResolvedValueOnce(ANSWER);

        const res = await callAsk({ question: 'Wie trage ich einen Dienst ein?' });

        expect(res.statusCode).toBe(200);
        expect(res.jsonData).toEqual({ data: ANSWER });
        expect(askAssistant).toHaveBeenCalledWith('Wie trage ich einen Dienst ein?');
    });

    it('rejects a missing question', async () => {
        const res = await callAsk({});

        expect(res.statusCode).toBe(422);
        expect(askAssistant).not.toHaveBeenCalled();
    });

    it('rejects a question shorter than two characters', async () => {
        const res = await callAsk({ question: 'a' });

        expect(res.statusCode).toBe(422);
    });

    it('rejects a question longer than 300 characters', async () => {
        const res = await callAsk({ question: 'x'.repeat(301) });

        expect(res.statusCode).toBe(422);
    });

    it('rejects a non-string question', async () => {
        const res = await callAsk({ question: 42 });

        expect(res.statusCode).toBe(422);
    });

    it('answers 500 rather than crashing when the resolver throws', async () => {
        askAssistant.mockRejectedValueOnce(new Error('boom'));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const res = await callAsk({ question: 'Wie trage ich einen Dienst ein?' });

            expect(res.statusCode).toBe(500);
            expect(consoleError).toHaveBeenCalled();
        } finally {
            consoleError.mockRestore();
        }
    });
});

describe('GET /api/assistant/status', () => {
    const PROBE = {
        configured: true,
        baseUrl: 'https://api.example.com/v1',
        model: 'test-model',
        hasKey: true,
        ok: true,
        reason: null,
        latencyMs: 42,
        answeredId: 'certificate.upload',
    };

    it('requires authentication', async () => {
        const res = await callStatus('');

        expect(res.statusCode).toBe(401);
        expect(probeModel).not.toHaveBeenCalled();
    });

    it('returns the probe in a data envelope', async () => {
        probeModel.mockResolvedValueOnce(PROBE);

        const res = await callStatus();

        expect(res.statusCode).toBe(200);
        expect(res.jsonData).toEqual({ data: PROBE });
    });

    it('reports a misconfiguration with its reason rather than a bare false', async () => {
        probeModel.mockResolvedValueOnce({
            ...PROBE,
            configured: false,
            ok: false,
            reason: 'Kein Modell konfiguriert (LLM_CHAT_BASE_URL / LLM_CHAT_MODEL).',
            answeredId: null,
        });

        const res = await callStatus();
        const body = res.jsonData as { data: { ok: boolean; reason: string } };

        expect(body.data.ok).toBe(false);
        expect(body.data.reason).toContain('LLM_CHAT_BASE_URL');
    });

    it('answers 500 when the probe itself throws', async () => {
        probeModel.mockRejectedValueOnce(new Error('boom'));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const res = await callStatus();

            expect(res.statusCode).toBe(500);
        } finally {
            consoleError.mockRestore();
        }
    });
});
