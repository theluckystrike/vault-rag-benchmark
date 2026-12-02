import { PluginSettingTab, type App, type Setting, type SettingDefinitionItem } from 'obsidian';
import { helloSettingItems } from './hello/settings';
import {
	proNoticeKind,
	renderProValueCard,
	sponsorsSettingItemsWithWhatPro,
} from './license/github-obsidian';
import {
	FREE_MAX_NOTES,
	PRO_MAX_NOTES,
	type ChunkStrategy,
	type McpEvalTarget,
} from './engine';
import type VaultRagBenchmarkPlugin from './main';
import { PLUGIN_ID, PRO_UI } from './pro';

export interface VaultRagBenchmarkSettings {
	strategy: ChunkStrategy;
	maxChunkTokens: number;
	overlapTokens: number;
	topK: number;
	hybridAlpha: number;
	tokenBudgetLimit: number;
	maxNotes: number;
	scopeFolder: string;
	benchmarkQueriesText: string;
	mcpTarget: McpEvalTarget;
	exportFolder: string;
}

export const DEFAULT_SETTINGS: VaultRagBenchmarkSettings = {
	strategy: 'heading',
	maxChunkTokens: 256,
	overlapTokens: 32,
	topK: 5,
	hybridAlpha: 0.65,
	tokenBudgetLimit: 1024,
	maxNotes: FREE_MAX_NOTES,
	scopeFolder: '',
	benchmarkQueriesText:
		'architecture decision record | Architecture/ADR.md\nretrieval chunk overlap | Notes/RAG-Pipeline.md',
	mcpTarget: 'claude-code',
	exportFolder: 'RAG-Benchmarks',
};

const VALID_STRATEGIES = new Set<ChunkStrategy>(['heading', 'paragraph', 'sliding']);
const VALID_TARGETS = new Set<McpEvalTarget>(['claude-code', 'cursor', 'codex']);

function isChunkStrategy(val: unknown): val is ChunkStrategy {
	return typeof val === 'string' && VALID_STRATEGIES.has(val as ChunkStrategy);
}

function isMcpTarget(val: unknown): val is McpEvalTarget {
	return typeof val === 'string' && VALID_TARGETS.has(val as McpEvalTarget);
}

export function normalizeSettings(
	raw: Partial<VaultRagBenchmarkSettings> | null | undefined,
): VaultRagBenchmarkSettings {
	const rawChunk = Number(raw?.maxChunkTokens);
	const maxChunkTokens = Number.isFinite(rawChunk)
		? Math.max(64, Math.min(2048, Math.round(rawChunk)))
		: DEFAULT_SETTINGS.maxChunkTokens;

	const rawOverlap = Number(raw?.overlapTokens);
	const overlapTokens = Number.isFinite(rawOverlap)
		? Math.max(0, Math.min(Math.floor(maxChunkTokens / 2), Math.round(rawOverlap)))
		: DEFAULT_SETTINGS.overlapTokens;

	const rawTopK = Number(raw?.topK);
	const topK = Number.isFinite(rawTopK)
		? Math.max(1, Math.min(20, Math.round(rawTopK)))
		: DEFAULT_SETTINGS.topK;

	const rawAlpha = Number(raw?.hybridAlpha);
	const hybridAlpha = Number.isFinite(rawAlpha)
		? Math.max(0, Math.min(1, Math.round(rawAlpha * 100) / 100))
		: DEFAULT_SETTINGS.hybridAlpha;

	const rawBudget = Number(raw?.tokenBudgetLimit);
	const tokenBudgetLimit = Number.isFinite(rawBudget)
		? Math.max(256, Math.min(32768, Math.round(rawBudget)))
		: DEFAULT_SETTINGS.tokenBudgetLimit;

	const rawNotes = Number(raw?.maxNotes);
	const maxNotes = Number.isFinite(rawNotes)
		? Math.max(10, Math.min(PRO_MAX_NOTES, Math.round(rawNotes)))
		: DEFAULT_SETTINGS.maxNotes;

	return {
		strategy: isChunkStrategy(raw?.strategy) ? raw.strategy : DEFAULT_SETTINGS.strategy,
		maxChunkTokens,
		overlapTokens,
		topK,
		hybridAlpha,
		tokenBudgetLimit,
		maxNotes,
		scopeFolder: typeof raw?.scopeFolder === 'string' ? raw.scopeFolder.trim() : '',
		benchmarkQueriesText:
			typeof raw?.benchmarkQueriesText === 'string'
				? raw.benchmarkQueriesText
				: DEFAULT_SETTINGS.benchmarkQueriesText,
		mcpTarget: isMcpTarget(raw?.mcpTarget) ? raw.mcpTarget : DEFAULT_SETTINGS.mcpTarget,
		exportFolder:
			typeof raw?.exportFolder === 'string' && raw.exportFolder.trim()
				? raw.exportFolder.trim()
				: DEFAULT_SETTINGS.exportFolder,
	};
}

