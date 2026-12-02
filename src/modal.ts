import { Modal, Notice, type App } from 'obsidian';
import {
	FREE_MAX_NOTES,
	runVaultRagBenchmark,
	type ChunkStrategy,
	type VaultRagBenchmarkReport,
} from './engine';
import type VaultRagBenchmarkPlugin from './main';
import {
	isPro,
	LARGE_VAULT_PRO_LEAD,
	proNotice,
	STRATEGY_COMPARE_PRO_LEAD,
} from './pro';

export function renderRagBenchmarkReport(
	parent: HTMLElement,
	report: VaultRagBenchmarkReport,
): void {
	const summary = parent.createDiv({ cls: 'vrb-kpi-grid' });
	const kpis: Array<[string, string]> = [
		['Scanned notes', String(report.scannedNotes)],
		['Total chunks', String(report.totalChunks)],
		[`Recall@${report.topK}`, `${(report.avgRecallAtK * 100).toFixed(1)}%`],
		['Mean MRR', report.avgMrr.toFixed(3)],
		[`NDCG@${report.topK}`, report.avgNdcgAtK.toFixed(3)],
		['Orphan findings', String(report.orphans.length)],
	];
	for (const [label, value] of kpis) {
		const card = summary.createDiv({ cls: 'vrb-kpi-card' });
		card.createDiv({ text: label, cls: 'vrb-kpi-label' });
		card.createDiv({ text: value, cls: 'vrb-kpi-value' });
	}

	if (report.comparisons.length > 0) {
		parent.createEl('h4', { text: 'Chunk strategy comparison', cls: 'vrb-section-title' });
		const table = parent.createEl('table', { cls: 'vrb-table' });
		const thead = table.createEl('thead').createEl('tr');
		for (const h of ['Strategy', 'Chunks', 'Avg tokens', `Recall@${report.topK}`, 'MRR', `NDCG@${report.topK}`]) {
			thead.createEl('th', { text: h });
		}
		const tbody = table.createEl('tbody');
		for (const row of report.comparisons) {
			const tr = tbody.createEl('tr');
			tr.createEl('td', { text: row.strategy });
			tr.createEl('td', { text: String(row.chunkCount) });
			tr.createEl('td', { text: String(row.avgChunkTokens) });
			tr.createEl('td', { text: `${(row.avgRecallAtK * 100).toFixed(1)}%` });
			tr.createEl('td', { text: row.avgMrr.toFixed(3) });
			tr.createEl('td', { text: row.avgNdcgAtK.toFixed(3) });
		}
	}

	parent.createEl('h4', { text: 'Token budget heatmap', cls: 'vrb-section-title' });
	if (report.heatmap.length === 0) {
		parent.createDiv({ text: 'No notes matched the current scope.', cls: 'vrb-empty' });
	} else {
		const table = parent.createEl('table', { cls: 'vrb-table' });
		const thead = table.createEl('thead').createEl('tr');
		for (const h of ['Folder', 'Notes', 'Chunks', 'Total tokens', 'Max chunk', 'Band']) {
			thead.createEl('th', { text: h });
		}
		const tbody = table.createEl('tbody');
		for (const row of report.heatmap.slice(0, 12)) {
			const tr = tbody.createEl('tr');
			tr.createEl('td', { text: row.folder });
			tr.createEl('td', { text: String(row.noteCount) });
			tr.createEl('td', { text: String(row.chunkCount) });
			tr.createEl('td', { text: String(row.totalTokens) });
			tr.createEl('td', { text: String(row.maxChunkTokens) });
			tr.createEl('td', {
				text: row.band,
				cls: `vrb-band vrb-band-${row.band}`,
			});
		}
	}

	parent.createEl('h4', { text: 'Orphan and stub audit', cls: 'vrb-section-title' });
	if (report.orphans.length === 0) {
		parent.createDiv({ text: 'Zero orphan notes or low-signal stubs found.', cls: 'vrb-empty' });
	} else {
		const list = parent.createDiv({ cls: 'vrb-orphan-list' });
		for (const item of report.orphans.slice(0, 10)) {
			const row = list.createDiv({ cls: 'vrb-orphan-row' });
			row.createSpan({ text: item.path, cls: 'vrb-orphan-path' });
			row.createSpan({ text: `${item.tokenCount} tok`, cls: 'vrb-pill' });
			row.createSpan({ text: item.kind, cls: `vrb-pill vrb-kind-${item.kind}` });
		}
	}
}

