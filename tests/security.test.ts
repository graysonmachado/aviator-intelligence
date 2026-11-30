import { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServerApp, VerifiedTokenClaims } from '../server';
import {
  executeValidatedBackendTool,
  GeneratedReportArtifact,
  WorkspaceResearchContext,
} from '../src/server/aiResearcher';
import { PRESET_STRATEGIES } from '../src/engine/strategy';
import { getTrustedAllowedHosts } from '../src/server/allowedHosts';

const TEST_TOKENS: Record<string, VerifiedTokenClaims> = {
  'token-user-a': {
    uid: 'user_alice_001',
    email: 'alice@research.local',
    email_verified: true,
  },
  'token-user-b': {
    uid: 'user_bob_002',
    email: 'bob@research.local',
    email_verified: true,
  },
  'token-unverified': {
    uid: 'user_unverified_003',
    email: 'unverified@research.local',
    email_verified: false,
  },
  'token-bad-uid': {
    uid: '../admin$override',
    email: 'bad@research.local',
    email_verified: true,
  },
};

describe('Production Security Hardening Verification (Multi-User API, IDOR & Gemini Tool Guards)', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const app = createServerApp({
      verifyToken: async (token: string) => {
        const claims = TEST_TOKENS[token];
        if (!claims) {
          throw new Error('Invalid or expired token');
        }
        return claims;
      },
    });

    await new Promise<void>((resolve) => {
      const server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        closeServer = () =>
          new Promise<void>((res) => {
            server.close(() => res());
          });
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (closeServer) {
      await closeServer();
    }
  });

  it('rejects unauthenticated, forged, unverified, and malformed-UID tokens on protected API routes', async () => {
    const noAuth = await fetch(`${baseUrl}/api/games/models`);
    expect(noAuth.status).toBe(401);

    const forged = await fetch(`${baseUrl}/api/games/models`, {
      headers: { Authorization: 'Bearer forged-token' },
    });
    expect(forged.status).toBe(401);

    const unverified = await fetch(`${baseUrl}/api/games/models`, {
      headers: { Authorization: 'Bearer token-unverified' },
    });
    expect(unverified.status).toBe(403);

    const badUid = await fetch(`${baseUrl}/api/games/models`, {
      headers: { Authorization: 'Bearer token-bad-uid' },
    });
    expect(badUid.status).toBe(401);
  });

  it('enforces security headers while preserving iframe compatibility', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('x-frame-options')).toBeNull();
  });

  it('prevents cross-user IDOR access between User A and User B on simulation jobs', async () => {
    const createRes = await fetch(`${baseUrl}/api/simulate/job`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        gameCategory: 'crash',
        modelId: 'aviator-crash-v1',
        strategy: PRESET_STRATEGIES[0],
        startingBankroll: 1000,
        roundsPerExperiment: 50,
        experimentsCount: 2,
        seed: 42,
      }),
    });
    expect(createRes.status).toBe(202);
    const { jobId } = (await createRes.json()) as { jobId: string };
    expect(jobId).toMatch(/^job_[0-9]+_[a-f0-9]{12}$/);

    // User A can read own job
    const ownerRead = await fetch(`${baseUrl}/api/simulate/job/${jobId}`, {
      headers: { Authorization: 'Bearer token-user-a' },
    });
    expect(ownerRead.status).toBe(200);

    // User B MUST receive 403 Forbidden (no cross-user job status or result export)
    const crossUserRead = await fetch(`${baseUrl}/api/simulate/job/${jobId}`, {
      headers: { Authorization: 'Bearer token-user-b' },
    });
    expect(crossUserRead.status).toBe(403);
    const bodyB = (await crossUserRead.json()) as { error?: string; result?: unknown };
    expect(bodyB.result).toBeUndefined();

    // Malformed jobId is rejected with 400
    const invalidIdRead = await fetch(`${baseUrl}/api/simulate/job/bad$id`, {
      headers: { Authorization: 'Bearer token-user-a' },
    });
    expect(invalidIdRead.status).toBe(400);
  });

  it('rejects malformed or oversized AI research context payloads via Zod', async () => {
    const badRes = await fetch(`${baseUrl}/api/ai/research`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-user-a',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: 'Analyze my data',
        history: [],
        context: {
          datasets: [
            {
              id: 'invalid/id$attempt',
              name: 'Bad',
              gameCategory: 'crash',
              provenance: 'synthetic',
              recordCount: 1,
              records: [],
            },
          ],
          strategies: [],
          recentExperiments: [],
        },
      }),
    });
    expect(badRes.status).toBe(400);
  });

  it('validates Gemini backend tool arguments and blocks unverified workspace references', () => {
    const userAContext: WorkspaceResearchContext = {
      datasets: [
        {
          id: 'ds_alice_001',
          name: 'Alice Crash Sample',
          gameCategory: 'crash',
          provenance: 'synthetic',
          recordCount: 25,
          records: Array.from({ length: 25 }, (_, i) => ({
            roundId: `r_${i + 1}`,
            value: Number((1.1 + (i % 5) * 0.4).toFixed(2)),
            timestamp: '2026-01-01T00:00:00.000Z',
          })),
        },
      ],
      strategies: [PRESET_STRATEGIES[0]],
      recentExperiments: [
        {
          id: 'sim_alice_001',
          gameCategory: 'crash',
          gameModelName: 'Aviator Crash Model',
          strategyName: 'Fixed Stake',
          seed: 42,
          roundsPerExperiment: 100,
          experimentsCount: 10,
          summary: { meanRoiPct: -1.0 },
        },
      ],
    };

    const reportOut: { report: GeneratedReportArtifact | null } = { report: null };

    // Reject NaN / out-of-range tool arguments
    const badEv = executeValidatedBackendTool(
      'calculateExpectedValue',
      { gameCategory: 'crash', targetMultiplier: Number.NaN },
      userAContext,
      reportOut
    ) as { error?: string };
    expect(badEv.error).toContain('Invalid tool arguments');

    const badSim = executeValidatedBackendTool(
      'runSimulation',
      { gameCategory: 'crash', roundsPerExperiment: 99999999 },
      userAContext,
      reportOut
    ) as { error?: string };
    expect(badSim.error).toContain('Invalid tool arguments');

    // Reject unknown tool names
    const unknownTool = executeValidatedBackendTool(
      'deleteDatabase',
      { collection: 'datasets' },
      userAContext,
      reportOut
    ) as { error?: string };
    expect(unknownTool.error).toContain('Unknown or unauthorized tool');

    // Verify generateResearchReport strips cross-user / unverified datasetId & experimentId
    executeValidatedBackendTool(
      'generateResearchReport',
      {
        title: 'Controlled Study',
        researchQuestion: 'How does house edge impact ROI?',
        gameCategory: 'crash',
        gameModelName: 'Aviator Crash Model',
        datasetId: 'ds_bob_secret_999',
        datasetName: 'Bob Secret Dataset',
        experimentId: 'sim_bob_secret_999',
        experimentAssumptions: '1000 virtual credits, 1% house edge.',
        statisticalObservations: 'Sample mean matches theoretical expectation.',
        simulationMethodology: 'Seeded Monte Carlo.',
        strategyComparison: 'Fixed stake vs progressive.',
        riskAnalysis: 'Negative EV compounds over volume.',
        confidenceIntervals: '95% CI reported.',
        limitations: 'Theoretical simulation only.',
        conclusions: 'No strategy overcomes negative EV.',
      },
      userAContext,
      reportOut
    );
    expect(reportOut.report).not.toBeNull();
    expect(reportOut.report!.datasetId).toBe('');
    expect(reportOut.report!.experimentId).toBe('');
  });

  it('restricts allowedHosts to explicit trusted preview/deployment hosts and returns 404 JSON on unknown /api/* routes', async () => {
    const hosts = getTrustedAllowedHosts({
      NG_ALLOWED_HOSTS: 'ais-dev-demo-123.asia-southeast1.run.app',
      APP_URL: 'https://ais-dev-demo-123.asia-southeast1.run.app',
    });
    expect(Array.isArray(hosts)).toBe(true);
    expect(hosts).toContain('localhost');
    expect(hosts).toContain('127.0.0.1');
    expect(hosts).toContain('ais-dev-demo-123.asia-southeast1.run.app');
    expect(hosts).toContain('ais-pre-demo-123.asia-southeast1.run.app');
    expect(hosts).not.toContain('evil.example.com');

    const unknownApi = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(unknownApi.status).toBe(404);
    const body = (await unknownApi.json()) as { error?: string };
    expect(body.error).toBe('API endpoint not found.');
  });
});
