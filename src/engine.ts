export type ChunkStrategy = 'heading' | 'paragraph' | 'sliding';
export type McpEvalTarget = 'claude-code' | 'cursor' | 'codex';
export type TokenBudgetBand = 'under-budget' | 'optimal' | 'over-budget' | 'oversized-chunk';

export const FREE_MAX_NOTES = 150;
export const PRO_MAX_NOTES = 5000;
export const FREE_MAX_QUERIES = 10;
export const PRO_MAX_QUERIES = 200;

export interface VaultNoteDoc {
	path: string;
	title: string;
	folder: string;
	content: string;
	tags: string[];
	outboundLinks: string[];
	inboundLinks: string[];
}

export interface BenchmarkQuery {
	id: string;
	query: string;
	expectedPaths: string[];
}

export interface RagChunk {
	id: string;
	notePath: string;
	noteTitle: string;
	folder: string;
	heading: string;
	text: string;
	tokenCount: number;
	indexInNote: number;
}

export interface RetrievedChunkResult {
	chunkId: string;
	notePath: string;
	heading: string;
	bm25Score: number;
	semanticScore: number;
	hybridScore: number;
	matchedTerms: string[];
	tokenCount: number;
}

export interface QueryEvalResult {
	id: string;
	query: string;
	expectedPaths: string[];
	topHits: RetrievedChunkResult[];
	recallAtK: number;
	precisionAtK: number;
	mrr: number;
	ndcgAtK: number;
	matchedExpected: string[];
	missedExpected: string[];
}

export interface FolderBudgetHeat {
	folder: string;
	noteCount: number;
	chunkCount: number;
	totalTokens: number;
	avgTokensPerNote: number;
	maxChunkTokens: number;
	overBudgetNotes: number;
	band: TokenBudgetBand;
}

export interface OrphanAuditItem {
	path: string;
	title: string;
	folder: string;
	tokenCount: number;
	inboundCount: number;
	outboundCount: number;
	kind: 'orphan' | 'dead-end' | 'low-signal-stub';
}

export interface StrategyComparisonRow {
	strategy: ChunkStrategy;
	chunkCount: number;
	avgChunkTokens: number;
	avgRecallAtK: number;
	avgMrr: number;
	avgNdcgAtK: number;
}

export interface VaultRagBenchmarkInput {
	notes: VaultNoteDoc[];
	queries: BenchmarkQuery[];
	strategy?: ChunkStrategy;
	maxChunkTokens?: number;
	overlapTokens?: number;
	topK?: number;
	hybridAlpha?: number;
	tokenBudgetLimit?: number;
	isPro?: boolean;
	compareStrategies?: boolean;
}

export interface VaultRagBenchmarkReport {
	strategy: ChunkStrategy;
	topK: number;
	scannedNotes: number;
	truncatedNotes: number;
	evaluatedQueries: number;
	truncatedQueries: number;
	totalChunks: number;
	totalTokens: number;
	avgChunkTokens: number;
	avgRecallAtK: number;
	avgPrecisionAtK: number;
	avgMrr: number;
	avgNdcgAtK: number;
	queryResults: QueryEvalResult[];
	heatmap: FolderBudgetHeat[];
	orphans: OrphanAuditItem[];
	comparisons: StrategyComparisonRow[];
	markdownSummary: string;
}

const STOP_WORDS = new Set([
	'a',
	'an',
	'and',
	'are',
	'as',
	'at',
	'be',
	'by',
	'for',
	'from',
	'in',
	'is',
	'it',
	'of',
	'on',
	'or',
	'that',
	'the',
	'this',
	'to',
	'with',
]);

function round4(n: number): number {
	return Math.round(n * 10000) / 10000;
}

