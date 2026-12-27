import type { Request, Response, NextFunction } from 'express';
import {
  verifyFirebaseIdToken,
  type VerifiedFirebaseToken,
} from '../lib/firebase-admin.js';
import { verifyAdminSessionToken } from '../lib/adminAuth.js';

export interface AdminSessionUser {
  username: string;
  role: 'admin';
}

export interface AuthRequest extends Request {
  user?: VerifiedFirebaseToken;
  admin?: AdminSessionUser;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token || null;
}

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Akses khusus admin: silakan login sebagai admin terlebih dahulu.' });
    return;
  }

  const verified = verifyAdminSessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Sesi admin tidak valid atau telah berakhir. Silakan login ulang.' });
    return;
  }

  req.admin = { username: verified.u, role: 'admin' };
  next();
};

export const requireAuthOrAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Akses ditolak: silakan masuk terlebih dahulu.' });
    return;
  }

  const adminPayload = verifyAdminSessionToken(token);
  if (adminPayload) {
    req.admin = { username: adminPayload.u, role: 'admin' };
    next();
    return;
  }

  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk ulang.' });
  }
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Akses ditolak: silakan masuk terlebih dahulu.' });
    return;
  }

  try {
    req.user = await verifyFirebaseIdToken(token);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk ulang.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    req.user = await verifyFirebaseIdToken(token);
  } catch {
    // Proceed unauthenticated for public endpoints
  }
  next();
};
