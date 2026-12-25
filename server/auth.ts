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
    return next();
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or expired. Sign in again.' });
  }
}