export function estimateTokens(text: string): number {
	const cleaned = text.trim();
	if (!cleaned) return 0;
	const words = cleaned.split(/\s+/).filter(Boolean);
	const symbols = (cleaned.match(/[{}()[\];:,.<>/?=+*`~#-]/g) ?? []).length;
	return Math.max(1, Math.ceil(words.length * 1.25 + symbols * 0.25));
}

export function tokenizeText(text: string): string[] {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9\s-]/g, ' ')
		.split(/\s+/)
		.map((t) => t.replace(/^-+|-+$/g, ''))
		.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function buildTrigrams(text: string): Map<string, number> {
	const norm = ` ${text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()} `;
	const map = new Map<string, number>();
	if (norm.length < 3) return map;
	for (let i = 0; i <= norm.length - 3; i++) {
		const gram = norm.slice(i, i + 3);
		map.set(gram, (map.get(gram) ?? 0) + 1);
	}
	return map;
}

export function cosineTrigramSimilarity(a: string, b: string): number {
	const ta = buildTrigrams(a);
	const tb = buildTrigrams(b);
	if (ta.size === 0 || tb.size === 0) return 0;
	let dot = 0;
	let magA = 0;
	let magB = 0;
	for (const [k, va] of ta) {
		magA += va * va;
		const vb = tb.get(k);
		if (vb !== undefined) dot += va * vb;
	}
	for (const vb of tb.values()) magB += vb * vb;
	if (magA === 0 || magB === 0) return 0;
	return round4(dot / (Math.sqrt(magA) * Math.sqrt(magB)));
}

function splitWordsIntoWindows(
	words: string[],
	maxTokens: number,
	overlapTokens: number,
): string[] {
	const maxWords = Math.max(12, Math.floor(maxTokens / 1.3));
	const overlapWords = Math.min(Math.floor(maxWords / 2), Math.max(0, Math.floor(overlapTokens / 1.3)));
	const step = Math.max(1, maxWords - overlapWords);
	const out: string[] = [];
	for (let i = 0; i < words.length; i += step) {
		const slice = words.slice(i, i + maxWords).join(' ').trim();
		if (slice) out.push(slice);
		if (i + maxWords >= words.length) break;
	}
	return out;
}

export function chunkMarkdownNote(
	note: VaultNoteDoc,
	strategy: ChunkStrategy = 'heading',
	maxChunkTokens = 256,
	overlapTokens = 32,
): RagChunk[] {
	const safeMax = Math.max(32, Math.min(4096, Math.round(maxChunkTokens)));
	const safeOverlap = Math.max(0, Math.min(Math.floor(safeMax / 2), Math.round(overlapTokens)));
	const content = note.content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
	if (!content) return [];

	const rawSections: Array<{ heading: string; text: string }> = [];

	if (strategy === 'heading') {
		const lines = content.split(/\r?\n/);
		let currentHeading = note.title || 'Intro';
		let buf: string[] = [];
		const flush = () => {
			const joined = buf.join('\n').trim();
			if (joined) rawSections.push({ heading: currentHeading, text: joined });
			buf = [];
		};
		for (const line of lines) {
			const match = /^(#{1,4})\s+(.+)$/.exec(line.trim());
			if (match && match[2]) {
				flush();
				currentHeading = match[2].trim();
			} else {
				buf.push(line);
			}
		}
		flush();
	} else if (strategy === 'paragraph') {
		const paras = content.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean);
		let acc = '';
		for (const para of paras) {
			const candidate = acc ? `${acc}\n\n${para}` : para;
			if (acc && estimateTokens(candidate) > safeMax) {
				rawSections.push({ heading: note.title || 'Paragraph', text: acc });
				acc = para;
			} else {
				acc = candidate;
			}
		}
		if (acc) rawSections.push({ heading: note.title || 'Paragraph', text: acc });
	} else {
		const words = content.split(/\s+/).filter(Boolean);
		const windows = splitWordsIntoWindows(words, safeMax, safeOverlap);
		for (let i = 0; i < windows.length; i++) {
			const win = windows[i];
			if (win) rawSections.push({ heading: `${note.title} #${i + 1}`, text: win });
		}
	}

	const chunks: RagChunk[] = [];
	let idx = 0;
	for (const sec of rawSections) {
		const tokens = estimateTokens(sec.text);
		if (tokens <= safeMax || strategy === 'sliding') {
			chunks.push({
				id: `${note.path}#c${idx}`,
				notePath: note.path,
				noteTitle: note.title,
				folder: note.folder || '(root)',
				heading: sec.heading,
				text: sec.text,
				tokenCount: tokens,
				indexInNote: idx,
			});
			idx++;
		} else {
			const windows = splitWordsIntoWindows(sec.text.split(/\s+/).filter(Boolean), safeMax, safeOverlap);
			for (const w of windows) {
				chunks.push({
					id: `${note.path}#c${idx}`,
					notePath: note.path,
					noteTitle: note.title,
					folder: note.folder || '(root)',
					heading: sec.heading,
					text: w,
					tokenCount: estimateTokens(w),
					indexInNote: idx,
				});
				idx++;
			}
		}
	}

	return chunks;
}

export function scoreBm25Hybrid(
	query: string,
	chunks: RagChunk[],
	topK = 5,
	hybridAlpha = 0.65,
): RetrievedChunkResult[] {
	if (chunks.length === 0) return [];
	const qTerms = tokenizeText(query);
	const alpha = Math.max(0, Math.min(1, hybridAlpha));
	const k1 = 1.5;
	const b = 0.75;

	const docTokens = chunks.map((c) => tokenizeText(`${c.noteTitle} ${c.heading} ${c.text}`));
	const avgDocLen =
		docTokens.reduce((sum, arr) => sum + arr.length, 0) / Math.max(1, docTokens.length);

	const df = new Map<string, number>();
	for (const tokens of docTokens) {
		const seen = new Set(tokens);
		for (const term of seen) {
			df.set(term, (df.get(term) ?? 0) + 1);
		}
	}

	const N = chunks.length;
	const rawScores: Array<{
		chunk: RagChunk;
		bm25: number;
		semantic: number;
		matched: string[];
	}> = [];

	let maxBm25 = 0;
	for (let i = 0; i < chunks.length; i++) {
		const chunk = chunks[i];
		const tokens = docTokens[i];
		if (!chunk || !tokens) continue;
		const tf = new Map<string, number>();
		for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

		let bm25 = 0;
		const matched: string[] = [];
		for (const term of new Set(qTerms)) {
			const freq = tf.get(term) ?? 0;
			if (freq === 0) continue;
			matched.push(term);
			const docFreq = df.get(term) ?? 0;
			const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
			const denom = freq + k1 * (1 - b + b * (tokens.length / Math.max(1, avgDocLen)));
			bm25 += idf * ((freq * (k1 + 1)) / Math.max(0.0001, denom));
		}
		if (bm25 > maxBm25) maxBm25 = bm25;
		const semantic = cosineTrigramSimilarity(query, `${chunk.noteTitle} ${chunk.heading} ${chunk.text}`);
		rawScores.push({ chunk, bm25, semantic, matched });
	}

	const scored: RetrievedChunkResult[] = rawScores
		.map((row) => {
			const normBm25 = maxBm25 > 0 ? row.bm25 / maxBm25 : 0;
			const hybrid = alpha * normBm25 + (1 - alpha) * row.semantic;
			return {
				chunkId: row.chunk.id,
				notePath: row.chunk.notePath,
				heading: row.chunk.heading,
				bm25Score: round4(row.bm25),
				semanticScore: round4(row.semantic),
				hybridScore: round4(hybrid),
				matchedTerms: row.matched.sort(),
				tokenCount: row.chunk.tokenCount,
			};
		})
		.sort((a, bRow) => {
			if (bRow.hybridScore !== a.hybridScore) return bRow.hybridScore - a.hybridScore;
			if (bRow.bm25Score !== a.bm25Score) return bRow.bm25Score - a.bm25Score;
			return a.chunkId.localeCompare(bRow.chunkId);
		});

	return scored.slice(0, Math.max(1, topK));
}

export function evaluateBenchmarkQueries(
	queries: BenchmarkQuery[],
	chunks: RagChunk[],
	topK = 5,
	hybridAlpha = 0.65,
): QueryEvalResult[] {
	return queries.map((q) => {
		const hits = scoreBm25Hybrid(q.query, chunks, topK, hybridAlpha);
		const expectedSet = new Set(q.expectedPaths);
		const seenExpected = new Set<string>();
		let firstRelevantRank = 0;
		let dcg = 0;

		for (let i = 0; i < hits.length; i++) {
			const hit = hits[i];
			if (!hit) continue;
			if (expectedSet.has(hit.notePath) && !seenExpected.has(hit.notePath)) {
				seenExpected.add(hit.notePath);
				if (firstRelevantRank === 0) firstRelevantRank = i + 1;
				dcg += 1 / Math.log2(i + 2);
			}
		}

		const idealHits = Math.min(expectedSet.size, hits.length);
		let idcg = 0;
		for (let i = 0; i < idealHits; i++) {
			idcg += 1 / Math.log2(i + 2);
		}

		const matchedExpected = q.expectedPaths.filter((p) => seenExpected.has(p));
		const missedExpected = q.expectedPaths.filter((p) => !seenExpected.has(p));
		const recallAtK = expectedSet.size > 0 ? round4(seenExpected.size / expectedSet.size) : 0;
		const precisionAtK = hits.length > 0 ? round4(seenExpected.size / hits.length) : 0;
		const mrr = firstRelevantRank > 0 ? round4(1 / firstRelevantRank) : 0;
		const ndcgAtK = idcg > 0 ? round4(dcg / idcg) : 0;

		return {
			id: q.id,
			query: q.query,
			expectedPaths: [...q.expectedPaths],
			topHits: hits,
			recallAtK,
			precisionAtK,
			mrr,
			ndcgAtK,
			matchedExpected,
			missedExpected,
		};
	});
}

export function buildTokenBudgetHeatmap(
	notes: VaultNoteDoc[],
	chunks: RagChunk[],
	tokenBudgetLimit = 1024,
): FolderBudgetHeat[] {
	const limit = Math.max(128, tokenBudgetLimit);
	const byFolder = new Map<
		string,
		{ noteCount: number; chunkCount: number; totalTokens: number; maxChunkTokens: number; overBudgetNotes: number }
	>();

	for (const note of notes) {
		const folder = note.folder || '(root)';
		const entry = byFolder.get(folder) ?? {
			noteCount: 0,
			chunkCount: 0,
			totalTokens: 0,
			maxChunkTokens: 0,
			overBudgetNotes: 0,
		};
		const noteTokens = estimateTokens(note.content);
		entry.noteCount++;
		entry.totalTokens += noteTokens;
		if (noteTokens > limit) entry.overBudgetNotes++;
		byFolder.set(folder, entry);
	}

	for (const chunk of chunks) {
		const entry = byFolder.get(chunk.folder);
		if (!entry) continue;
		entry.chunkCount++;
		if (chunk.tokenCount > entry.maxChunkTokens) entry.maxChunkTokens = chunk.tokenCount;
	}

	const rows: FolderBudgetHeat[] = [];
	for (const [folder, stats] of byFolder.entries()) {
		const avgTokensPerNote = Math.round(stats.totalTokens / Math.max(1, stats.noteCount));
		let band: TokenBudgetBand = 'optimal';
		if (stats.maxChunkTokens > Math.round(limit * 0.5)) {
			band = 'oversized-chunk';
		} else if (stats.overBudgetNotes > 0) {
			band = 'over-budget';
		} else if (avgTokensPerNote < Math.round(limit * 0.25)) {
			band = 'under-budget';
		}
		rows.push({
			folder,
			noteCount: stats.noteCount,
			chunkCount: stats.chunkCount,
			totalTokens: stats.totalTokens,
			avgTokensPerNote,
			maxChunkTokens: stats.maxChunkTokens,
			overBudgetNotes: stats.overBudgetNotes,
			band,
		});
	}

	return rows.sort((a, b) => b.totalTokens - a.totalTokens || a.folder.localeCompare(b.folder));
}

export function auditOrphanContext(notes: VaultNoteDoc[]): OrphanAuditItem[] {
	const items: OrphanAuditItem[] = [];
	for (const note of notes) {
		const tokenCount = estimateTokens(note.content);
		const inboundCount = note.inboundLinks.length;
		const outboundCount = note.outboundLinks.length;
		if (inboundCount === 0 && outboundCount === 0) {
			items.push({
				path: note.path,
				title: note.title,
				folder: note.folder || '(root)',
				tokenCount,
				inboundCount,
				outboundCount,
				kind: 'orphan',
			});
		} else if (tokenCount < 40) {
			items.push({
				path: note.path,
				title: note.title,
				folder: note.folder || '(root)',
				tokenCount,
				inboundCount,
				outboundCount,
				kind: 'low-signal-stub',
			});
		} else if (inboundCount > 0 && outboundCount === 0) {
			items.push({
				path: note.path,
				title: note.title,
				folder: note.folder || '(root)',
				tokenCount,
				inboundCount,
				outboundCount,
				kind: 'dead-end',
			});
		}
	}
	return items.sort((a, b) => a.path.localeCompare(b.path));
}

export function exportMcpEvalBundle(
	report: VaultRagBenchmarkReport,
	target: McpEvalTarget = 'claude-code',
): { jsonl: string; manifestJson: string; markdown: string } {
	const lines = report.queryResults.map((qr) =>
		JSON.stringify({
			id: qr.id,
			target,
			query: qr.query,
			expected_paths: qr.expectedPaths,
			retrieved_paths: qr.topHits.map((h) => h.notePath),
			recall_at_k: qr.recallAtK,
			mrr: qr.mrr,
			ndcg_at_k: qr.ndcgAtK,
			missed_paths: qr.missedExpected,
		}),
	);

	const manifestJson = JSON.stringify(
		{
			schema: 'notemods.mcp-rag-eval.v1',
			target,
			strategy: report.strategy,
			topK: report.topK,
			scannedNotes: report.scannedNotes,
			evaluatedQueries: report.evaluatedQueries,
			metrics: {
				avgRecallAtK: report.avgRecallAtK,
				avgPrecisionAtK: report.avgPrecisionAtK,
				avgMrr: report.avgMrr,
				avgNdcgAtK: report.avgNdcgAtK,
			},
		},
		null,
		2,
	);

	return {
		jsonl: lines.join('\n'),
		manifestJson,
		markdown: report.markdownSummary,
	};
}

export function parseQueriesSetting(raw: string): BenchmarkQuery[] {
	const lines = raw
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0 && !l.startsWith('#'));

	return lines.map((line, index) => {
		const parts = line.split('|').map((p) => p.trim());
		const query = parts[0] ?? '';
		const expectedPaths = (parts[1] ?? '')
			.split(',')
			.map((p) => p.trim())
			.filter(Boolean);
		return {
			id: `q${index + 1}`,
			query,
			expectedPaths,
		};
	});
}

