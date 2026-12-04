import { Modal, Notice, Plugin, normalizePath } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { WHAT_PRO_TITLE, createGitHubSponsors } from './license/github-obsidian';
import { setupHello, type HelloController } from './hello/index';
import {
	exportMcpEvalBundle,
	parseQueriesSetting,
	runVaultRagBenchmark,
	type BenchmarkQuery,
	type VaultNoteDoc,
	type VaultRagBenchmarkReport,
} from './engine';
import { VaultRagBenchmarkModal, renderRagBenchmarkReport } from './modal';
import {
	bindPro,
	bindWhatPro,
	isPro,
	MCP_EXPORT_PRO_LEAD,
	openUpgradePage,
	proNotice,
	resetPro,
	SPONSORS,
	UPGRADE_COMMAND_ID,
	UPGRADE_COMMAND_NAME,
} from './pro';
import {
	DEFAULT_SETTINGS,
	normalizeSettings,
	VaultRagBenchmarkSettingTab,
	type VaultRagBenchmarkSettings,
} from './settings';
import { openWhatPro } from './what-pro';
import whatsNew from './whats-new.json';

const PRO_TICK_MS = 60 * 60 * 1000;

export default class VaultRagBenchmarkPlugin extends Plugin {
	settings: VaultRagBenchmarkSettings = { ...DEFAULT_SETTINGS };
	pro: SponsorsManager | null = null;
	hello: HelloController | null = null;
	private settingTab: VaultRagBenchmarkSettingTab | null = null;
	readonly openModals = new Set<Modal>();

	async onload(): Promise<void> {
		this.hello = setupHello(this, whatsNew);
		await this.loadSettings();

		const pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		pro.init();
		this.pro = pro;
		bindPro(pro);
		bindWhatPro(() => this.openWhatPro());
		this.register(
			pro.onChange(() => {
				this.settingTab?.update();
			}),
		);

		this.settingTab = new VaultRagBenchmarkSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);

		this.addRibbonIcon('gauge', 'Open RAG benchmark workbench', () => {
			this.openWorkbenchModal();
		});

		this.addCommand({
			id: 'open-rag-benchmark-workbench',
			name: 'Open RAG benchmark workbench',
			callback: () => {
				this.openWorkbenchModal();
			},
		});

		this.addCommand({
			id: 'copy-rag-benchmark-markdown',
			name: 'Copy RAG benchmark report Markdown',
			callback: () => {
				void this.copyCurrentReportMarkdown();
			},
		});

		this.addCommand({
			id: 'export-mcp-eval-bundle',
			name: 'Export MCP eval bundle to vault',
			callback: () => {
				void this.runAndExportMcpEval();
			},
		});

		this.addCommand({
			id: UPGRADE_COMMAND_ID,
			name: UPGRADE_COMMAND_NAME,
			callback: () => {
				openUpgradePage('command');
			},
		});

		this.addCommand({
			id: 'what-pro-adds',
			name: WHAT_PRO_TITLE,
			callback: () => {
				this.openWhatPro();
			},
		});

		this.registerMarkdownCodeBlockProcessor('vault-rag-benchmark', async (source, el) => {
			const notes = await this.collectVaultNotes();
			const inlineQueries = source.trim()
				? parseQueriesSetting(source)
				: this.getConfiguredQueries();
			const report = runVaultRagBenchmark({
				notes,
				queries: inlineQueries,
				strategy: this.settings.strategy,
				maxChunkTokens: this.settings.maxChunkTokens,
				overlapTokens: this.settings.overlapTokens,
				topK: this.settings.topK,
				hybridAlpha: this.settings.hybridAlpha,
				tokenBudgetLimit: this.settings.tokenBudgetLimit,
				isPro: isPro(),
			});
			renderRagBenchmarkReport(el, report);
		});

