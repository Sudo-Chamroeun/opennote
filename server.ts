import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  decryptMcpToken,
  encryptMcpToken,
  hashApiToken,
  hashPassword,
  requireAdmin,
  requireAuth,
  signAdminToken,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  verifySuperAdminCredentials,
  type AuthenticatedRequest,
} from './server/auth';
import { isSmtpConfigured, sendPasswordResetEmail } from './server/email';
import { createMcpRouterHandlers } from './server/mcp';
import { VaultStore, type McpNoteSnapshot } from './server/store';
import { SyncEventBus } from './server/syncBus';
import type {
  EncryptedEnvelope,
  FolderItem,
  NoteItem,
  SharePermission,
  SyncEventMessage,
} from './src/types';

const PORT = Number(process.env.PORT || 10083);
const APP_VERSION = '0.0.5';
const isProduction = process.env.NODE_ENV === 'production';

function getAppBaseUrl(req: express.Request): string {
  const configured = process.env.HTTPS_URL || process.env.APP_URL;
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

async function startServer() {
  const app = express();
  const store = new VaultStore(process.env.DATA_DIR);
  const syncBus = new SyncEventBus();

  store.setChangeListener((event) => {
    syncBus.publish(event.userId, {
      type: event.type,
      seq: event.seq,
      sourceClientId: event.sourceClientId,
      ts: Date.now(),
    });
  });

  const requireActiveUser: express.RequestHandler = (
    req: AuthenticatedRequest,
    res,
    next,
  ) => {
    requireAuth(req, res, () => {
      const user = req.userId ? store.findUserById(req.userId) : undefined;
      if (!user) {
        res.status(401).json({
          error: 'Account session is no longer valid. Please log in again.',
        });
        return;
      }
      next();
    });
  };

  app.use(express.json({ limit: '12mb' }));

  app.use((req, res, next) => {
    const requestOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const configuredOrigin = (process.env.CORS_ORIGIN || '*').trim();
    const isTauriOrigin =
      requestOrigin === 'tauri://localhost' ||
      requestOrigin === 'http://tauri.localhost' ||
      requestOrigin === 'https://tauri.localhost' ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(requestOrigin);

    let allowedOrigin = configuredOrigin;
    if (configuredOrigin === '*') {
      allowedOrigin = requestOrigin || '*';
    } else if (isTauriOrigin) {
      allowedOrigin = requestOrigin;
    } else {
      const allowedList = configuredOrigin
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (requestOrigin && allowedList.includes(requestOrigin)) {
        allowedOrigin = requestOrigin;
      } else if (allowedList.length > 0) {
        allowedOrigin = allowedList[0];
      }
    }

    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    if (allowedOrigin !== '*') {
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type,Authorization,X-OpenNote-Client-Id',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      version: APP_VERSION,
      phase: 1,
      syncProtocol: 2,
      appUrl: process.env.HTTPS_URL || process.env.APP_URL || `http://localhost:${PORT}`,
      timestamp: Date.now(),
    });
  });

  app.get('/api/auth/providers', (_req, res) => {
    res.json({
      googleEnabled: isGoogleOAuthConfigured(),
      smtpEnabled: isSmtpConfigured(),
    });
  });

  // Google OAuth 2.0 Sign-In / Sign-Up (free self-hosted OAuth Web Client)
  app.get('/api/auth/google/start', (req, res) => {
    if (!isGoogleOAuthConfigured()) {
      res.status(503).json({
        error: 'Google Sign-In is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
      });
      return;
    }
    const redirectUri = `${getAppBaseUrl(req)}/api/auth/google/callback`;
    const state = crypto.randomBytes(16).toString('hex');
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID!);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('access_type', 'online');
    url.searchParams.set('prompt', 'select_account');
    url.searchParams.set('state', state);
    res.redirect(url.toString());
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!code || !isGoogleOAuthConfigured()) {
      res.redirect('/#authError=google_auth_failed');
      return;
    }
    try {
      const redirectUri = `${getAppBaseUrl(req)}/api/auth/google/callback`;
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.GOOGLE_CLIENT_ID!,
          client_secret: process.env.GOOGLE_CLIENT_SECRET!,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        res.redirect('/#authError=google_token_exchange_failed');
        return;
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = (await profileRes.json()) as {
        sub?: string;
        email?: string;
        name?: string;
      };
      if (!profile.email || !profile.sub) {
        res.redirect('/#authError=google_profile_missing');
        return;
      }

      let user = store.findUserByGoogleSub(profile.sub) ?? store.findUserByEmail(profile.email);
      if (!user) {
        user = store.createUser({
          email: profile.email,
          name: profile.name || profile.email.split('@')[0],
          passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex')),
          vaultSalt: crypto.randomBytes(16).toString('base64'),
          authProvider: 'google',
          googleSub: profile.sub,
          hasPassword: false,
        });
      } else {
        if (!user.googleSub) {
          store.linkGoogleSub(user.id, profile.sub);
        }
        store.touchUserLogin(user.id);
      }

      const sessionToken = signSessionToken(user.id, user.email);
      const payload = Buffer.from(
        JSON.stringify({
          token: sessionToken,
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            vaultSalt: user.vaultSalt,
            authProvider: 'google',
            hasPassword: user.hasPassword,
          },
        }),
      ).toString('base64url');
      res.redirect(`/#googleAuth=${payload}`);
    } catch {
      res.redirect('/#authError=google_callback_error');
    }
  });

  // Set account password (used after Google OAuth sign-up so user can also log in with Email + Password)
  app.post('/api/auth/set-password', requireActiveUser, async (req: AuthenticatedRequest, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long' });
      return;
    }
    store.updateUserPassword(req.userId!, await hashPassword(password));
    res.json({ ok: true, hasPassword: true });
  });

  // Regular Email Password Reset Link (.env SMTP_USER + SMTP_PASS)
  app.post('/api/auth/forgot-password', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required' });
      return;
    }
    if (!isSmtpConfigured()) {
      res.status(503).json({
        error: 'Email SMTP is not configured in .env (set SMTP_USER and SMTP_PASS).',
      });
      return;
    }

    const user = store.findUserByEmail(email);
    if (!user) {
      // Do not leak registered email existence
      res.json({
        ok: true,
        message: 'If an account matches this email, a password reset link has been sent.',
      });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    store.createPasswordResetToken(user.id, user.email, hashApiToken(rawToken));
    const resetUrl = `${getAppBaseUrl(req)}/?resetToken=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;

    try {
      const result = await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl,
      });
      if (!result.delivered) {
        res.status(503).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        message: 'If an account matches this email, a password reset link has been sent.',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to send password reset email',
      });
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!email || !token || newPassword.length < 6) {
      res.status(400).json({
        error: 'Valid email, reset token, and new password (min 6 characters) are required',
      });
      return;
    }

    const userId = store.consumePasswordResetToken(email, hashApiToken(token));
    if (!userId) {
      res.status(401).json({ error: 'Invalid or expired password reset link' });
      return;
    }

    store.updateUserPassword(userId, await hashPassword(newPassword));
    res.json({ ok: true, message: 'Password updated successfully. You can now log in.' });
  });

  // Standard Email + Passphrase Auth routes
  app.post('/api/auth/register', async (req, res) => {
    const { email, password, name, vaultSalt } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6
    ) {
      res.status(400).json({ error: 'Valid email and password (min 6 characters) are required' });
      return;
    }
    if (store.findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const passwordHash = await hashPassword(password);
    const salt =
      typeof vaultSalt === 'string' && vaultSalt ? vaultSalt : crypto.randomBytes(16).toString('base64');
    const user = store.createUser({
      email,
      name: typeof name === 'string' ? name : email.split('@')[0],
      passwordHash,
      vaultSalt: salt,
      authProvider: 'password',
    });
    const token = signSessionToken(user.id, user.email);
    res.status(201).json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        vaultSalt: user.vaultSalt,
        authProvider: user.authProvider,
      },
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required' });
      return;
    }
    const user = store.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    store.touchUserLogin(user.id);
    const token = signSessionToken(user.id, user.email);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        vaultSalt: user.vaultSalt,
        authProvider: user.authProvider,
      },
    });
  });

  app.get('/api/auth/me', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const user = store.findUserById(req.userId!)!;
    store.touchUserActive(user.id);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        vaultSalt: user.vaultSalt,
        authProvider: user.authProvider,
      },
    });
  });

  // Super-Admin Routes (/opennote-admin) backed by .env credentials
  app.post('/api/admin/login', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifySuperAdminCredentials(username, password)) {
      res.status(401).json({ error: 'Invalid super-admin credentials' });
      return;
    }
    const token = signAdminToken(username);
    res.json({ token, username });
  });

  app.get('/api/admin/stats', requireAdmin, (req, res) => {
    const daysParam = Number(req.query.days);
    const activeDays = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 7;
    res.json(store.getAdminReport(activeDays));
  });

  // Encrypted multi-device parallel sync (v1 legacy full sync — kept for backwards compatibility)
  app.post('/api/sync', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const userId = req.userId!;
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as EncryptedEnvelope[]) : [];
    const folders = Array.isArray(req.body?.folders)
      ? (req.body.folders as EncryptedEnvelope[])
      : [];
    const merged = store.syncVault(userId, notes, folders);
    const mcpInbox = store.drainMcpInbox(userId);
    res.json({
      notes: merged.notes,
      folders: merged.folders,
      mcpInbox,
      syncedAt: Date.now(),
    });
  });

  // Encrypted multi-device incremental delta sync (v2 — cursor + conflict detection + ack inbox)
  app.post('/api/sync/v2', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const userId = req.userId!;
    const clientId =
      typeof req.body?.clientId === 'string' && req.body.clientId.trim()
        ? req.body.clientId.trim().slice(0, 64)
        : typeof req.headers['x-opennote-client-id'] === 'string'
          ? req.headers['x-opennote-client-id'].trim().slice(0, 64)
          : undefined;
    const cursor = typeof req.body?.cursor === 'number' ? req.body.cursor : 0;
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as EncryptedEnvelope[]) : [];
    const folders = Array.isArray(req.body?.folders)
      ? (req.body.folders as EncryptedEnvelope[])
      : [];
    const ackInboxIds = Array.isArray(req.body?.ackInboxIds)
      ? (req.body.ackInboxIds as string[])
      : undefined;

    const result = store.syncVaultV2(userId, {
      clientId,
      cursor,
      notes,
      folders,
      ackInboxIds,
    });
    res.json(result);
  });

  app.post('/api/sync/v2/ack', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const inboxIds = Array.isArray(req.body?.inboxIds) ? (req.body.inboxIds as string[]) : [];
    const deleted = store.ackMcpInbox(req.userId!, inboxIds);
    res.json({ ok: true, acknowledged: deleted });
  });

  // Real-time Server-Sent Events wakeup stream for instant cross-device sync
  app.get('/api/sync/events', (req, res) => {
    const header = req.headers.authorization;
    const rawToken =
      header && header.startsWith('Bearer ')
        ? header.slice('Bearer '.length).trim()
        : typeof req.query.token === 'string'
          ? req.query.token.trim()
          : '';
    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const claims = verifySessionToken(rawToken);
    if (!claims) {
      res.status(401).json({ error: 'Invalid or expired session token' });
      return;
    }
    const user = store.findUserById(claims.sub);
    if (!user) {
      res.status(401).json({ error: 'Account session is no longer valid' });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: SyncEventMessage) => {
      if (res.writableEnded) return;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };

    writeEvent({
      type: 'connected',
      seq: store.getLatestSyncSeq(user.id),
      ts: Date.now(),
    });

    const unsubscribe = syncBus.subscribe(user.id, writeEvent);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(`: ping ${Date.now()}\n\n`);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  });

  // MCP Token management & Bridge sync
  app.get('/api/mcp-tokens', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const tokens = store.listMcpTokens(req.userId!).map((t) => ({
      id: t.id,
      label: t.label,
      prefix: t.prefix,
      token: t.tokenEncrypted ? decryptMcpToken(t.tokenEncrypted) ?? undefined : undefined,
      scopes: t.scopes,
      allowedFolderIds: t.allowedFolderIds,
      allowedNoteIds: t.allowedNoteIds,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
    }));
    res.json({ tokens });
  });

  app.post('/api/mcp-tokens', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const label = typeof req.body?.label === 'string' ? req.body.label : 'Agent Workspace';
    const rawScopes =
      req.body?.scopes && typeof req.body.scopes === 'object' ? req.body.scopes : undefined;
    const allowedFolderIds =
      req.body?.allowedFolderIds === null || Array.isArray(req.body?.allowedFolderIds)
        ? (req.body.allowedFolderIds as string[] | null)
        : undefined;
    const allowedNoteIds =
      req.body?.allowedNoteIds === null || Array.isArray(req.body?.allowedNoteIds)
        ? (req.body.allowedNoteIds as string[] | null)
        : undefined;

    const rawToken = `mcp_${crypto.randomBytes(24).toString('hex')}`;
    const prefix = rawToken.slice(0, 12);
    const record = store.createMcpToken(
      req.userId!,
      label,
      prefix,
      hashApiToken(rawToken),
      rawScopes,
      {
        allowedFolderIds,
        allowedNoteIds,
        tokenEncrypted: encryptMcpToken(rawToken),
      },
    );
    res.status(201).json({
      token: rawToken,
      info: {
        id: record.id,
        label: record.label,
        prefix: record.prefix,
        token: rawToken,
        scopes: record.scopes,
        allowedFolderIds: record.allowedFolderIds,
        allowedNoteIds: record.allowedNoteIds,
        createdAt: record.createdAt,
      },
    });
  });

  app.patch('/api/mcp-tokens/:id', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const tokenId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const rawLabel = typeof req.body?.label === 'string' ? req.body.label.trim() : undefined;
    const rawScopes =
      req.body?.scopes && typeof req.body.scopes === 'object' ? req.body.scopes : undefined;
    const hasAllowedFolderIds =
      req.body && Object.prototype.hasOwnProperty.call(req.body, 'allowedFolderIds');
    const hasAllowedNoteIds =
      req.body && Object.prototype.hasOwnProperty.call(req.body, 'allowedNoteIds');
    const allowedFolderIds = hasAllowedFolderIds
      ? req.body.allowedFolderIds === null || Array.isArray(req.body.allowedFolderIds)
        ? (req.body.allowedFolderIds as string[] | null)
        : undefined
      : undefined;
    const allowedNoteIds = hasAllowedNoteIds
      ? req.body.allowedNoteIds === null || Array.isArray(req.body.allowedNoteIds)
        ? (req.body.allowedNoteIds as string[] | null)
        : undefined
      : undefined;

    if (!rawLabel && !rawScopes && allowedFolderIds === undefined && allowedNoteIds === undefined) {
      res.status(400).json({ error: 'Token label, scopes, or linked folder/note update is required' });
      return;
    }

    const updated = store.updateMcpToken(req.userId!, tokenId, {
      ...(rawLabel ? { label: rawLabel } : {}),
      ...(rawScopes ? { scopes: rawScopes } : {}),
      ...(allowedFolderIds !== undefined ? { allowedFolderIds } : {}),
      ...(allowedNoteIds !== undefined ? { allowedNoteIds } : {}),
    });
    if (!updated) {
      res.status(404).json({ error: 'Token not found' });
      return;
    }
    res.json({
      info: {
        id: updated.id,
        label: updated.label,
        prefix: updated.prefix,
        token: updated.tokenEncrypted
          ? decryptMcpToken(updated.tokenEncrypted) ?? undefined
          : undefined,
        scopes: updated.scopes,
        allowedFolderIds: updated.allowedFolderIds,
        allowedNoteIds: updated.allowedNoteIds,
        createdAt: updated.createdAt,
        lastUsedAt: updated.lastUsedAt,
      },
    });
  });

  app.delete('/api/mcp-tokens/:id', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const tokenId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const removed = store.deleteMcpToken(req.userId!, tokenId);
    if (!removed) {
      res.status(404).json({ error: 'Token not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/mcp-bridge/sync', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as McpNoteSnapshot[]) : [];
    const folders = Array.isArray(req.body?.folders) ? req.body.folders : [];
    store.setMcpBridgeState(req.userId!, notes, folders);
    res.json({ ok: true, count: notes.length, folderCount: folders.length });
  });

  // HTTPS Note & Folder Sharing (owner management)
  app.get('/api/shares', requireActiveUser, (req: AuthenticatedRequest, res) => {
    res.json({ shares: store.listUserShares(req.userId!) });
  });

  app.post('/api/shares', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const targetType = req.body?.targetType === 'folder' ? 'folder' : req.body?.targetType === 'note' ? 'note' : null;
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
    const permission: SharePermission = req.body?.permission === 'readwrite' ? 'readwrite' : 'read';
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const folders = Array.isArray(req.body?.folders) ? (req.body.folders as FolderItem[]) : [];
    const notes = Array.isArray(req.body?.notes) ? (req.body.notes as NoteItem[]) : [];

    if (!targetType || !targetId) {
      res.status(400).json({ error: 'targetType and targetId are required' });
      return;
    }

    const share = store.upsertShareLink({
      ownerUserId: req.userId!,
      targetType,
      targetId,
      title,
      permission,
      folders,
      notes,
    });
    res.status(201).json({ share });
  });

  app.patch('/api/shares/:id', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const shareId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const permission: SharePermission | undefined =
      req.body?.permission === 'readwrite'
        ? 'readwrite'
        : req.body?.permission === 'read'
          ? 'read'
          : undefined;
    const updated = store.updateUserShare(req.userId!, shareId, {
      permission,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      folders: Array.isArray(req.body?.folders) ? (req.body.folders as FolderItem[]) : undefined,
      notes: Array.isArray(req.body?.notes) ? (req.body.notes as NoteItem[]) : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Share link not found' });
      return;
    }
    res.json({ share: updated });
  });

  app.delete('/api/shares/:id', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const shareId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const removed = store.deleteUserShare(req.userId!, shareId);
    if (!removed) {
      res.status(404).json({ error: 'Share link not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/shares/sync', requireActiveUser, (req: AuthenticatedRequest, res) => {
    const snapshots = Array.isArray(req.body?.snapshots) ? req.body.snapshots : [];
    const result = store.syncOwnerShares(req.userId!, snapshots);
    res.json(result);
  });

  // Public HTTPS Shared Link access (anyone with the link)
  app.get('/api/public/share/:token', (req, res) => {
    const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
    const share = store.getPublicShareByToken(token);
    if (!share) {
      res.status(404).json({ error: 'Shared link not found or revoked' });
      return;
    }
    res.json({ share });
  });

  app.put('/api/public/share/:token/notes/:noteId', (req, res) => {
    const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
    const noteId = Array.isArray(req.params.noteId) ? req.params.noteId[0] : req.params.noteId;
    const note = req.body?.note as NoteItem | undefined;
    if (!note || note.id !== noteId) {
      res.status(400).json({ error: 'Valid note payload is required' });
      return;
    }
    const result = store.upsertPublicShareNote(token, note);
    if (result.status === 'not_found') {
      res.status(404).json({ error: 'Shared link not found or revoked' });
      return;
    }
    if (result.status === 'forbidden') {
      res.status(403).json({ error: 'This shared link is read-only' });
      return;
    }
    res.json({ note: result.note, share: result.share });
  });

  app.post('/api/public/share/:token/folders', (req, res) => {
    const token = Array.isArray(req.params.token) ? req.params.token[0] : req.params.token;
    const folder = req.body?.folder as FolderItem | undefined;
    if (!folder || !folder.id) {
      res.status(400).json({ error: 'Valid folder payload is required' });
      return;
    }
    const result = store.createPublicShareFolder(token, folder);
    if (result.status === 'not_found') {
      res.status(404).json({ error: 'Shared link not found or revoked' });
      return;
    }
    if (result.status === 'forbidden') {
      res.status(403).json({ error: 'Folder creation is not allowed on this link' });
      return;
    }
    res.status(201).json({ share: result.share });
  });

  // Coding Agent MCP endpoint
  const mcpHandlers = createMcpRouterHandlers(store);
  app.get('/api/mcp', mcpHandlers.handleGet);
  app.post('/api/mcp', mcpHandlers.handlePost);
  app.delete('/api/mcp', mcpHandlers.handleDelete);

  // Frontend serving
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found');
      }
    });
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled API error:', err);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Unexpected server error' });
  });

  if (
    isProduction &&
    (!process.env.JWT_SECRET ||
      process.env.JWT_SECRET === 'opennote-dev-secret-change-in-docker-env' ||
      process.env.JWT_SECRET === 'replace-with-a-64-char-random-secret' ||
      process.env.JWT_SECRET === 'change-this-to-a-long-random-secret-key')
  ) {
    console.warn(
      '[opennote] WARNING: JWT_SECRET is using a default placeholder. Generate a strong secret in .env (openssl rand -hex 32).',
    );
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`opennote server v${APP_VERSION} listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