function buildMarkdownSummary(
	strategy: ChunkStrategy,
	topK: number,
	scannedNotes: number,
	totalChunks: number,
	avgRecallAtK: number,
	avgMrr: number,
	avgNdcgAtK: number,
	heatmap: FolderBudgetHeat[],
	orphans: OrphanAuditItem[],
): string {
	const lines: string[] = [
		'# Vault RAG Benchmark Report',
		'',
		`- Strategy: ${strategy}`,
		`- Top K: ${topK}`,
		`- Scanned notes: ${scannedNotes}`,
		`- Total chunks: ${totalChunks}`,
		`- Avg Recall@${topK}: ${(avgRecallAtK * 100).toFixed(1)}%`,
		`- Avg MRR: ${avgMrr.toFixed(4)}`,
		`- Avg NDCG@${topK}: ${avgNdcgAtK.toFixed(4)}`,
		`- Orphan / stub findings: ${orphans.length}`,
		'',
		'## Token Budget Heatmap',
		'',
		'| Folder | Notes | Chunks | Total Tokens | Max Chunk | Band |',
		'| --- | ---: | ---: | ---: | ---: | --- |',
	];

	for (const row of heatmap) {
		lines.push(
			`| ${row.folder} | ${row.noteCount} | ${row.chunkCount} | ${row.totalTokens} | ${row.maxChunkTokens} | ${row.band} |`,
		);
	}

	return lines.join('\n');
}