export class VaultRagBenchmarkSettingTab extends PluginSettingTab {
	private plugin: VaultRagBenchmarkPlugin;

	constructor(app: App, plugin: VaultRagBenchmarkPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			...(this.plugin.hello ? helloSettingItems(this.plugin.hello) : []),
			{
				name: 'Benchmark defaults',
				items: [
					{
						name: 'Chunking strategy',
						desc: 'How Markdown notes split into retrieval chunks.',
						control: {
							type: 'dropdown',
							key: 'strategy',
							options: {
								heading: 'Heading sections',
								paragraph: 'Paragraph blocks',
								sliding: 'Sliding token window',
							},
						},
					},
					{
						name: 'Max chunk tokens',
						desc: 'Target token ceiling per chunk (64 to 2048).',
						control: { type: 'text', key: 'maxChunkTokens', placeholder: '256' },
					},
					{
						name: 'Overlap tokens',
						desc: 'Token overlap between adjacent sliding chunks.',
						control: { type: 'text', key: 'overlapTokens', placeholder: '32' },
					},
					{
						name: 'Top K results',
						desc: 'Number of top chunks evaluated for Recall@K, MRR, and NDCG.',
						control: { type: 'text', key: 'topK', placeholder: '5' },
					},
					{
						name: 'Token budget limit per note',
						desc: 'Notes above this token count trigger over-budget heatmap flags.',
						control: { type: 'text', key: 'tokenBudgetLimit', placeholder: '1024' },
					},
					{
						name: 'Scope folder',
						desc: 'Optional folder prefix to limit benchmarked notes.',
						control: { type: 'text', key: 'scopeFolder', placeholder: 'Architecture' },
					},
					{
						name: 'MCP eval export target',
						desc: 'Target harness format for Pro JSONL eval exports.',
						control: {
							type: 'dropdown',
							key: 'mcpTarget',
							options: {
								'claude-code': 'Claude Code',
								cursor: 'Cursor',
								codex: 'Codex',
							},
						},
					},
					{
						name: 'Export folder',
						desc: 'Vault folder where Pro writes MCP eval JSONL datasets and reports.',
						control: { type: 'text', key: 'exportFolder', placeholder: 'RAG-Benchmarks' },
					},
				],
			},
			{
				name: 'Pro catalog value',
				visible: () => !this.plugin.pro || proNoticeKind(this.plugin.pro) === 'pitch',
				render: (setting: Setting) => {
					setting.settingEl.empty();
					renderProValueCard(setting.settingEl, {
						pluginId: PLUGIN_ID,
						surface: 'settings',
						detail: PRO_UI.proSummary,
					});
				},
			},
			...(this.plugin.pro
				? sponsorsSettingItemsWithWhatPro(this.plugin.pro, PRO_UI, () => this.plugin.openWhatPro())
				: []),
		];
	}

	getControlValue(key: string): unknown {
		const val = (this.plugin.settings as unknown as Record<string, unknown>)[key];
		if (
			key === 'maxChunkTokens' ||
			key === 'overlapTokens' ||
			key === 'topK' ||
			key === 'tokenBudgetLimit'
		) {
			return typeof val === 'number' ? String(val) : '';
		}
		return val;
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'strategy' && isChunkStrategy(value)) {
			this.plugin.settings.strategy = value;
		} else if (key === 'mcpTarget' && isMcpTarget(value)) {
			this.plugin.settings.mcpTarget = value;
		} else if (typeof value === 'string') {
			if (key === 'scopeFolder') this.plugin.settings.scopeFolder = value;
			else if (key === 'exportFolder') this.plugin.settings.exportFolder = value;
			else if (key === 'maxChunkTokens') this.plugin.settings.maxChunkTokens = Number(value);
			else if (key === 'overlapTokens') this.plugin.settings.overlapTokens = Number(value);
			else if (key === 'topK') this.plugin.settings.topK = Number(value);
			else if (key === 'tokenBudgetLimit') this.plugin.settings.tokenBudgetLimit = Number(value);
		}
		this.plugin.settings = normalizeSettings(this.plugin.settings);
		await this.plugin.saveSettings();
	}
}
