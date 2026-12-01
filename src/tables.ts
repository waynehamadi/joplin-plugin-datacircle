// The Markdown of each table. Each caption links the page on datacircle.dev its data comes from (CC BY 4.0).

import { Api, BestAnswer, Plan, PlansAnswer, ProviderAnswer, Search } from './api';

export const HOME = 'https://datacircle.dev';

// A table cell: no pipe or line break may end it early.
export function cell(v: unknown) {
	if (v === null || v === undefined || v === '') return '–';
	return String(v).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').trim();
}

// A link only to an http(s) address; else the text alone.
export function link(href: string | null | undefined, text: unknown) {
	const words = cell(text).replace(/([[\]])/g, '\\$1');
	if (!/^https?:\/\//i.test(String(href || ''))) return words;
	return `[${words}](${String(href).replace(/[()\s<>|]/g, c => encodeURIComponent(c))})`;
}

// The price of 1,000 results: "$7.98", "$0.0166", "$0", or "–" when unknown.
export function perThousand(n: number | null | undefined) {
	if (n === null || n === undefined) return '–';
	if (n === 0) return '$0';
	const digits = n < 0.1 ? 4 : 2;
	return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

const count = (n: number) => n.toLocaleString('en-US');

function table(caption: string, heads: string[], align: string[], rows: string[][]) {
	return [
		caption,
		'',
		`| ${heads.join(' | ')} |`,
		`| ${align.join(' | ')} |`,
		...rows.map(cells => `| ${cells.join(' | ')} |`),
	].join('\n');
}

function planTable(plans: Plan[], caption: string, showApi: boolean) {
	return table(
		caption,
		['Rank', ...(showApi ? ['API'] : []), 'Provider', 'Plan', 'Score', '$ per 1,000'],
		['---:', ...(showApi ? ['---'] : []), '---', '---', '---:', '---:'],
		plans.map(p => [
			cell(p.rank), ...(showApi ? [cell(p.api)] : []), link(p.page, p.provider), cell(p.plan), cell(p.score), perThousand(p.perThousand),
		]),
	);
}

// One API's best plans, from GET /apis/{slug}/best.
export function bestTable(best: BestAnswer) {
	const source = best.bestPage || best.sheetPage || HOME;
	return planTable(best.plans, `**The best ${cell(best.api)} APIs.** Scores and prices from ${link(source, 'Datacircle')}.`, false);
}

const ORDER: Record<string, string> = { score: 'best first', price: 'cheapest first', provider: 'by provider' };

// The plans one search found, from GET /plans.
export function plansTable(found: PlansAnswer, search: Search) {
	const order = ORDER[search.sort || 'score'] || 'best first';
	const one = search.api && found.plans.length ? found.plans[0].api : '';
	const words = search.query ? ` matching "${cell(search.query)}"` : '';
	const shown = found.plans.length ? `${found.offset + 1} to ${found.offset + found.plans.length}` : 'none';
	return planTable(
		found.plans,
		`**${one ? `${cell(one)} API plans` : 'API plans'}${words}, ${order}.** ${shown} of ${count(found.total)}. Scores and prices from ${link(HOME, 'Datacircle')}.`,
		!search.api,
	);
}

// One provider on each of its APIs, from GET /providers/{slug}: its rank and its best plan on each.
export function providerTable(p: ProviderAnswer) {
	return table(
		`**${cell(p.provider)}'s rank and best plan on each API.** Ranks and scores from ${link(HOME, 'Datacircle')}.`,
		['API', 'Rank', 'Best plan', 'Score', '$ per 1,000'],
		['---', '---:', '---', '---:', '---:'],
		p.apis.map(a => {
			const top = a.plans.reduce<Plan | null>((b, x) => (b === null || (x.score !== null && (b.score === null || x.score > b.score)) ? x : b), null);
			return [
				link(a.bestPage || a.sheetPage, a.api),
				cell(a.rank),
				top ? link(top.page, top.plan) : '–',
				top ? cell(top.score) : '–',
				top ? perThousand(top.perThousand) : '–',
			];
		}),
	);
}

// Every API and its best plan, from GET /apis.
export function apisTable(list: Api[]) {
	return table(
		`**Every GTM API and its best plan.** Scores and prices from ${link(HOME, 'Datacircle')}.`,
		['API', 'Plans', 'Providers', 'Best plan', 'Score', '$ per 1,000'],
		['---', '---:', '---:', '---', '---:', '---:'],
		list.map(a => [
			link(a.sheetPage, a.api),
			cell(a.plans),
			cell(a.providers),
			a.best ? link(a.bestPage || a.sheetPage, `${a.best.provider} ${a.best.plan}`) : '–',
			a.best ? cell(a.best.score) : '–',
			a.best ? perThousand(a.best.perThousand) : '–',
		]),
	);
}
