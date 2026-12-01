// Calls to Datacircle's open API, which needs no key.
// Each answer is kept 10 minutes, so the dialogs and the tables don't call it again for the same thing.

export const DEFAULT_API = 'https://api.datacircle.dev/v1';
const KEEP_MS = 10 * 60 * 1000;

export interface Best {
	provider: string;
	plan: string;
	score: number | null;
	perThousand: number | null;
}

export interface Api {
	api: string;
	slug: string;
	plans: number;
	providers: number;
	sheetPage: string;
	bestPage: string | null;
	best: Best | null;
}

export interface Plan extends Best {
	api: string;
	page: string;
	rank: number | null;
}

export interface BestAnswer {
	api: string;
	slug: string;
	sheetPage: string;
	bestPage: string | null;
	total: number;
	plans: Plan[];
}

export interface PlansAnswer {
	total: number;
	offset: number;
	plans: Plan[];
}

export interface ProviderApi {
	api: string;
	slug: string;
	rank: number | null;
	sheetPage: string;
	bestPage: string | null;
	plans: Plan[];
}

export interface ProviderAnswer {
	provider: string;
	slug: string;
	website: string | null;
	apis: ProviderApi[];
}

export interface Search {
	api?: string;
	query?: string;
	sort?: string;
	limit?: number | string;
	offset?: number | string;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const kept = new Map<string, { at: number; answer: Promise<unknown> }>();

async function fetchJson(url: string): Promise<unknown> {
	for (let attempt = 1; ; attempt++) {
		let res: Response;
		try {
			res = await fetch(url, { headers: { Accept: 'application/json' } });
		} catch (error) {
			if (attempt < 2) { await sleep(2000); continue; }
			throw new Error(`Datacircle's API did not answer. Check your connection and try again. (${error.message})`);
		}
		if (res.status >= 500 && attempt < 2) { await sleep(2000); continue; }
		const body = await res.text();
		let json: any;
		try { json = JSON.parse(body); } catch { json = undefined; }
		if (res.ok && json !== undefined) return json;
		if (res.status === 429) {
			const wait = Number(res.headers.get('retry-after'));
			const when = Number.isFinite(wait) && wait > 0 ? `in ${Math.ceil(wait)} seconds` : 'in a minute';
			throw new Error(`Datacircle's API takes 60 calls a minute from one address. Try again ${when}.`);
		}
		const words = (json && json.error) || body.slice(0, 200);
		throw new Error(`Datacircle's API answered ${res.status}: ${words}`);
	}
}

// GET base + path, from what was kept when it is under 10 minutes old.
function call<T>(base: string, path: string): Promise<T> {
	const url = base.replace(/\/+$/, '') + path;
	const hit = kept.get(url);
	if (hit && Date.now() - hit.at < KEEP_MS) return hit.answer as Promise<T>;
	const answer = fetchJson(url);
	kept.set(url, { at: Date.now(), answer });
	answer.catch(() => kept.delete(url));
	return answer as Promise<T>;
}

export function slugify(s: string) {
	return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function apis(base: string) {
	return call<Api[]>(base, '/apis');
}

// An API's slug from its slug or its name, in any case, as /apis gives them.
export async function apiSlug(base: string, api: string) {
	const list = await apis(base);
	const want = String(api).trim().toLowerCase();
	const hit = list.find(a => a.slug.toLowerCase() === want || a.api.toLowerCase() === want);
	if (!hit) throw new Error(`No API on Datacircle has the slug or name "${api}". Pick one from "Datacircle: every API".`);
	return hit.slug;
}

export async function best(base: string, api: string, limit?: number | string) {
	const slug = await apiSlug(base, api);
	const q = limit === undefined || limit === '' ? '' : `?${new URLSearchParams({ limit: String(limit) })}`;
	return call<BestAnswer>(base, `/apis/${encodeURIComponent(slug)}/best${q}`);
}

const SEARCH_KEYS: (keyof Search)[] = ['api', 'query', 'sort', 'limit', 'offset'];

export function plans(base: string, search: Search) {
	const q = new URLSearchParams();
	for (const key of SEARCH_KEYS) {
		const v = search[key];
		if (v !== undefined && v !== null && String(v).trim() !== '') q.set(key, String(v).trim());
	}
	return call<PlansAnswer>(base, `/plans${String(q) ? `?${q}` : ''}`);
}

export async function provider(base: string, name: string) {
	const slug = slugify(name);
	if (!slug) throw new Error('Give a provider\'s name, like Bright Data, or its slug, like bright-data.');
	return call<ProviderAnswer>(base, `/providers/${encodeURIComponent(slug)}`);
}
