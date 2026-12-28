/**
 * Geocode unique place strings from tree.json -> data/places.json.
 *
 * Uses the free OpenStreetMap Nominatim service (no API key) at build time;
 * the runtime map rendering uses Mapbox tiles separately. Results are cached so
 * re-runs only geocode places not already resolved. Includes progressive
 * fallback (dropping the most-specific leading segments) and polite rate limiting.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GeoPoint, PlacesData, TreeData } from '../shared/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const TREE_PATH = resolve(ROOT_DIR, 'data/tree.json');
const PLACES_PATH = resolve(ROOT_DIR, 'data/places.json');
const OVERRIDES_PATH = resolve(ROOT_DIR, 'data/place-overrides.json');

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'LourensFamilyTree/1.0 (genealogy hobby project)';
const DELAY_MS = 1100;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Clean a raw GEDCOM place into comma segments, most-specific first. */
function segments(raw: string): string[] {
	const s = raw
		// Ancestry users park baptism notes and "now part of" remarks in the place field.
		.replace(/\((gedoopt|gedp|bapt|nu |now )[^)]*\)/gi, '')
		.replace(/^\s*(buried in [^,]*,|of\s+)/i, '')
		// "Epe (Gelderland)" -> "Epe, Gelderland"; "(D)" -> Germany.
		.replace(/\(D\)/g, ', Germany')
		.replace(/\s*\(([^)]+)\)/g, ', $1')
		.replace(/\bUtr\b\.?/g, ', Utrecht')
		.replace(/\bPruisen\b/gi, 'Germany')
		.replace(/\bThe Netherlands\b/gi, 'Netherlands')
		.replace(/\bNederland\b/gi, 'Netherlands')
		.replace(/\bPays-Bas\b/gi, 'Netherlands')
		.replace(/\bAllemagne\b/gi, 'Germany')
		.replace(/\bDeutschland\b/gi, 'Germany')
		.replace(/\bUnited States of America\b/gi, 'USA')
		.replace(/\bFrysl[aâ]n\b/gi, 'Friesland')
		.replace(/\b(Municipality|gemeente|gem\.?)\b/gi, '')
		.replace(/\s*[|/]\s*/g, ', ')
		.replace(/\s+/g, ' ');
	const segs = s.split(',').map((x) => x.trim()).filter(Boolean);
	// Dedupe repeated segments (e.g. "Fremont, Fremont, Dodge", "Friesland, Friesland").
	const out: string[] = [];
	for (const seg of segs) {
		if (!out.some((o) => o.toLowerCase() === seg.toLowerCase())) out.push(seg);
	}
	return out;
}

/** Names that are a whole country/state/province — geocoded as regions, never as villages. */
const REGION = /^(nebraska|iowa\??|illinois|indiana|missouri|kansas|michigan|ohio|minnesota|wisconsin|california|texas|germany|netherlands|holland|prussia|preussen|usa|united states|america|friesland|gelderland|zuid[- ]holland|noord[- ]holland|south holland|north holland|hessen|hesse|niedersachsen|lower saxony|saxony|kingdom of hannover|schlesien|posen)$/i;

function countryCode(segs: string[]): string | undefined {
	const s = segs.join(', ').toLowerCase();
	if (/\b(usa|united states|iowa|nebraska|missouri|kansas|illinois|indiana|wisconsin|michigan|texas|ia|mo|tx)\b/.test(s)) return 'us';
	if (/(netherlands|holland|friesland|gelderland|utrecht|groningen)/.test(s)) return 'nl';
	if (/(posen|schlesien)/.test(s)) return undefined; // historically German, now Polish
	if (/(germany|hannover|hanover|niedersachsen|lower saxony|hessen|hesse|braunschweig|prussia|lippe)/.test(s)) return 'de';
	return undefined;
}

const fold = (s: string): string =>
	s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/** Loose "is this the same place name" test: shared 5-letter prefix after folding accents. */
function sameName(wanted: string, got: string): boolean {
	const a = fold(wanted);
	const b = fold(got);
	if (!a || !b) return false;
	const n = Math.min(5, a.length, b.length);
	return a.slice(0, n) === b.slice(0, n) || a.includes(b) || b.includes(a);
}

interface Hit {
	lat: string;
	lon: string;
	name?: string;
	display_name: string;
	category?: string;
}

async function query(q: string, opts: { settlement?: boolean; cc?: string }): Promise<Hit | null> {
	const params = new URLSearchParams({ format: 'jsonv2', limit: '1', 'accept-language': 'en', q });
	if (opts.settlement) params.set('featureType', 'settlement');
	if (opts.cc) params.set('countrycodes', opts.cc);
	try {
		const res = await fetch(`${NOMINATIM}?${params}`, { headers: { 'User-Agent': USER_AGENT } });
		await sleep(DELAY_MS);
		if (!res.ok) return null;
		const data = (await res.json()) as Hit[];
		// Only real places: never a shop, depot or office that happens to share the name.
		const hit = data[0];
		return hit && (!hit.category || hit.category === 'place' || hit.category === 'boundary') ? hit : null;
	} catch {
		await sleep(DELAY_MS);
		return null;
	}
}

/** Canonical English country names, so "Nederland"/"Netherlands" never count as two countries. */
const COUNTRY_ALIASES: Record<string, string> = {
	nederland: 'Netherlands',
	deutschland: 'Germany',
	polska: 'Poland',
	usa: 'United States',
	'united states of america': 'United States',
};
function normalizeCountry(name?: string): string | undefined {
	if (!name) return name;
	return COUNTRY_ALIASES[name.trim().toLowerCase()] ?? name.trim();
}

