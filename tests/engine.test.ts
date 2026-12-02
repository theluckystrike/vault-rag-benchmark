import { describe, expect, it } from 'vitest';
import {
	auditOrphanContext,
	buildTokenBudgetHeatmap,
	chunkMarkdownNote,
	cosineTrigramSimilarity,
	estimateTokens,
	evaluateBenchmarkQueries,
	exportMcpEvalBundle,
	FREE_MAX_NOTES,
	FREE_MAX_QUERIES,
	parseQueriesSetting,
	runVaultRagBenchmark,
	scoreBm25Hybrid,
	tokenizeText,
	type VaultNoteDoc,
} from '../src/engine';

const SAMPLE_NOTES: VaultNoteDoc[] = [
	{
		path: 'Architecture/Auth-Flow.md',
		title: 'Auth-Flow',
		folder: 'Architecture',
		content:
			'---\ntags: [security]\n---\n# Device Flow\nGitHub OAuth device flow exchanges a short code for a read-only profile token.\n\n## Token Storage\nSecret storage keeps the token off disk in plain settings files.',
		tags: ['security'],
		outboundLinks: ['Architecture/Cache-Policy.md'],
		inboundLinks: ['Architecture/Cache-Policy.md'],
	},
	{
		path: 'Architecture/Cache-Policy.md',
		title: 'Cache-Policy',
		folder: 'Architecture',
		content:
			'# Sponsor Cache\nSuccessful sponsor checks cache for seven days and continue working offline for fourteen days.',
		tags: ['security'],
		outboundLinks: ['Architecture/Auth-Flow.md'],
		inboundLinks: ['Architecture/Auth-Flow.md'],
	},
	{
		path: 'Guides/Chunking-Notes.md',
		title: 'Chunking-Notes',
		folder: 'Guides',
		content:
			'# Heading Chunks\nSplitting Markdown on headings keeps semantic sections intact for BM25 hybrid retrieval across technical architecture documents and daily engineering logs.\n\n## Overlap Windows\nSliding token windows prevent context loss across paragraph boundaries when long prose sections exceed the configured retrieval ceiling.',
		tags: ['rag'],
		outboundLinks: [],
		inboundLinks: ['Architecture/Auth-Flow.md'],
	},
	{
		path: 'Inbox/Orphan-Idea.md',
		title: 'Orphan-Idea',
		folder: 'Inbox',
		content: 'Quick note about vector embeddings with zero links to any other note in the vault.',
		tags: [],
		outboundLinks: [],
		inboundLinks: [],
	},
];