		this.registerInterval(
			window.setInterval(() => {
				void this.pro?.refresh();
			}, PRO_TICK_MS),
		);
	}

	onunload(): void {
		for (const modal of [...this.openModals]) {
			modal.close();
		}
		this.openModals.clear();
		resetPro();
		this.pro = null;
		this.hello = null;
		this.settingTab = null;
	}

	openWhatPro(): void {
		const modal = openWhatPro(this.app, this.pro, this.manifest.id, this.manifest.name);
		this.openModals.add(modal);
	}

	openWorkbenchModal(): void {
		const modal = new VaultRagBenchmarkModal(this.app, this);
		modal.open();
	}

	getConfiguredQueries(): BenchmarkQuery[] {
		return parseQueriesSetting(this.settings.benchmarkQueriesText);
	}

	async collectVaultNotes(): Promise<VaultNoteDoc[]> {
		const files = this.app.vault.getMarkdownFiles();
		const scope = this.settings.scopeFolder.trim().replace(/^\/+|\/+$/g, '');
		const filtered = scope
			? files.filter((f) => f.path === scope || f.path.startsWith(`${scope}/`))
			: files;

		const resolved = this.app.metadataCache.resolvedLinks ?? {};
		const inboundMap = new Map<string, string[]>();
		for (const [src, targets] of Object.entries(resolved)) {
			for (const dest of Object.keys(targets ?? {})) {
				const arr = inboundMap.get(dest) ?? [];
				arr.push(src);
				inboundMap.set(dest, arr);
			}
		}

		const docs: VaultNoteDoc[] = [];
		for (const file of filtered) {
			const content = await this.app.vault.cachedRead(file);
			const cache = this.app.metadataCache.getFileCache(file);
			const rawTags = cache?.tags?.map((t) => t.tag.replace(/^#/, '')) ?? [];
			const outbound = Object.keys(resolved[file.path] ?? {});
			const inbound = inboundMap.get(file.path) ?? [];
			docs.push({
				path: file.path,
				title: file.basename,
				folder: file.parent?.path ?? '',
				content,
				tags: rawTags,
				outboundLinks: outbound,
				inboundLinks: inbound,
			});
		}
		return docs;
	}

	async evaluateCurrentVault(): Promise<VaultRagBenchmarkReport> {
		const notes = await this.collectVaultNotes();
		const queries = this.getConfiguredQueries();
		return runVaultRagBenchmark({
			notes,
			queries,
			strategy: this.settings.strategy,
			maxChunkTokens: this.settings.maxChunkTokens,
			overlapTokens: this.settings.overlapTokens,
			topK: this.settings.topK,
			hybridAlpha: this.settings.hybridAlpha,
			tokenBudgetLimit: this.settings.tokenBudgetLimit,
			isPro: isPro(),
		});
	}

	async copyCurrentReportMarkdown(): Promise<void> {
		const report = await this.evaluateCurrentVault();
		await navigator.clipboard.writeText(report.markdownSummary);
		new Notice('Copied RAG benchmark report Markdown.');
	}

	async runAndExportMcpEval(): Promise<void> {
		const report = await this.evaluateCurrentVault();
		await this.exportMcpEvalToVault(report);
	}

	async exportMcpEvalToVault(report: VaultRagBenchmarkReport): Promise<void> {
		if (!isPro()) { proNotice(MCP_EXPORT_PRO_LEAD); return; }
		const target = this.settings.mcpTarget;
		const bundle = exportMcpEvalBundle(report, target);
		const folder = normalizePath(this.settings.exportFolder || DEFAULT_SETTINGS.exportFolder);
		if (!this.app.vault.getAbstractFileByPath(folder)) {
			await this.app.vault.createFolder(folder);
		}
		const stamp = new Date().toISOString().slice(0, 10);
		const jsonlPath = normalizePath(`${folder}/mcp-eval-${target}-${stamp}.jsonl`);
		const manifestPath = normalizePath(`${folder}/mcp-eval-${target}-${stamp}.json`);
		const mdPath = normalizePath(`${folder}/rag-benchmark-${stamp}.md`);

		await this.writeOrUpdateFile(jsonlPath, bundle.jsonl);
		await this.writeOrUpdateFile(manifestPath, bundle.manifestJson);
		await this.writeOrUpdateFile(mdPath, bundle.markdown);
		new Notice(`Exported MCP eval bundle for ${target} to ${folder}.`);
	}

	private async writeOrUpdateFile(path: string, content: string): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing && 'extension' in existing) {
			await this.app.vault.modify(existing as never, content);
		} else {
			await this.app.vault.create(path, content);
		}
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<VaultRagBenchmarkSettings> | null;
		this.settings = normalizeSettings(loaded);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
