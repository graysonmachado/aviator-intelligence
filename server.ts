import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { runHistoricalBacktest } from './src/engine/backtester';
import { generateSyntheticDataset, parseCsvOrJsonDataset } from './src/engine/dataParser';
import { getAllGameDefinitions, getGameModel } from './src/engine/games';
import {
  calculateRiskMetrics,
  compareStrategiesSimulation,
  runMonteCarloSimulation,
} from './src/engine/simulator';
import { analyzeObservations } from './src/engine/statistics';
import {
  BacktestRequestSchema,
  GameCategorySchema,
  SimulationRequestSchema,
  SimulationResultPayload,
  StrategyConfigSchema,
} from './src/engine/types';
import { runAiResearchTurn } from './src/server/aiResearcher';
import { getTrustedAllowedHosts } from './src/server/allowedHosts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_JOBS_PER_USER = 25;
const MAX_ACTIVE_JOBS_PER_USER = 5;
const MAX_TOTAL_JOBS = 500;

export interface VerifiedTokenClaims {
  uid: string;
  email?: string;
  email_verified?: boolean;
}

export interface ServerAppOptions {
  verifyToken?: (token: string) => Promise<VerifiedTokenClaims>;
}

// Read projectId from firebase-applet-config.json for Firebase ID token verification
let firebaseProjectId = process.env.GOOGLE_CLOUD_PROJECT || '';
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    if (parsed?.projectId && parsed.projectId !== 'remixed-project-id') {
      firebaseProjectId = parsed.projectId;
    }
  } catch {
    // Ignore malformed config file
  }
}

function getDefaultTokenVerifier() {
  const adminApp = getApps().length
    ? getApp()
    : initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);

  return async (token: string): Promise<VerifiedTokenClaims> => {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      email_verified: decoded.email_verified,
    };
  };
}

interface AuthenticatedRequest extends Request {
  userId?: string;
  userEmail?: string;
}

interface AsyncSimulationJob {
  id: string;
  ownerId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  totalRounds: number;
  completedRounds: number;
  progressPct: number;
  result?: SimulationResultPayload;
  error?: string;
  createdAt: number;
}

