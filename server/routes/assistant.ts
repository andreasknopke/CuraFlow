/**
 * The in-app help chatbot (ADR-0003 §5, ADR-0006).
 *
 * This is the in-process consumer ADR-0003 describes: it reads the navigator
 * projection from `server/catalog` directly rather than going through MCP,
 * because an MCP hop inside the same Express process buys nothing.
 *
 * One endpoint, one job: given a German question, name the capability and the
 * page. It does not execute anything, and it cannot: there is no route from a
 * question to a write.
 */

import express, { Request, Response } from 'express';
import { z } from 'zod';

import { askAssistant, probeModel } from '../assistant/answer.js';
import { adminMiddleware, authMiddleware } from './auth.js';

const router = express.Router();

const askSchema = z.object({
    question: z.string().trim().min(2).max(300),
});

router.use(authMiddleware);

/**
 * Warum antwortet der Assistent ohne Modell? Beantwortet genau die Frage, die
 * man sonst nur durch Log-Suche klärt: Variable nicht gesetzt, falsche URL,
 * Key abgelehnt, Modellname unbekannt oder Zeitüberschreitung.
 *
 * Der Key wird nie zurückgegeben, auch nicht gekürzt. Basis-URL und Modellname
 * schon — sie sind keine Geheimnisse und der wahrscheinlichste Tippfehler.
 */
router.get('/status', adminMiddleware, async (_req: Request, res: Response): Promise<void> => {
    try {
        res.json({ data: await probeModel() });
    } catch (error) {
        console.error('[assistant] Statusprüfung fehlgeschlagen', {
            reason: error instanceof Error ? error.message : 'unknown',
        });
        res.status(500).json({ error: 'Statusprüfung fehlgeschlagen.' });
    }
});

router.post('/ask', async (req: Request, res: Response): Promise<void> => {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(422).json({ error: 'Frage fehlt oder ist zu lang (2–300 Zeichen).' });
        return;
    }

    try {
        const answer = await askAssistant(parsed.data.question);
        res.json({ data: answer });
    } catch (error) {
        // askAssistant is documented not to throw; if it does, say so plainly
        // instead of returning a 500 the UI would render as "Serverfehler".
        console.error('[assistant] unerwarteter Fehler', {
            reason: error instanceof Error ? error.message : 'unknown',
        });
        res.status(500).json({ error: 'Der Assistent konnte die Frage nicht beantworten.' });
    }
});

export default router;
