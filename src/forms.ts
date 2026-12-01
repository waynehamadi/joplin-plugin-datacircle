// The HTML of each command's dialog. Joplin returns its fields as formData.datacircle.

import { Api } from './api';

export function esc(s: unknown) {
	return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' } as Record<string, string>)[c]);
}

const STYLE = `<style>
	form.datacircle { display: grid; gap: 10px; min-width: 360px; font-family: inherit; }
	form.datacircle label { display: grid; gap: 4px; }
	form.datacircle p { margin: 0 0 4px; }
	form.datacircle select, form.datacircle input { padding: 4px; font: inherit; }
</style>`;

function form(title: string, fields: string[]) {
	return `${STYLE}<form name="datacircle" class="datacircle"><p><strong>${esc(title)}</strong></p>${fields.join('')}</form>`;
}

function apiSelect(list: Api[], picked: string, everyApi: boolean) {
	const sorted = list.slice().sort((a, b) => a.api.localeCompare(b.api));
	const options = sorted.map(a => `<option value="${esc(a.slug)}"${a.slug === picked ? ' selected' : ''}>${esc(a.api)} (${esc(a.plans)} plans)</option>`);
	if (everyApi) options.unshift(`<option value=""${picked ? '' : ' selected'}>Every API</option>`);
	return `<label>API<select name="api">${options.join('')}</select></label>`;
}

function limitInput(limit: number) {
	return `<label>Plans to show, 1 to 50<input type="number" name="limit" min="1" max="50" value="${esc(limit)}"></label>`;
}

export function bestForm(list: Api[], picked: string, limit: number) {
	return form('Who is best for an API', [apiSelect(list, picked, false), limitInput(limit)]);
}

export function plansForm(list: Api[], picked: string, query: string, sort: string, limit: number) {
	const sorts = [['score', 'Best first'], ['price', 'Cheapest first'], ['provider', 'By provider']];
	return form('Search the plans', [
		apiSelect(list, picked, true),
		`<label>Words in the provider's or the plan's name<input type="text" name="query" value="${esc(query)}" placeholder="All plans"></label>`,
		`<label>Order<select name="sort">${sorts.map(([v, t]) => `<option value="${v}"${v === sort ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`,
		limitInput(limit),
	]);
}

export function providerForm(name: string) {
	return form('One provider on each of its APIs', [
		`<label>The provider's name or slug<input type="text" name="provider" value="${esc(name)}" placeholder="Bright Data"></label>`,
	]);
}
