import type { App } from 'obsidian';
import type { SponsorsManager } from './license/index';
import {
	showWhatProAdds,
	type WhatProDemoFeature,
	type WhatProModal,
} from './license/github-obsidian';
import {
	exportMcpEvalBundle,
	runVaultRagBenchmark,
	type VaultNoteDoc,
} from './engine';
import { PRO_UI, SPONSORS } from './pro';
import { PRO_FEATURES } from './pro-features';

const SAMPLE_NOTES: VaultNoteDoc[] = [
	{
		path: 'Architecture/Auth-Tokens.md',
		title: 'Auth-Tokens',
		folder: 'Architecture',
		content: '# Token rotation\nOAuth device flow rotates refresh tokens every 7 days and caches sponsor tiers locally.',
		tags: ['security'],
		outboundLinks: ['Architecture/Vault-Sync.md'],
		inboundLinks: ['Architecture/Vault-Sync.md'],
	},
	{
		path: 'Architecture/Vault-Sync.md',
		title: 'Vault-Sync',
		folder: 'Architecture',
		content: '# Local index\nChunking by Markdown heading keeps token counts predictable for local BM25 recall checks.',
		tags: ['rag'],
		outboundLinks: ['Architecture/Auth-Tokens.md'],
		inboundLinks: ['Architecture/Auth-Tokens.md'],
	},
];

const SAMPLE_QUERIES = [
	{ id: 'q1', query: 'oauth device flow token rotation', expectedPaths: ['Architecture/Auth-Tokens.md'] },
	{ id: 'q2', query: 'markdown heading chunking bm25', expectedPaths: ['Architecture/Vault-Sync.md'] },
];

function demoText(el: HTMLElement, label: string, body: string): void {
	el.createEl('p', { text: label, cls: 'setting-item-description' });
	el.createEl('pre', { text: body });
}

const DEMOS: Record<string, WhatProDemoFeature['demo']> = {
	'large-vault-scans': (el) => {
		demoText(
			el,
			'Scale benchmarks across full engineering and research vaults.',
			'Free limit: 150 notes, 10 queries | Pro limit: 5,000 notes, 200 queries',
		);
	},
	'strategy-comparison': (el) => {
		const report = runVaultRagBenchmark({
			notes: SAMPLE_NOTES,
			queries: SAMPLE_QUERIES,
			isPro: true,
			compareStrategies: true,
		});
		const lines = report.comparisons.map(
			(row) => `${row.strategy}: chunks=${row.chunkCount} recall=${row.avgRecallAtK} mrr=${row.avgMrr}`,
		);
		demoText(el, 'Compare all three chunking strategies in one pass.', lines.join('\n'));
	},
	'mcp-eval-export': (el) => {
		const report = runVaultRagBenchmark({
			notes: SAMPLE_NOTES,
			queries: SAMPLE_QUERIES,
			isPro: true,
		});
		const bundle = exportMcpEvalBundle(report, 'claude-code');
		demoText(el, 'JSONL eval dataset ready for Claude Code, Cursor, and Codex.', bundle.jsonl);
	},
};

export function whatProFeatures(): WhatProDemoFeature[] {
	return PRO_FEATURES.map((f) => ({
		...f,
		demo: DEMOS[f.id] ?? ((el: HTMLElement) => void el.createEl('p', { text: f.line })),
	}));
}

export function openWhatPro(
	app: App,
	pro: SponsorsManager | null,
	pluginId: string,
	pluginName: string,
): WhatProModal {
	return showWhatProAdds(
		app,
		pro,
		{
			pluginId,
			pluginName,
			features: whatProFeatures(),
			priceText: PRO_UI.priceText,
		},
		SPONSORS,
	);
}
