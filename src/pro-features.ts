import type { WhatProFeature } from './license/github-obsidian';

export const PRO_FEATURES: WhatProFeature[] = [
	{
		id: 'large-vault-scans',
		line: 'Benchmark up to 5,000 notes and 200 queries per run instead of the 150-note free cap.',
		gate: {
			file: 'src/modal.ts',
			text: 'if (this.plugin.settings.maxNotes > FREE_MAX_NOTES && !isPro()) { proNotice(LARGE_VAULT_PRO_LEAD); }',
		},
	},
	{
		id: 'strategy-comparison',
		line: 'Compare heading, paragraph, and sliding-window chunkers side by side on Recall@K, MRR, and NDCG.',
		gate: {
			file: 'src/modal.ts',
			text: 'if (this.compareAll && !isPro()) { proNotice(STRATEGY_COMPARE_PRO_LEAD); }',
		},
	},
	{
		id: 'mcp-eval-export',
		line: 'Write MCP eval JSONL datasets and manifest files directly into your vault for Claude Code, Cursor, and Codex.',
		gate: {
			file: 'src/main.ts',
			text: 'if (!isPro()) { proNotice(MCP_EXPORT_PRO_LEAD); return; }',
		},
	},
];