describe('vault-rag-benchmark engine', () => {
	it('estimates tokens for prose and empty strings', () => {
		expect(estimateTokens('')).toBe(0);
		expect(estimateTokens('   ')).toBe(0);
		expect(estimateTokens('hello world')).toBeGreaterThanOrEqual(2);
	});

	it('tokenizes text and removes stop words', () => {
		const tokens = tokenizeText('The BM25 retrieval engine is fast and local.');
		expect(tokens).toContain('bm25');
		expect(tokens).toContain('retrieval');
		expect(tokens).not.toContain('the');
		expect(tokens).not.toContain('and');
	});

	it('computes trigram cosine similarity symmetrically', () => {
		const ab = cosineTrigramSimilarity('oauth device flow', 'device flow oauth');
		const ba = cosineTrigramSimilarity('device flow oauth', 'oauth device flow');
		expect(ab).toBe(ba);
		expect(ab).toBeGreaterThan(0.6);
		expect(cosineTrigramSimilarity('oauth', '')).toBe(0);
	});

	it('strips YAML frontmatter and splits by headings', () => {
		const chunks = chunkMarkdownNote(SAMPLE_NOTES[0]!, 'heading', 256, 32);
		expect(chunks.length).toBe(2);
		expect(chunks[0]!.heading).toBe('Device Flow');
		expect(chunks[1]!.heading).toBe('Token Storage');
		expect(chunks[0]!.text).not.toContain('tags: [security]');
	});

	it('splits by paragraph blocks respecting max chunk tokens', () => {
		const longNote: VaultNoteDoc = {
			...SAMPLE_NOTES[0]!,
			content: `${'alpha '.repeat(40)}\n\n${'beta '.repeat(40)}`,
		};
		const chunks = chunkMarkdownNote(longNote, 'paragraph', 70, 10);
		expect(chunks.length).toBe(2);
	});

	it('splits with sliding token windows and overlap', () => {
		const longNote: VaultNoteDoc = {
			...SAMPLE_NOTES[0]!,
			content: Array.from({ length: 120 }, (_, i) => `term${i}`).join(' '),
		};
		const chunks = chunkMarkdownNote(longNote, 'sliding', 64, 16);
		expect(chunks.length).toBeGreaterThanOrEqual(3);
		expect(chunks[0]!.heading).toContain('#1');
	});

	it('returns empty chunks for blank notes', () => {
		const blank: VaultNoteDoc = { ...SAMPLE_NOTES[0]!, content: '   \n  ' };
		expect(chunkMarkdownNote(blank, 'heading')).toEqual([]);
	});

	it('ranks relevant chunks first with BM25 hybrid scoring', () => {
		const chunks = SAMPLE_NOTES.flatMap((n) => chunkMarkdownNote(n, 'heading', 256, 32));
		const hits = scoreBm25Hybrid('github oauth device flow token', chunks, 3, 0.65);
		expect(hits.length).toBe(3);
		expect(hits[0]!.notePath).toBe('Architecture/Auth-Flow.md');
		expect(hits[0]!.matchedTerms).toContain('oauth');
	});

	it('returns empty hits when chunk corpus is empty', () => {
		expect(scoreBm25Hybrid('test query', [], 5, 0.65)).toEqual([]);
	});

	it('computes exact Recall@K, Precision@K, MRR, and NDCG@K', () => {
		const chunks = SAMPLE_NOTES.flatMap((n) => chunkMarkdownNote(n, 'heading', 256, 32));
		const res = evaluateBenchmarkQueries(
			[
				{ id: 'q1', query: 'sponsor cache offline fourteen days', expectedPaths: ['Architecture/Cache-Policy.md'] },
				{ id: 'q2', query: 'sliding token windows markdown headings', expectedPaths: ['Guides/Chunking-Notes.md'] },
			],
			chunks,
			3,
			0.65,
		);
		expect(res[0]!.recallAtK).toBe(1);
		expect(res[0]!.mrr).toBe(1);
		expect(res[0]!.ndcgAtK).toBe(1);
		expect(res[1]!.recallAtK).toBe(1);
	});

	it('tracks missed expected paths cleanly when retrieval misses', () => {
		const chunks = chunkMarkdownNote(SAMPLE_NOTES[0]!, 'heading', 256, 32);
		const res = evaluateBenchmarkQueries(
			[{ id: 'q1', query: 'unrelated astronomy nebula', expectedPaths: ['Missing/Galaxy.md'] }],
			chunks,
			2,
			0.65,
		);
		expect(res[0]!.recallAtK).toBe(0);
		expect(res[0]!.mrr).toBe(0);
		expect(res[0]!.missedExpected).toEqual(['Missing/Galaxy.md']);
	});

	it('builds folder token budget heatmap with over-budget flags', () => {
		const bigNote: VaultNoteDoc = {
			...SAMPLE_NOTES[0]!,
			path: 'Archive/Huge.md',
			folder: 'Archive',
			content: 'word '.repeat(500),
		};
		const notes = [...SAMPLE_NOTES, bigNote];
		const chunks = notes.flatMap((n) => chunkMarkdownNote(n, 'heading', 256, 32));
		const heatmap = buildTokenBudgetHeatmap(notes, chunks, 400);
		const archiveRow = heatmap.find((h) => h.folder === 'Archive');
		expect(archiveRow).toBeDefined();
		expect(archiveRow!.overBudgetNotes).toBe(1);
		expect(['over-budget', 'oversized-chunk']).toContain(archiveRow!.band);
	});

	it('audits orphan notes, dead-end sinks, and low-signal stubs', () => {
		const stubNote: VaultNoteDoc = {
			path: 'Notes/Tiny.md',
			title: 'Tiny',
			folder: 'Notes',
			content: 'Short stub.',
			tags: [],
			outboundLinks: ['Architecture/Auth-Flow.md'],
			inboundLinks: [],
		};
		const audit = auditOrphanContext([...SAMPLE_NOTES, stubNote]);
		expect(audit.find((a) => a.path === 'Inbox/Orphan-Idea.md')?.kind).toBe('orphan');
		expect(audit.find((a) => a.path === 'Guides/Chunking-Notes.md')?.kind).toBe('dead-end');
		expect(audit.find((a) => a.path === 'Notes/Tiny.md')?.kind).toBe('low-signal-stub');
	});

	it('parses benchmark query lines and ignores comments', () => {
		const parsed = parseQueriesSetting(
			'# comment\noauth token | Architecture/Auth-Flow.md, Architecture/Cache-Policy.md\n\nchunking | Guides/Chunking-Notes.md',
		);
		expect(parsed.length).toBe(2);
		expect(parsed[0]!.expectedPaths).toEqual([
			'Architecture/Auth-Flow.md',
			'Architecture/Cache-Policy.md',
		]);
	});

	it('enforces Free note cap at 150 notes and expands in Pro', () => {
		const manyNotes: VaultNoteDoc[] = Array.from({ length: 165 }, (_, i) => ({
			path: `Notes/Note-${i}.md`,
			title: `Note-${i}`,
			folder: 'Notes',
			content: `# Section ${i}\nLocal retrieval test note number ${i}.`,
			tags: [],
			outboundLinks: [],
			inboundLinks: [],
		}));
		const freeRep = runVaultRagBenchmark({ notes: manyNotes, queries: [], isPro: false });
		expect(freeRep.scannedNotes).toBe(FREE_MAX_NOTES);
		expect(freeRep.truncatedNotes).toBe(15);

		const proRep = runVaultRagBenchmark({ notes: manyNotes, queries: [], isPro: true });
		expect(proRep.scannedNotes).toBe(165);
		expect(proRep.truncatedNotes).toBe(0);
	});

	it('enforces Free query cap at 10 queries and expands in Pro', () => {
		const manyQueries = Array.from({ length: 14 }, (_, i) => ({
			id: `q${i}`,
			query: `oauth token ${i}`,
			expectedPaths: ['Architecture/Auth-Flow.md'],
		}));
		const freeRep = runVaultRagBenchmark({ notes: SAMPLE_NOTES, queries: manyQueries, isPro: false });
		expect(freeRep.evaluatedQueries).toBe(FREE_MAX_QUERIES);
		expect(freeRep.truncatedQueries).toBe(4);

		const proRep = runVaultRagBenchmark({ notes: SAMPLE_NOTES, queries: manyQueries, isPro: true });
		expect(proRep.evaluatedQueries).toBe(14);
		expect(proRep.truncatedQueries).toBe(0);
	});

	it('compares all three chunking strategies only when Pro is active', () => {
		const queries = [
			{ id: 'q1', query: 'oauth device flow', expectedPaths: ['Architecture/Auth-Flow.md'] },
		];
		const freeRep = runVaultRagBenchmark({
			notes: SAMPLE_NOTES,
			queries,
			isPro: false,
			compareStrategies: true,
		});
		expect(freeRep.comparisons.length).toBe(0);

		const proRep = runVaultRagBenchmark({
			notes: SAMPLE_NOTES,
			queries,
			isPro: true,
			compareStrategies: true,
		});
		expect(proRep.comparisons.map((c) => c.strategy)).toEqual(['heading', 'paragraph', 'sliding']);
	});

	it('exports valid JSONL and manifest for Claude Code, Cursor, and Codex', () => {
		const report = runVaultRagBenchmark({
			notes: SAMPLE_NOTES,
			queries: [
				{ id: 'q1', query: 'oauth device flow', expectedPaths: ['Architecture/Auth-Flow.md'] },
			],
			isPro: true,
		});
		for (const target of ['claude-code', 'cursor', 'codex'] as const) {
			const bundle = exportMcpEvalBundle(report, target);
			const line = JSON.parse(bundle.jsonl) as { target: string; id: string };
			const manifest = JSON.parse(bundle.manifestJson) as { schema: string; target: string };
			expect(line.target).toBe(target);
			expect(manifest.schema).toBe('notemods.mcp-rag-eval.v1');
			expect(manifest.target).toBe(target);
		}
	});

	it('builds a Markdown summary containing heatmap headers', () => {
		const report = runVaultRagBenchmark({
			notes: SAMPLE_NOTES,
			queries: [{ id: 'q1', query: 'device flow', expectedPaths: ['Architecture/Auth-Flow.md'] }],
		});
		expect(report.markdownSummary).toContain('# Vault RAG Benchmark Report');
		expect(report.markdownSummary).toContain('| Folder | Notes | Chunks |');
	});

	it('handles empty vault gracefully with zeroed metrics', () => {
		const report = runVaultRagBenchmark({ notes: [], queries: [] });
		expect(report.scannedNotes).toBe(0);
		expect(report.totalChunks).toBe(0);
		expect(report.avgRecallAtK).toBe(0);
		expect(report.heatmap).toEqual([]);
	});

	it('respects hybridAlpha extremes (pure BM25 vs pure trigram)', () => {
		const chunks = SAMPLE_NOTES.flatMap((n) => chunkMarkdownNote(n, 'heading', 256, 32));
		const pureBm25 = scoreBm25Hybrid('github oauth device flow', chunks, 2, 1);
		const pureSem = scoreBm25Hybrid('github oauth device flow', chunks, 2, 0);
		expect(pureBm25[0]!.notePath).toBe('Architecture/Auth-Flow.md');
		expect(pureSem[0]!.hybridScore).toBe(pureSem[0]!.semanticScore);
	});

	it('splits oversized single heading section into overlapping sub-chunks', () => {
		const hugeHeading: VaultNoteDoc = {
			path: 'Specs/Long.md',
			title: 'Long',
			folder: 'Specs',
			content: `# Giant Section\n${Array.from({ length: 240 }, (_, i) => `token${i}`).join(' ')}`,
			tags: [],
			outboundLinks: [],
			inboundLinks: [],
		};
		const chunks = chunkMarkdownNote(hugeHeading, 'heading', 80, 16);
		expect(chunks.length).toBeGreaterThanOrEqual(3);
		expect(chunks.every((c) => c.heading === 'Giant Section')).toBe(true);
	});
});
