# Vault RAG Benchmark

Vault RAG Benchmark measures how well your Markdown vault answers retrieval queries before you connect an AI coding agent. You pick a chunking strategy, run local BM25 and trigram hybrid scoring across your notes, and inspect Recall@K, MRR, and NDCG right inside Obsidian. Every token count and score runs locally in memory with zero cloud calls and zero telemetry.

<img src="https://raw.githubusercontent.com/theluckystrike/vault-rag-benchmark/HEAD/docs/vault-rag-benchmark.gif" alt="Vault RAG Benchmark workbench cycling through BM25 recall scores, folder token budget heatmaps, and Pro MCP eval export" width="720">

## Features

### Local BM25 and hybrid recall scoring

<img src="https://raw.githubusercontent.com/theluckystrike/vault-rag-benchmark/HEAD/docs/rag-workbench.png" alt="Vault RAG Benchmark workbench displaying Recall@5, Mean MRR, chunk counts, and per-query matched notes" width="720">

Guessing whether your notes retrieve well wastes hours. You wire up an MCP server, ask Claude Code or Cursor a question about your architecture docs, and the model pulls the wrong file.

Vault RAG Benchmark fixes that blind spot locally. It splits your notes into heading sections, paragraph blocks, or sliding token windows, then scores your benchmark queries with Okapi BM25 combined with character-trigram cosine similarity. You see exact Recall@K, Precision@K, Mean Reciprocal Rank, and NDCG@K scores for every query, along with which expected notes ranked first and which ones missed the cutoff.

The free MIT core scans up to 150 notes and 10 benchmark queries per run. You also get live `vault-rag-benchmark` fenced code block embeds and one-click Markdown report copy.

### Folder token budget heatmaps and orphan context audits

<img src="https://raw.githubusercontent.com/theluckystrike/vault-rag-benchmark/HEAD/docs/rag-heatmap.png" alt="Vault RAG Benchmark folder token budget heatmap highlighting over-budget folders and orphan context notes" width="720">

Oversized notes silently poison retrieval windows. One 9,000-token meeting dump can crowd out five focused architecture records and push your agent past its prompt budget.

The token budget heatmap aggregates every folder against your configured per-note ceiling. It flags folders as under-budget, optimal, over-budget, or oversized-chunk so you spot bloated notes fast. Right below the heatmap, the orphan audit catches three silent retrieval killers. It lists unlinked orphan notes with zero inbound or outbound links, dead-end sinks that never link outward, and low-signal stubs under 40 tokens.

### Strategy comparison matrix and Pro MCP eval export

<img src="https://raw.githubusercontent.com/theluckystrike/vault-rag-benchmark/HEAD/docs/rag-mcp-export.png" alt="Vault RAG Benchmark Pro comparison matrix across heading, paragraph, and sliding strategies with JSONL MCP eval export" width="720">

Small vaults run fine on default heading splits, but large engineering and research vaults behave differently. Comparing chunk sizes by hand takes forever.

NoteMods Pro raises the scan ceiling from 150 notes to 5,000 notes and expands query suites from 10 to 200 queries. Pro adds a side-by-side strategy matrix that benchmarks heading, paragraph, and sliding-window chunkers in one pass. You can also write structured MCP eval bundles directly into your vault as JSONL datasets, JSON manifests, and Markdown summaries formatted for Claude Code, Cursor, and Codex.

## Install

Install Vault RAG Benchmark straight from Obsidian or through BRAT while the community listing finishes review.

1. Open Settings, go to Community plugins, and turn off Restricted mode if needed.
2. Search for Vault RAG Benchmark, select Install, and toggle Enable.
3. For early access through BRAT, add `theluckystrike/vault-rag-benchmark` in BRAT settings and enable the plugin.
4. Grab the [NoteMods quick install guide](https://notemods.com/install-now/) if you want step-by-step setup help.

## Usage

Open the command palette and run `Open RAG benchmark workbench`, or select the gauge icon in the left ribbon. The modal runs immediately against your configured vault scope and displays six KPI cards across the top.

Switch the chunking strategy dropdown between Heading sections, Paragraph blocks, and Sliding token window to watch Recall@K and MRR respond in real time. Select `Copy Markdown` to paste the report into a sprint review note. Pro users can toggle `Compare all strategies (Pro)` to inspect all three chunkers side by side, or select `Export MCP eval (Pro)` to write `.jsonl` and `.json` evaluation files into your export folder.

You can embed a live benchmark block inside any note with a `vault-rag-benchmark` code fence. Put one query per line using a pipe separator between the query text and comma-separated expected note paths.

```vault-rag-benchmark
oauth device flow token rotation | Architecture/Auth-Flow.md
markdown heading chunk overlap | Guides/Chunking-Notes.md
```

## Settings

Open Settings and select Vault RAG Benchmark to tune the local scorer and export defaults. Chunking strategy selects Heading sections, Paragraph blocks, or Sliding token window as the default splitter, while Max chunk tokens sets the target ceiling per chunk from 64 to 2048 tokens. Overlap tokens controls how many tokens carry over between adjacent sliding chunks, and Top K results sets how many ranked chunks count toward Recall@K, Precision@K, MRR, and NDCG@K.

Token budget limit per note defines the ceiling that triggers over-budget heatmap warnings. Scope folder restricts scans to one folder prefix, or leaves the whole vault active when blank. For Pro exports, MCP eval export target picks Claude Code, Cursor, or Codex formatting for JSONL bundles, and Export folder sets the vault directory where Pro saves those files.

## FAQ

### Does Vault RAG Benchmark upload my notes to an embedding API

No. Chunking, Okapi BM25 indexing, trigram similarity, heatmaps, and orphan audits all run locally inside Obsidian. Your vault stays completely offline unless you choose to sign in with GitHub for Pro verification.

### How does the hybrid score combine BM25 and semantic signals

The engine computes Okapi BM25 scores over stop-word-filtered terms from each chunk's title, heading, and body, then normalizes those scores across the candidate set. It blends normalized BM25 with character-trigram cosine similarity using your hybrid weight so partial stems, identifiers, and compound words still match cleanly.

### Which coding agents can read the Pro MCP eval export

Pro exports standard newline-delimited JSON (`.jsonl`) plus a `notemods.mcp-rag-eval.v1` JSON manifest tagged for Claude Code, Cursor, or Codex. You can version-control those files inside your vault or feed them directly into local retrieval regression scripts.

### What is included in Free vs NoteMods Pro

The free MIT core handles daily checks up to 150 notes and 10 queries with zero account needed. NoteMods Pro costs $29 once (Tier 2, next $49, final $79) or $9 a month, and one sponsorship turns on Pro across every NoteMods plugin.

- [Sponsor $29 once on GitHub Sponsors](https://github.com/sponsors/theluckystrike/sponsorships?tier_id=690565) for lifetime Tier 2 Pro access.
- [Sponsor $9 a month on GitHub Sponsors](https://github.com/sponsors/theluckystrike/sponsorships?tier_id=690564) for monthly Pro access.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $9 a month or more, or $29 once. A total payment of $29 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=vault-rag-benchmark&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Vault RAG Benchmark makes no network requests. Sign in uses the GitHub device flow. Vault RAG Benchmark sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Vault RAG Benchmark sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.

## Support

Report bugs or request chunking metrics on the [Vault RAG Benchmark GitHub repository](https://github.com/theluckystrike/vault-rag-benchmark/issues). You can also browse the full [NoteMods documentation](https://notemods.com/docs/vault-rag-benchmark/) and starter vault templates at [notemods.com](https://notemods.com/starter-vault/).