export function runVaultRagBenchmark(input: VaultRagBenchmarkInput): VaultRagBenchmarkReport {
	const isPro = Boolean(input.isPro);
	const strategy: ChunkStrategy = input.strategy ?? 'heading';
	const maxChunkTokens = input.maxChunkTokens ?? 256;
	const overlapTokens = input.overlapTokens ?? 32;
	const topK = Math.max(1, Math.min(20, Math.round(input.topK ?? 5)));
	const hybridAlpha = input.hybridAlpha ?? 0.65;
	const tokenBudgetLimit = input.tokenBudgetLimit ?? 1024;

	const maxNotes = isPro ? PRO_MAX_NOTES : FREE_MAX_NOTES;
	const maxQueries = isPro ? PRO_MAX_QUERIES : FREE_MAX_QUERIES;

	const scanned = input.notes.slice(0, maxNotes);
	const truncatedNotes = Math.max(0, input.notes.length - scanned.length);
	const activeQueries = input.queries.slice(0, maxQueries);
	const truncatedQueries = Math.max(0, input.queries.length - activeQueries.length);

	const chunks: RagChunk[] = [];
	for (const note of scanned) {
		chunks.push(...chunkMarkdownNote(note, strategy, maxChunkTokens, overlapTokens));
	}

	const queryResults = evaluateBenchmarkQueries(activeQueries, chunks, topK, hybridAlpha);
	const totalTokens = chunks.reduce((sum, c) => sum + c.tokenCount, 0);
	const avgChunkTokens = chunks.length > 0 ? Math.round(totalTokens / chunks.length) : 0;

	const avgRecallAtK =
		queryResults.length > 0
			? round4(queryResults.reduce((s, r) => s + r.recallAtK, 0) / queryResults.length)
			: 0;
	const avgPrecisionAtK =
		queryResults.length > 0
			? round4(queryResults.reduce((s, r) => s + r.precisionAtK, 0) / queryResults.length)
			: 0;
	const avgMrr =
		queryResults.length > 0
			? round4(queryResults.reduce((s, r) => s + r.mrr, 0) / queryResults.length)
			: 0;
	const avgNdcgAtK =
		queryResults.length > 0
			? round4(queryResults.reduce((s, r) => s + r.ndcgAtK, 0) / queryResults.length)
			: 0;

	const heatmap = buildTokenBudgetHeatmap(scanned, chunks, tokenBudgetLimit);
	const orphans = auditOrphanContext(scanned);

	const comparisons: StrategyComparisonRow[] = [];
	if (isPro && input.compareStrategies) {
		const strategies: ChunkStrategy[] = ['heading', 'paragraph', 'sliding'];
		for (const strat of strategies) {
			const stratChunks: RagChunk[] = [];
			for (const note of scanned) {
				stratChunks.push(...chunkMarkdownNote(note, strat, maxChunkTokens, overlapTokens));
			}
			const stratResults = evaluateBenchmarkQueries(activeQueries, stratChunks, topK, hybridAlpha);
			const stratTokens = stratChunks.reduce((sum, c) => sum + c.tokenCount, 0);
			comparisons.push({
				strategy: strat,
				chunkCount: stratChunks.length,
				avgChunkTokens: stratChunks.length > 0 ? Math.round(stratTokens / stratChunks.length) : 0,
				avgRecallAtK:
					stratResults.length > 0
						? round4(stratResults.reduce((s, r) => s + r.recallAtK, 0) / stratResults.length)
						: 0,
				avgMrr:
					stratResults.length > 0
						? round4(stratResults.reduce((s, r) => s + r.mrr, 0) / stratResults.length)
						: 0,
				avgNdcgAtK:
					stratResults.length > 0
						? round4(stratResults.reduce((s, r) => s + r.ndcgAtK, 0) / stratResults.length)
						: 0,
			});
		}
	}

	const markdownSummary = buildMarkdownSummary(
		strategy,
		topK,
		scanned.length,
		chunks.length,
		avgRecallAtK,
		avgMrr,
		avgNdcgAtK,
		heatmap,
		orphans,
	);

	return {
		strategy,
		topK,
		scannedNotes: scanned.length,
		truncatedNotes,
		evaluatedQueries: activeQueries.length,
		truncatedQueries,
		totalChunks: chunks.length,
		totalTokens,
		avgChunkTokens,
		avgRecallAtK,
		avgPrecisionAtK,
		avgMrr,
		avgNdcgAtK,
		queryResults,
		heatmap,
		orphans,
		comparisons,
		markdownSummary,
	};
}
