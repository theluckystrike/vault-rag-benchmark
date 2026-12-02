import { describe, expect, it } from 'vitest';
import { App } from 'obsidian';
import VaultRagBenchmarkPlugin from '../src/main';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import { isPro, MONTHLY_SPONSOR_URL, ONE_TIME_SPONSOR_URL } from '../src/pro';
import manifest from '../manifest.json';

describe('VaultRagBenchmarkPlugin lifecycle', () => {
	it('normalizes settings safely within bounds', () => {
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
		const normalized = normalizeSettings({
			strategy: 'sliding',
			maxChunkTokens: 99999,
			overlapTokens: 9999,
			topK: 99,
			hybridAlpha: 2.5,
			tokenBudgetLimit: 50,
			maxNotes: 99999,
			mcpTarget: 'codex',
			exportFolder: '  Evals/RAG  ',
		});
		expect(normalized.strategy).toBe('sliding');
		expect(normalized.maxChunkTokens).toBe(2048);
		expect(normalized.overlapTokens).toBe(1024);
		expect(normalized.topK).toBe(20);
		expect(normalized.hybridAlpha).toBe(1);
		expect(normalized.tokenBudgetLimit).toBe(256);
		expect(normalized.maxNotes).toBe(5000);
		expect(normalized.mcpTarget).toBe('codex');
		expect(normalized.exportFolder).toBe('Evals/RAG');
	});

	it('loads and unloads cleanly with Free Pro state', async () => {
		const app = new App();
		const plugin = new VaultRagBenchmarkPlugin(app, manifest);
		await plugin.onload();
		expect(plugin.pro).not.toBeNull();
		expect(isPro()).toBe(false);
		expect(plugin.settings.strategy).toBe('heading');
		plugin.onunload();
		expect(plugin.pro).toBeNull();
		expect(plugin.openModals.size).toBe(0);
	});

	it('evaluates an empty vault without throwing', async () => {
		const app = new App();
		const plugin = new VaultRagBenchmarkPlugin(app, manifest);
		await plugin.onload();
		const report = await plugin.evaluateCurrentVault();
		expect(report.scannedNotes).toBe(0);
		expect(report.totalChunks).toBe(0);
		plugin.onunload();
	});

	it('exposes the live GitHub Sponsors native tier URLs', () => {
		expect(ONE_TIME_SPONSOR_URL).toBe(
			'https://github.com/sponsors/theluckystrike/sponsorships?tier_id=690565',
		);
		expect(MONTHLY_SPONSOR_URL).toBe(
			'https://github.com/sponsors/theluckystrike/sponsorships?tier_id=690564',
		);
	});
});
