import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

const DATA_DIR = path.resolve(__dirname, 'data');
const MESSAGES_FILE = path.resolve(DATA_DIR, 'contact-messages.jsonl');

// In-memory rate limit map: ip -> timestamps[]
const rateLimitMap = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 6;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface ContactPayload {
  fullName: string;
  email: string;
  subject: string;
  message: string;
}

function sanitizeSingleLine(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLength);
}

function sanitizeMultiline(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, maxLength);
}

function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const timestamps = rateLimitMap.get(clientKey) ?? [];
  const recent = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitMap.set(clientKey, recent);
    return false;
  }
  recent.push(now);
  rateLimitMap.set(clientKey, recent);
  return true;
}

async function persistInquiry(record: ContactPayload & {id: string; receivedAt: string}) {
  await fs.mkdir(DATA_DIR, {recursive: true});
  const safePath = path.resolve(MESSAGES_FILE);
  if (!safePath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  await fs.appendFile(safePath, JSON.stringify(record) + '\n', {encoding: 'utf8'});
}

async function tryRelayEmail(record: ContactPayload & {id: string; receivedAt: string}): Promise<boolean> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const recipient = (process.env.CONTACT_RECIPIENT_EMAIL || 'gcmadhu00@gmail.com').trim();
  if (!resendKey) {
    return false;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Portfolio Contact <onboarding@resend.dev>',
      to: [recipient],
      reply_to: record.email,
      subject: `[Portfolio Inquiry] ${record.subject}`,
      text: [
        `New inquiry submitted via Madhu G C Portfolio`,
        `Reference ID: ${record.id}`,
        `Received At: ${record.receivedAt}`,
        `Name: ${record.fullName}`,
        `Email: ${record.email}`,
        `Subject: ${record.subject}`,
        '',
        'Message:',
        record.message,
      ].join('\n'),
    }),
  });

  return response.ok;
}

async function createServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({limit: '32kb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ok: true, service: 'portfolio-api'});
  });

  app.get('/api/download-portfolio-zip', async (_req: Request, res: Response) => {
    const zipPath = path.resolve(__dirname, 'madhu-gc-portfolio.zip');
    if (!zipPath.startsWith(__dirname + path.sep)) {
      res.status(403).json({ok: false, error: 'Forbidden'});
      return;
    }
    try {
      await fs.access(zipPath);
      res.download(zipPath, 'madhu-gc-portfolio.zip');
    } catch {
      res.status(404).json({ok: false, error: 'Portfolio archive not found.'});
    }
  });

  app.post('/api/contact', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        ok: false,
        error: 'Too many messages sent recently. Please wait a few minutes or email gcmadhu00@gmail.com directly.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ok: false, error: 'Invalid request payload.'});
      return;
    }

    const fullName = sanitizeSingleLine(body.fullName, 100);
    const email = sanitizeSingleLine(body.email, 160).toLowerCase();
    const subject = sanitizeSingleLine(body.subject, 160);
    const message = sanitizeMultiline(body.message, 3000);

    const fieldErrors: Partial<Record<keyof ContactPayload, string>> = {};
    if (fullName.length < 2) {
      fieldErrors.fullName = 'Please enter your full name (at least 2 characters).';
    }
    if (!EMAIL_PATTERN.test(email)) {
      fieldErrors.email = 'Please enter a valid email address.';
    }
    if (subject.length < 3) {
      fieldErrors.subject = 'Please provide a brief subject (at least 3 characters).';
    }
    if (message.length < 10) {
      fieldErrors.message = 'Please enter a message of at least 10 characters.';
    }

    if (Object.keys(fieldErrors).length > 0) {
      res.status(400).json({
        ok: false,
        error: 'Please check the highlighted fields and try again.',
        fieldErrors,
      });
      return;
    }

    const record = {
      id: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      fullName,
      email,
      subject,
      message,
    };

    try {
      await persistInquiry(record);
      let emailRelayed = false;
      try {
        emailRelayed = await tryRelayEmail(record);
      } catch {
        emailRelayed = false;
      }

      res.status(201).json({
        ok: true,
        id: record.id,
        emailRelayed,
        message: emailRelayed
          ? 'Your message has been delivered to Madhu G C.'
          : 'Your inquiry has been securely recorded. You can also send a direct copy via your email client if needed.',
      });
    } catch {
      res.status(500).json({
        ok: false,
        error: 'Unable to process your message right now. Please email gcmadhu00@gmail.com directly.',
      });
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portfolio server running on http://localhost:${PORT}`);
  });
}

createServer();