export function createServerApp(options: ServerAppOptions = {}) {
  const verifyToken = options.verifyToken ?? getDefaultTokenVerifier();
  const simulationJobs = new Map<string, AsyncSimulationJob>();

  function pruneExpiredJobs(now = Date.now()) {
    for (const [id, job] of simulationJobs.entries()) {
      if (now - job.createdAt > JOB_TTL_MS && (job.status === 'completed' || job.status === 'failed')) {
        simulationJobs.delete(id);
      }
    }
  }

  async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token || token.length > 8192) {
      res.status(401).json({ error: 'Authentication required. Invalid token.' });
      return;
    }
    try {
      const decoded = await verifyToken(token);
      if (!decoded?.uid || !SAFE_ID_REGEX.test(decoded.uid)) {
        res.status(401).json({ error: 'Invalid user identity in token.' });
        return;
      }
      if (decoded.email_verified !== true) {
        res.status(403).json({ error: 'Verified email is required to access research endpoints.' });
        return;
      }
      req.userId = decoded.uid;
      req.userEmail = decoded.email;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  // Baseline security headers (preserve iframe compatibility; do not set X-Frame-Options)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'aviator-intelligence' });
  });

  app.get('/googleecdfffcbf69e8c2e.html', (_req, res) => {
    const verificationPath = path.resolve(__dirname, 'public', 'googleecdfffcbf69e8c2e.html');
    if (fs.existsSync(verificationPath)) {
      res.type('text/html; charset=utf-8').sendFile(verificationPath);
      return;
    }
    res.type('text/html; charset=utf-8').send('google-site-verification: googleecdfffcbf69e8c2e.html\n');
  });

  app.get('/api/games/models', requireAuth, (_req, res) => {
    res.json({ models: getAllGameDefinitions() });
  });

  // Parse & validate CSV / JSON dataset (max 4MB raw text)
  const ParseDataSchema = z.object({
    rawText: z.string().min(1).max(4_000_000),
    format: z.enum(['csv', 'json']),
    gameCategory: GameCategorySchema,
  });

  app.post('/api/data/parse', requireAuth, (req, res) => {
    const parsed = ParseDataSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid dataset upload payload.', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = parseCsvOrJsonDataset(
        parsed.data.rawText,
        parsed.data.format,
        parsed.data.gameCategory
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse dataset.' });
    }
  });

  // Generate synthetic dataset
  const GenerateSyntheticSchema = z.object({
    gameCategory: GameCategorySchema,
    count: z.number().int().min(20).max(1000),
    seed: z.number().int(),
    houseEdge: z.number().finite().min(0).max(0.25).optional(),
  });

  app.post('/api/data/synthetic', requireAuth, (req, res) => {
    const parsed = GenerateSyntheticSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid synthetic generator parameters.' });
      return;
    }
    const generated = generateSyntheticDataset({
      category: parsed.data.gameCategory,
      count: parsed.data.count,
      seed: parsed.data.seed,
      houseEdge: parsed.data.houseEdge,
    });
    res.json(generated);
  });

  // Statistical analysis endpoint
  const AnalyzeStatsSchema = z.object({
    values: z.array(z.number().finite()).min(1).max(10_000),
    gameCategory: GameCategorySchema,
  });

  app.post('/api/stats/analyze', requireAuth, (req, res) => {
    const parsed = AnalyzeStatsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid statistics request.' });
      return;
    }
    res.json({ stats: analyzeObservations(parsed.data.values, parsed.data.gameCategory) });
  });

  // Theoretical EV & risk endpoint
  const TheoreticalSchema = z.object({
    gameCategory: GameCategorySchema,
    targetMultiplier: z.number().finite().min(1.01).max(10_000),
    houseEdge: z.number().finite().min(0).max(0.5).optional(),
    startingBankroll: z.number().finite().min(10).max(10_000_000).optional(),
    stakeAmount: z.number().finite().min(0.1).max(1_000_000).optional(),
    horizonRounds: z.number().int().min(1).max(100_000).optional(),
  });

  app.post('/api/probability/analyze', requireAuth, (req, res) => {
    const parsed = TheoreticalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid probability calculation input.' });
      return;
    }
    const model = getGameModel(parsed.data.gameCategory);
    const theoretical = model.calculateTheoreticalMetrics(parsed.data.targetMultiplier, {
      houseEdge: parsed.data.houseEdge,
    });
    const risk = calculateRiskMetrics({
      gameCategory: parsed.data.gameCategory,
      startingBankroll: parsed.data.startingBankroll ?? 1000,
      currentBankroll: parsed.data.startingBankroll ?? 1000,
      stakeAmount: parsed.data.stakeAmount ?? 10,
      targetMultiplier: parsed.data.targetMultiplier,
      horizonRounds: parsed.data.horizonRounds ?? 500,
      houseEdge: parsed.data.houseEdge,
    });
    res.json({ theoretical, risk, formulas: model.definition.formulas });
  });

  // Synchronous Monte Carlo Simulation
  app.post('/api/simulate/run', requireAuth, (req, res) => {
    const parsed = SimulationRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid simulation parameters.', details: parsed.error.flatten() });
      return;
    }
    const totalRounds = parsed.data.roundsPerExperiment * parsed.data.experimentsCount;
    if (totalRounds > 1_000_000) {
      res.status(400).json({ error: 'Total round workload exceeds 1,000,000 round safety cap.' });
      return;
    }
    const result = runMonteCarloSimulation(parsed.data);
    res.json({ result });
  });

  // Asynchronous Batch Monte Carlo Job
  app.post('/api/simulate/job', requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = SimulationRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid simulation job parameters.' });
      return;
    }
    const totalRounds = parsed.data.roundsPerExperiment * parsed.data.experimentsCount;
    if (totalRounds > 2_000_000) {
      res.status(400).json({ error: 'Total round workload exceeds 2,000,000 round limit.' });
      return;
    }

    pruneExpiredJobs();

    const userId = req.userId!;
    const userJobs = Array.from(simulationJobs.values()).filter((j) => j.ownerId === userId);
    const activeUserJobs = userJobs.filter((j) => j.status === 'queued' || j.status === 'running');
    if (activeUserJobs.length >= MAX_ACTIVE_JOBS_PER_USER) {
      res.status(429).json({ error: 'Too many concurrent simulation jobs for this account.' });
      return;
    }

    // Evict oldest finished job for this user if at per-user retention cap
    if (userJobs.length >= MAX_JOBS_PER_USER) {
      const oldestFinished = userJobs
        .filter((j) => j.status === 'completed' || j.status === 'failed')
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldestFinished) {
        simulationJobs.delete(oldestFinished.id);
      } else {
        res.status(429).json({ error: 'Simulation job queue capacity reached for this account.' });
        return;
      }
    }

    if (simulationJobs.size >= MAX_TOTAL_JOBS) {
      const oldestGlobalFinished = Array.from(simulationJobs.values())
        .filter((j) => j.status === 'completed' || j.status === 'failed')
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldestGlobalFinished) {
        simulationJobs.delete(oldestGlobalFinished.id);
      } else {
        res.status(503).json({ error: 'Simulation runner is temporarily at capacity.' });
        return;
      }
    }

    const jobId = `job_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const job: AsyncSimulationJob = {
      id: jobId,
      ownerId: userId,
      status: 'queued',
      totalRounds,
      completedRounds: 0,
      progressPct: 0,
      createdAt: Date.now(),
    };
    simulationJobs.set(jobId, job);

    // Execute in background slice so HTTP returns immediately with jobId
    setImmediate(() => {
      job.status = 'running';
      try {
        const result = runMonteCarloSimulation(parsed.data, jobId, (completed, total) => {
          job.completedRounds = completed;
          job.progressPct = Number(((completed / Math.max(1, total)) * 100).toFixed(1));
        });
        job.completedRounds = totalRounds;
        job.progressPct = 100;
        job.status = 'completed';
        job.result = result;
      } catch (err) {
        job.status = 'failed';
        job.error = err instanceof Error ? err.message : 'Simulation execution failed.';
      }
    });

    res.status(202).json({ jobId, status: job.status, totalRounds });
  });

  app.get('/api/simulate/job/:jobId', requireAuth, (req: AuthenticatedRequest, res) => {
    const jobId = req.params.jobId;
    if (!jobId || !SAFE_ID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid simulation job identifier.' });
      return;
    }
    pruneExpiredJobs();
    const job = simulationJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Simulation job not found.' });
      return;
    }
    if (job.ownerId !== req.userId) {
      res.status(403).json({ error: 'Access denied to simulation job.' });
      return;
    }
    res.json({
      id: job.id,
      status: job.status,
      totalRounds: job.totalRounds,
      completedRounds: job.completedRounds,
      progressPct: job.progressPct,
      result: job.status === 'completed' ? job.result : undefined,
      error: job.error,
    });
  });

  // Strategy Comparison
  const CompareSchema = z.object({
    gameCategory: GameCategorySchema,
    strategies: z.array(StrategyConfigSchema).min(1).max(10),
    startingBankroll: z.number().finite().min(10).max(10_000_000),
    roundsPerExperiment: z.number().int().min(10).max(50_000),
    experimentsCount: z.number().int().min(1).max(200),
    seed: z.number().int(),
  });

  app.post('/api/simulate/compare', requireAuth, (req, res) => {
    const parsed = CompareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid comparison payload.' });
      return;
    }
    const comparisons = compareStrategiesSimulation(parsed.data);
    res.json({ comparisons });
  });

  // Historical Backtesting
  app.post('/api/backtest/run', requireAuth, (req, res) => {
    const parsed = BacktestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid backtest parameters.', details: parsed.error.flatten() });
      return;
    }
    const result = runHistoricalBacktest(parsed.data);
    res.json({ result });
  });

  // Gemini AI Researcher
  const SummaryPrimitiveSchema = z.union([
    z.number().finite(),
    z.string().max(128),
    z.boolean(),
    z.array(z.number().finite()).max(10),
  ]);

  const AiRequestSchema = z.object({
    message: z.string().min(1).max(4000),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().max(12000),
        })
      )
      .max(30)
      .default([]),
    context: z.object({
      datasets: z
        .array(
          z.object({
            id: z.string().min(1).max(128).regex(SAFE_ID_REGEX),
            name: z.string().min(1).max(160),
            gameCategory: GameCategorySchema,
            provenance: z.enum(['synthetic', 'user_imported', 'publicly_sourced', 'theoretical_model']),
            recordCount: z.number().int().min(0).max(1_000_000),
            records: z
              .array(
                z.object({
                  roundId: z.string().max(64),
                  value: z.number().finite(),
                  timestamp: z.string().max(64),
                })
              )
              .max(1000),
          })
        )
        .max(25)
        .default([]),
      strategies: z.array(StrategyConfigSchema).max(30).default([]),
      recentExperiments: z
        .array(
          z.object({
            id: z.string().min(1).max(128).regex(SAFE_ID_REGEX),
            gameCategory: GameCategorySchema,
            gameModelName: z.string().min(1).max(120),
            strategyName: z.string().min(1).max(120),
            seed: z.number().int(),
            roundsPerExperiment: z.number().int().min(1).max(500_000),
            experimentsCount: z.number().int().min(1).max(500),
            summary: z
              .record(z.string().max(64), SummaryPrimitiveSchema)
              .refine((obj) => Object.keys(obj).length <= 40, 'Summary has too many fields'),
          })
        )
        .max(20)
        .default([]),
    }),
  });

  app.post('/api/ai/research', requireAuth, async (req, res) => {
    const parsed = AiRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid AI research request.', details: parsed.error.flatten() });
      return;
    }
    try {
      const response = await runAiResearchTurn({
        message: parsed.data.message,
        history: parsed.data.history,
        context: parsed.data.context,
      });
      res.json(response);
    } catch (err) {
      console.error('AI Researcher error:', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({ error: 'AI Researcher service is currently unavailable.' });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = createServerApp();

  // Vite middleware in dev or static files in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: getTrustedAllowedHosts(),
        hmr: process.env.DISABLE_HMR !== 'true',
        ...(process.env.DISABLE_HMR === 'true' ? { ws: false as const } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/assets/*', (_req, res) => {
      res.status(404).json({ error: 'Static asset not found.' });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AVIATOR INTELLIGENCE server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectRun = Boolean(process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
