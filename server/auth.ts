import 'dotenv/config';
import { getAuth } from 'firebase-admin/auth';
import { getApps, initializeApp } from 'firebase-admin/app';
import type { NextFunction, Request, Response } from 'express';

const projectId = process.env.FIREBASE_PROJECT_ID || 'graphite-dynamo-317622';
const firebaseApp = getApps()[0] || initializeApp({ projectId });
const firebaseAuth = getAuth(firebaseApp);

/** Require a valid Firebase ID token before allowing requests to spend the server API key. */
export async function requireVerifiedFirebaseUser(req: Request, res: Response, next: NextFunction) {
  const authorization = req.header('authorization');
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Sign in to use this service.' });

  try {
    const decoded = await firebaseAuth.verifyIdToken(match[1]);
    if (decoded.email_verified !== true) {
      return res.status(403).json({ error: 'Verify your email to use this service.' });
    }
    res.locals.uid = decoded.uid;
    return next();
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or expired. Sign in again.' });
  }
}

/**
 * Caps how often one account can call the AI endpoints, so a single account cannot run up the
 * Gemini bill. In memory, per server instance. Override with AI_REQUESTS_PER_HOUR.
 */
const aiHits = new Map<string, number[]>();
const HOUR = 60 * 60 * 1000;
export function limitAiRequests(req: Request, res: Response, next: NextFunction) {
  const limit = Number(process.env.AI_REQUESTS_PER_HOUR) || 60;
  const key = String(res.locals.uid || req.ip || 'unknown');
  const now = Date.now();
  const recent = (aiHits.get(key) || []).filter((at) => now - at < HOUR);
  if (recent.length >= limit) {
    res.setHeader('Retry-After', String(Math.ceil((HOUR - (now - recent[0])) / 1000)));
    return res.status(429).json({ error: 'Too many Copilot requests. Please wait a while and try again.' });
  }
  recent.push(now);
  aiHits.set(key, recent);
  if (aiHits.size > 10_000) for (const [name, times] of aiHits) if (!times.some((at) => now - at < HOUR)) aiHits.delete(name);
  return next();
}