export class VaultRagBenchmarkModal extends Modal {
	private plugin: VaultRagBenchmarkPlugin;
	private strategy: ChunkStrategy;
	private compareAll = false;
	private lastReport: VaultRagBenchmarkReport | null = null;
	private resultsEl: HTMLElement | null = null;

	constructor(app: App, plugin: VaultRagBenchmarkPlugin) {
		super(app);
		this.plugin = plugin;
		this.strategy = plugin.settings.strategy;
	}

	onOpen(): void {
		this.plugin.openModals.add(this);
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('vrb-modal');

		contentEl.createEl('h2', { text: 'Vault RAG benchmark workbench' });

		const controls = contentEl.createDiv({ cls: 'vrb-controls' });

		const stratField = controls.createDiv({ cls: 'vrb-field' });
		stratField.createEl('label', { text: 'Chunk strategy' });
		const stratSelect = stratField.createEl('select');
		for (const [val, label] of [
			['heading', 'Heading sections'],
			['paragraph', 'Paragraph blocks'],
			['sliding', 'Sliding token window'],
		] as const) {
			const opt = stratSelect.createEl('option', { text: label, value: val });
			if (val === this.strategy) opt.selected = true;
		}
		stratSelect.addEventListener('change', () => {
			this.strategy = stratSelect.value as ChunkStrategy;
			void this.refresh();
		});

		const compareWrap = controls.createDiv({ cls: 'vrb-field' });
		const compareBtn = compareWrap.createEl('button', {
			text: 'Compare all strategies (Pro)',
		});
		compareBtn.addEventListener('click', () => {
			this.compareAll = !this.compareAll;
			if (this.compareAll && !isPro()) { proNotice(STRATEGY_COMPARE_PRO_LEAD); }
			void this.refresh();
		});

		const actions = controls.createDiv({ cls: 'vrb-actions' });
		const copyBtn = actions.createEl('button', { text: 'Copy Markdown' });
		copyBtn.addEventListener('click', () => {
			if (!this.lastReport) return;
			void navigator.clipboard.writeText(this.lastReport.markdownSummary);
			new Notice('Copied benchmark report Markdown.');
		});

		const exportBtn = actions.createEl('button', {
			text: 'Export MCP bundle (Pro)',
			cls: 'mod-cta',
		});
		exportBtn.addEventListener('click', () => {
			if (!this.lastReport) return;
			void this.plugin.exportMcpEvalToVault(this.lastReport);
		});

		this.resultsEl = contentEl.createDiv({ cls: 'vrb-results' });
		void this.refresh();
	}

	private async refresh(): Promise<void> {
		if (!this.resultsEl) return;
		this.resultsEl.empty();

		if (this.plugin.settings.maxNotes > FREE_MAX_NOTES && !isPro()) { proNotice(LARGE_VAULT_PRO_LEAD); }

		const notes = await this.plugin.collectVaultNotes();
		const queries = this.plugin.getConfiguredQueries();
		const report = runVaultRagBenchmark({
			notes,
			queries,
			strategy: this.strategy,
			maxChunkTokens: this.plugin.settings.maxChunkTokens,
			overlapTokens: this.plugin.settings.overlapTokens,
			topK: this.plugin.settings.topK,
			hybridAlpha: this.plugin.settings.hybridAlpha,
			tokenBudgetLimit: this.plugin.settings.tokenBudgetLimit,
			isPro: isPro(),
			compareStrategies: this.compareAll && isPro(),
		});
		this.lastReport = report;
		renderRagBenchmarkReport(this.resultsEl, report);
	}

	onClose(): void {
		this.plugin.openModals.delete(this);
		this.contentEl.empty();
	}
}
