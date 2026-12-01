import joplin from 'api';
import { MenuItemLocation, SettingItemType, ToastType } from 'api/types';
import * as dc from './api';
import * as forms from './forms';
import * as tables from './tables';

// What each dialog showed last, so it opens on the same choices.
const last = { api: '', limit: 10, plansApi: '', query: '', sort: 'score', plansLimit: 10, provider: '' };

const dialogs: Record<string, string> = {};

async function base() {
	const v = String((await joplin.settings.value('apiAddress')) || '').trim();
	return v || dc.DEFAULT_API;
}

// The fields of a dialog once its OK is clicked, or null when it is cancelled.
async function ask(id: string, html: string): Promise<Record<string, string> | null> {
	if (!dialogs[id]) {
		dialogs[id] = await joplin.views.dialogs.create(id);
		await joplin.views.dialogs.setButtons(dialogs[id], [{ id: 'ok', title: 'Insert' }, { id: 'cancel', title: 'Cancel' }]);
	}
	await joplin.views.dialogs.setHtml(dialogs[id], html);
	const result = await joplin.views.dialogs.open(dialogs[id]);
	if (result.id !== 'ok') return null;
	return (result.formData && result.formData.datacircle) || {};
}

function limitOf(v: unknown, fallback: number) {
	const n = Math.round(Number(v));
	return Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : fallback;
}

// Arguments given by another plugin or a keyboard shortcut: an object, never a menu's own value.
function given(args: unknown): Record<string, any> {
	return args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, any> : {};
}

async function tell(message: string) {
	await joplin.views.dialogs.showToast({ message, type: ToastType.Error, duration: 15000 });
}

async function insert(markdown: string) {
	await joplin.commands.execute('insertText', `\n\n${markdown}\n\n`);
}

// Runs a command's work in the note open in the editor, and shows what went wrong in an error toast.
function inNote(work: (args: Record<string, any>) => Promise<string | null>) {
	return async (args?: unknown) => {
		try {
			const ids = await joplin.workspace.selectedNoteIds();
			if (!ids || ids.length !== 1) {
				await tell('Open one note first, then run this command again. Datacircle puts its table where your cursor is.');
				return;
			}
			const markdown = await work(given(args));
			if (markdown) await insert(markdown);
		} catch (error) {
			await tell(error && error.message ? error.message : String(error));
		}
	};
}

async function best(args: Record<string, any>) {
	const url = await base();
	let api = args.api ? String(args.api) : '';
	let limit = args.limit;
	if (!api) {
		const list = await dc.apis(url);
		const fields = await ask('datacircleBestDialog', forms.bestForm(list, last.api, last.limit));
		if (!fields) return null;
		api = fields.api;
		limit = last.limit = limitOf(fields.limit, last.limit);
		last.api = api;
	}
	return tables.bestTable(await dc.best(url, api, limit));
}

async function plans(args: Record<string, any>) {
	const url = await base();
	let search: dc.Search = {};
	if (Object.keys(args).length) {
		search = { api: args.api, query: args.query, sort: args.sort, limit: args.limit, offset: args.offset };
	} else {
		const list = await dc.apis(url);
		const fields = await ask('datacirclePlansDialog', forms.plansForm(list, last.plansApi, last.query, last.sort, last.plansLimit));
		if (!fields) return null;
		last.plansApi = fields.api || '';
		last.query = fields.query || '';
		last.sort = fields.sort || 'score';
		last.plansLimit = limitOf(fields.limit, last.plansLimit);
		search = { api: last.plansApi, query: last.query, sort: last.sort, limit: last.plansLimit };
	}
	return tables.plansTable(await dc.plans(url, search), search);
}

async function provider(args: Record<string, any>) {
	const url = await base();
	let name = args.provider ? String(args.provider) : '';
	if (!name) {
		const fields = await ask('datacircleProviderDialog', forms.providerForm(last.provider));
		if (!fields) return null;
		name = last.provider = (fields.provider || '').trim();
	}
	return tables.providerTable(await dc.provider(url, name));
}

async function apis() {
	return tables.apisTable(await dc.apis(await base()));
}

joplin.plugins.register({
	onStart: async function() {
		await joplin.settings.registerSection('datacircle', {
			label: 'Datacircle',
			iconName: 'fas fa-table',
			description: 'Find the best GTM APIs. Tools > Datacircle puts our scores and prices in your note as tables, from our open API at https://api.datacircle.dev/v1. You need no key. See them all on https://datacircle.dev.',
		});
		await joplin.settings.registerSettings({
			apiAddress: {
				value: dc.DEFAULT_API,
				type: SettingItemType.String,
				section: 'datacircle',
				public: true,
				advanced: true,
				label: 'API address',
				description: `Keep ${dc.DEFAULT_API} unless you reach it through a proxy of your own.`,
			},
		});

		await joplin.commands.register({
			name: 'datacircleBest',
			label: 'Datacircle: who is best for an API',
			iconName: 'fas fa-trophy',
			execute: inNote(best),
		});
		await joplin.commands.register({
			name: 'datacirclePlans',
			label: 'Datacircle: search the plans',
			iconName: 'fas fa-search',
			execute: inNote(plans),
		});
		await joplin.commands.register({
			name: 'datacircleProvider',
			label: 'Datacircle: one provider on each of its APIs',
			iconName: 'fas fa-building',
			execute: inNote(provider),
		});
		await joplin.commands.register({
			name: 'datacircleApis',
			label: 'Datacircle: every API',
			iconName: 'fas fa-table',
			execute: inNote(apis),
		});

		await joplin.views.menus.create('datacircleMenu', 'Datacircle', [
			{ commandName: 'datacircleBest' },
			{ commandName: 'datacirclePlans' },
			{ commandName: 'datacircleProvider' },
			{ commandName: 'datacircleApis' },
		], MenuItemLocation.Tools);
	},
});