/** Place strings that say "we don't know" — never worth a geocoder request. */
const UNKNOWN_PLACE = /^(unknown|onbekend|unbekannt)(,.*)?$/i;

function toPoint(raw: string, hit: Hit, source: string): GeoPoint {
	return {
		place: raw,
		lat: Number(hit.lat),
		lng: Number(hit.lon),
		displayName: hit.display_name,
		country: normalizeCountry(hit.display_name.split(',').pop()),
		source,
	};
}

/**
 * Geocode one raw place. The free-text geocoder happily returns a shop, a county or a
 * province centroid when it can't find the village, so we (1) ask for settlements only,
 * (2) insist the result's name matches the village we asked for, and only then
 * (3) fall back to the enclosing town/county — marked `nominatim-approx` so it is
 * visibly a coarse position rather than a silent wrong one.
 */
async function geocodeOne(raw: string): Promise<GeoPoint | null> {
	if (UNKNOWN_PLACE.test(raw.trim())) return null;
	const segs = segments(raw);
	if (!segs.length) return null;
	const cc = countryCode(segs);
	const head = segs[0];

	// A bare region ("Iowa", "Friesland, Netherlands"): take the region itself.
	if (segs.every((x) => REGION.test(x))) {
		const hit = await query(segs.join(', '), { cc });
		return hit ? toPoint(raw, hit, 'nominatim') : null;
	}

	const last = segs[segs.length - 1];
	const tries = [
		segs.join(', '),
		segs.length > 3 ? [head, ...segs.slice(-2)].join(', ') : '',
		segs.length > 2 ? `${head}, ${last}` : '',
		cc && segs.length > 1 ? head : '',
	].filter(Boolean);
	let firstSettlement: Hit | null = null;
	for (const [i, q] of [...new Set(tries)].entries()) {
		const hit = await query(q, { settlement: true, cc });
		if (!hit) continue;
		if (sameName(head, hit.name ?? hit.display_name.split(',')[0])) return toPoint(raw, hit, 'nominatim');
		if (i === 0) firstSettlement = hit;
	}
	// The full string resolved to a settlement under another spelling (Rijperkerk -> Ryptsjerk).
	if (firstSettlement && segs.length <= 2) return toPoint(raw, firstSettlement, 'nominatim');

	// Fall back to the enclosing place(s): coarse, and labelled as such.
	for (let i = 1; i < segs.length; i++) {
		const rest = segs.slice(i);
		if (rest.every((x) => REGION.test(x)) && firstSettlement) break;
		const hit = await query(rest.join(', '), { cc });
		if (hit) return toPoint(raw, hit, 'nominatim-approx');
	}
	return firstSettlement ? toPoint(raw, firstSettlement, 'nominatim-approx') : null;
}

/** Apply manual coordinate corrections / exclusions from place-overrides.json. */
function applyOverrides(cache: PlacesData): void {
	if (!existsSync(OVERRIDES_PATH)) return;
	const raw = JSON.parse(readFileSync(OVERRIDES_PATH, 'utf8')) as {
		overrides: Record<string, { lat: number; lng: number; displayName?: string; country?: string } | null>;
	};
	let applied = 0;
	let removed = 0;
	for (const [place, val] of Object.entries(raw.overrides)) {
		if (val === null) {
			if (place in cache.places) {
				delete cache.places[place];
				removed++;
			}
			continue;
		}
		cache.places[place] = {
			place,
			lat: val.lat,
			lng: val.lng,
			displayName: val.displayName,
			country: normalizeCountry(val.country ?? val.displayName?.split(',').pop()),
			source: 'override',
		};
		applied++;
	}
	console.log(`Applied ${applied} place overrides, removed ${removed} excluded places.`);
}

async function main(): Promise<void> {
	const tree = JSON.parse(readFileSync(TREE_PATH, 'utf8')) as TreeData;
	const cache: PlacesData = existsSync(PLACES_PATH)
		? (JSON.parse(readFileSync(PLACES_PATH, 'utf8')) as PlacesData)
		: { generatedAt: new Date().toISOString(), places: {} };

	// `--refresh` re-geocodes everything the geocoder (not a manual override) produced.
	const refresh = process.argv.includes('--refresh');
	const todo = tree.places.filter((p) => !(p in cache.places) || (refresh && cache.places[p].source !== 'override'));
	console.log(`${tree.places.length} unique places; ${todo.length} need geocoding.`);

	let resolved = 0;
	let failed = 0;
	for (let i = 0; i < todo.length; i++) {
		const place = todo[i];
		const point = await geocodeOne(place);
		if (point) {
			cache.places[place] = point;
			resolved++;
			console.log(`[${i + 1}/${todo.length}] OK   ${place} -> ${point.lat.toFixed(3)},${point.lng.toFixed(3)}`);
		} else {
			failed++;
			console.log(`[${i + 1}/${todo.length}] MISS ${place}`);
		}
		// Persist incrementally so a crash doesn't lose progress.
		if (i % 10 === 0) {
			mkdirSync(dirname(PLACES_PATH), { recursive: true });
			writeFileSync(PLACES_PATH, JSON.stringify(cache, null, 2));
		}
	}

	applyOverrides(cache);
	// Older cache entries were stored in the geocoder's local language; canonicalize them.
	for (const pt of Object.values(cache.places)) pt.country = normalizeCountry(pt.country);
	// Only bump the timestamp when something was actually added, to keep diffs quiet.
	if (resolved) cache.generatedAt = new Date().toISOString();
	mkdirSync(dirname(PLACES_PATH), { recursive: true });
	writeFileSync(PLACES_PATH, JSON.stringify(cache, null, 2));
	console.log(`Done. Resolved ${resolved}, missed ${failed}. Total cached: ${Object.keys(cache.places).length}.`);
}

main();
