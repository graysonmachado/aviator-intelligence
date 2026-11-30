import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

describe('Firestore Security Rules Comprehensive Verification (All 12 Collections)', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')
  );

  it('enforces global default-deny catch-all and rules_version 2', () => {
    expect(rulesText).toContain("rules_version = '2';");
    expect(rulesText).toContain('match /{document=**} {\n      allow read, write: if false;\n    }');
  });

  it('contains hardened match blocks for all 12 collections in firebase-blueprint.json', () => {
    const collections = Object.keys(blueprint.firestore);
    expect(collections.length).toBe(12);
    for (const colPath of collections) {
      const colName = colPath.split('/')[1];
      expect(rulesText).toContain(`match /${colName}/{`);
    }
  });

  it('requires email_verified and ownerId isolation without blanket reads', () => {
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).not.toMatch(/allow\s+(read|list)\s*:\s*if\s+isSignedIn\(\)\s*;/);
    expect(rulesText).not.toMatch(/allow\s+write\s*:\s*if\s+isSignedIn\(\)\s*;/);
  });

  it('enforces cross-collection relational ownership on child/reference collections', () => {
    expect(rulesText).toContain('ownsDataset(incoming().datasetId)');
    expect(rulesText).toContain('ownsSimulationJob(incoming().jobId)');
    expect(rulesText).toContain('ownsOptionalDataset(incoming().datasetId)');
    expect(rulesText).toContain('ownsOptionalExperiment(incoming().experimentId)');
  });

  it('enforces strict report sections schema, monotonic simulation jobs, and immutable owner fields', () => {
    expect(rulesText).toContain('function isValidReportSections(sections)');
    expect(rulesText).toContain('!(existing().status in [\'completed\', \'failed\'])');
    expect(rulesText).toContain('incoming().completedRounds >= existing().completedRounds');
    expect(rulesText).toContain('incoming().ownerId == existing().ownerId');
    expect(rulesText).toContain('incoming().email == existing().email');
    expect(rulesText).toContain('data.recordCount == data.records.size()');
  });

  it('prevents list enumeration and deletion on users and system_settings', () => {
    const usersBlock = rulesText.slice(
      rulesText.indexOf('match /users/{userId}'),
      rulesText.indexOf('match /game_models/{modelId}')
    );
    expect(usersBlock).not.toContain('allow list:');
    expect(usersBlock).toContain('allow delete: if false;');

    const settingsBlock = rulesText.slice(rulesText.indexOf('match /system_settings/{userId}'));
    expect(settingsBlock).not.toContain('allow list:');
    expect(settingsBlock).toContain('allow delete: if false;');
  });
});
