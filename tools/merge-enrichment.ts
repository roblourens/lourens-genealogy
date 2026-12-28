/**
 * Merge per-branch research fragments (data/enrichment-partial/*.json) into a
 * single data/enrichment.json keyed by person id. Validates that every entry
 * references a real person, and stamps each with the person's current content
 * hash so the sync step can tell when research has gone stale.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { EnrichmentData, EnrichmentEntry, TreeData } from '../shared/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const TREE_PATH = resolve(ROOT_DIR, 'data/tree.json');
const PARTIAL_DIR = resolve(ROOT_DIR, 'data/enrichment-partial');
const OUT_PATH = resolve(ROOT_DIR, 'data/enrichment.json');

export function mergeEnrichment(): EnrichmentData {
	const tree = JSON.parse(readFileSync(TREE_PATH, 'utf8')) as TreeData;
	const hashById = new Map(tree.people.map((p) => [p.id, p.hash]));
	const nameById = new Map(tree.people.map((p) => [p.id, p.name]));

	// The previous merge, used to carry research stamps forward (see below).
	const previous: Record<string, EnrichmentEntry> = existsSync(OUT_PATH)
		? ((JSON.parse(readFileSync(OUT_PATH, 'utf8')) as EnrichmentData).entries ?? {})
		: {};

	const entries: Record<string, EnrichmentEntry> = {};
	let skipped = 0;

	if (existsSync(PARTIAL_DIR)) {
		const files = readdirSync(PARTIAL_DIR).filter((f) => f.endsWith('.json'));
		for (const file of files) {
			const arr = JSON.parse(readFileSync(resolve(PARTIAL_DIR, file), 'utf8')) as EnrichmentEntry[];
			for (const raw of arr) {
				if (!raw.personId || !hashById.has(raw.personId)) {
					skipped++;
					continue;
				}
				// If two fragments mention the same person, merge their fields.
				const existing = entries[raw.personId];
				const merged: EnrichmentEntry = existing ? mergeEntries(existing, raw) : { ...raw };
				merged.personName = nameById.get(raw.personId);
				entries[raw.personId] = merged;
			}
		}
	}

	// Stamp each entry with the person-hash it was researched against. An entry whose
	// research text is unchanged since the last merge keeps its old stamp — that is what
	// lets `npm run sync` notice that a person's GEDCOM facts changed AFTER the research
	// was done. (Re-stamping everything on every merge made "stale" impossible to detect.)
	const now = new Date().toISOString();
	let changed = Object.keys(previous).length !== Object.keys(entries).length;
	for (const [id, entry] of Object.entries(entries)) {
		const prev = previous[id];
		if (prev?.researchedHash && sameResearch(prev, entry)) {
			entry.researchedHash = prev.researchedHash;
			entry.researchedAt = prev.researchedAt ?? now;
			if (prev.personName !== entry.personName) changed = true;
		} else {
			entry.researchedHash = hashById.get(id);
			entry.researchedAt = now;
			changed = true;
		}
	}

	if (!changed && existsSync(OUT_PATH)) {
		console.log(`Enrichment unchanged (${Object.keys(entries).length} entries).`);
		return JSON.parse(readFileSync(OUT_PATH, 'utf8')) as EnrichmentData;
	}
	const data: EnrichmentData = { generatedAt: now, entries };
	writeFileSync(OUT_PATH, JSON.stringify(data, null, 2));
	console.log(
		`Merged ${Object.keys(entries).length} enrichment entries${skipped ? ` (skipped ${skipped} with unknown ids)` : ''}.`,
	);
	return data;
}

/** True when two entries carry the same research content (ignoring stamps). */
function sameResearch(a: EnrichmentEntry, b: EnrichmentEntry): boolean {
	const body = (e: EnrichmentEntry): string =>
		JSON.stringify([e.occupations ?? [], e.bio ?? '', e.funFacts ?? [], e.immigration ?? '', e.records ?? [], e.citations ?? []]);
	return body(a) === body(b);
}

function mergeEntries(a: EnrichmentEntry, b: EnrichmentEntry): EnrichmentEntry {
	const uniq = (xs?: string[], ys?: string[]) => [...new Set([...(xs ?? []), ...(ys ?? [])])];
	return {
		personId: a.personId,
		occupations: uniq(a.occupations, b.occupations),
		bio: [a.bio, b.bio].filter(Boolean).join(' '),
		funFacts: uniq(a.funFacts, b.funFacts),
		immigration: [a.immigration, b.immigration].filter(Boolean).join(' ') || undefined,
		records: uniq(a.records, b.records),
		// De-duplicate citations by URL (or label when there is no URL).
		citations: [...new Map([...(a.citations ?? []), ...(b.citations ?? [])].map((c) => [c.url ?? c.label, c])).values()],
	};
}

// Run directly.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	mergeEnrichment();
}
