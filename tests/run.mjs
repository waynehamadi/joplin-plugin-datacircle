// Tests the plugin in Joplin desktop itself, as a user runs it: its .jpl in the profile's plugins folder (as "Install from file" puts it),
// a new note, each command from Tools > Datacircle or the command palette, its dialog filled and Insert clicked,
// then the note read back from Joplin's own database and its rendered tables from the note viewer.
//
//   xvfb-run -a -s "-screen 0 1400x900x24" node tests/run.mjs --exe <Joplin's binary> --jpl publish/dev.datacircle.joplin.jpl [--rich-text] [--stand-in]
//
// Live (the default) checks each table against the API's own answer to the same call. --stand-in serves /v1 from a server of its own
// on 127.0.0.1 and checks what the user sees when the API refuses, is busy or is down, and that an answer is kept 10 minutes.
// --rich-text runs the commands in the Rich Text editor. --profile <dir> keeps a profile (a fresh one under /tmp by default).
// --from-repo installs it as a user does once it is published: Tools > Options > Plugins, a search for Datacircle in Joplin's plugin repository, Install.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { start } from './joplin.mjs';

const { values: opt } = parseArgs({ options: {
	exe: { type: 'string' },
	jpl: { type: 'string', default: 'publish/dev.datacircle.joplin.jpl' },
	profile: { type: 'string' },
	home: { type: 'string' },
	'rich-text': { type: 'boolean', default: false },
	'stand-in': { type: 'boolean', default: false },
	'no-install': { type: 'boolean', default: false },
	'from-repo': { type: 'boolean', default: false },
	shots: { type: 'string' },
} });

const API = 'https://api.datacircle.dev/v1';
const TITLE = 'Datacircle test';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
const ok = (what) => { passed++; console.log(`ok ${passed} ${what}`); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'joplin-dc-'));
const profile = opt.profile || path.join(tmp, 'profile');
const home = opt.home || path.join(tmp, 'home');
fs.mkdirSync(path.join(profile, 'plugins'), { recursive: true });
if (!opt['no-install'] && !opt['from-repo']) fs.copyFileSync(opt.jpl, path.join(profile, 'plugins', 'dev.datacircle.joplin.jpl'));

// The stand-in API: each address's answer from `routes`, every call counted.
const hits = [];
let routes = {};
let standIn;
if (opt['stand-in']) {
	standIn = http.createServer((req, res) => {
		hits.push(req.url);
		const route = routes[req.url] || routes['*'] || { status: 404, body: { error: `nothing at ${req.url}` } };
		res.writeHead(route.status || 200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'www-authenticate, retry-after', ...(route.headers || {}) });
		res.end(JSON.stringify(route.body));
	});
	await new Promise((resolve) => standIn.listen(0, '127.0.0.1', resolve));
}

async function live(p) {
	const res = await fetch(API + p);
	assert.equal(res.status, 200, `GET ${p}`);
	return res.json();
}

const settings = { 'editor.codeView': !opt['rich-text'], 'sync.wizard.autoShowOnStartup': false };
const log = (s) => { if (/dev\.datacircle|datacircle.*error|Uncaught/i.test(s)) console.log(`  ${s}`); };

// A plugin's setting lives in the settings table of Joplin's database: Joplin starts once to make it, then the stand-in's address goes in.
if (standIn) {
	const first = await start({ exe: opt.exe, profile, home, settings, log });
	await first.page.waitForFunction(() => !!document.body && /Welcome/.test(document.body.innerText), null, { timeout: 300000 });
	await sleep(5000);
	await first.stop();
	const d = new DatabaseSync(path.join(profile, 'database.sqlite'), { timeout: 10000 });
	d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('plugin-dev.datacircle.joplin.apiAddress', `http://127.0.0.1:${standIn.address().port}/v1`);
	d.close();
}

// From Joplin's plugin repository: Tools > Options > Plugins, its search, Install; the plugin runs once Joplin starts again.
if (opt['from-repo']) {
	const first = await start({ exe: opt.exe, profile, home, settings, log });
	const p = first.page;
	try {
		await p.waitForFunction(() => !!document.body && /Welcome/.test(document.body.innerText), null, { timeout: 300000 });
		await sleep(3000);
		await p.evaluate(() => {
			let hit;
			const walk = (items) => items.forEach((i) => { if (i.label === 'Options') hit = i; if (i.submenu) walk(i.submenu.items); });
			walk(window.require('@electron/remote').Menu.getApplicationMenu().items);
			hit.click();
		});
		await p.getByText('Plugins', { exact: true }).first().click({ timeout: 60000 });
		const search = p.locator('input[placeholder="Search for plugins..."]');
		await search.waitFor({ timeout: 120000 });
		await search.fill('Datacircle');
		const card = p.locator('div', { hasText: /^Datacircle\s*v?\d/ }).filter({ has: p.getByRole('button', { name: 'Install' }) }).last();
		await card.waitFor({ timeout: 120000 });
		if (opt.shots) await p.screenshot({ path: path.join(opt.shots, 'repo-search.png') }).catch(() => {});
		await card.getByRole('button', { name: 'Install' }).click();
		await p.waitForFunction(() => /Installed|Restart/i.test(document.body.innerText), null, { timeout: 120000 });
		for (let i = 0; i < 120 && !fs.readdirSync(path.join(profile, 'plugins')).some((f) => f.startsWith('dev.datacircle.joplin')); i++) await sleep(500);
		const got = fs.readdirSync(path.join(profile, 'plugins'));
		assert.ok(got.some((f) => f.startsWith('dev.datacircle.joplin')), `the plugins folder holds ${got}`);
		ok(`found by a search for Datacircle in Joplin's plugin repository and installed: ${got.join(', ')}`);
	} finally { await first.stop(); }
}

const j = await start({ exe: opt.exe, profile, home, settings, log });
const page = j.page;
for (const p of j.ctx.pages()) if (/pluginId=dev\.datacircle/.test(p.url())) p.on('console', (m) => console.log(`  plugin: ${m.text().slice(0, 300)}`));
const shot = async (name) => { if (opt.shots) await page.screenshot({ path: path.join(opt.shots, `${name}.png`), timeout: 60000 }).catch(() => {}); };

// A menu item of Joplin's native menu, clicked: Tools > Datacircle's items have their commands' names as ids.
async function menu(id) {
	await page.evaluate((itemId) => {
		const item = window.require('@electron/remote').Menu.getApplicationMenu().getMenuItemById(itemId);
		if (!item) throw new Error(`no menu item ${itemId}`);
		item.click();
	}, id);
}

function db() {
	return new DatabaseSync(path.join(profile, 'database.sqlite'), { readOnly: true, timeout: 10000 });
}

// The test note's body as Joplin saved it, read again while Joplin holds the database for a write.
function noteBody() {
	for (let attempt = 1; ; attempt++) {
		const d = db();
		try {
			return d.prepare('SELECT body FROM notes WHERE title = ?').get(TITLE)?.body ?? null;
		} catch (error) {
			if (!/locked|busy/i.test(error.message) || attempt >= 40) throw error;
		} finally { d.close(); }
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
	}
}

async function bodyWhen(test, what, ms = 60000) {
	const until = Date.now() + ms;
	let body;
	while (Date.now() < until) {
		body = noteBody();
		if (body !== null && test(body)) return body;
		await sleep(500);
	}
	await shot(`fail-${what.replace(/\W+/g, '-')}`);
	throw new Error(`the note never showed ${what}; its body:\n${body}`);
}

// The plugin's dialog: the frame holding form.datacircle.
async function dialogFrame(ms = 60000) {
	const until = Date.now() + ms;
	while (Date.now() < until) {
		for (const f of page.frames()) {
			if (await f.evaluate(() => !!document.querySelector('form.datacircle')).catch(() => false)) return f;
		}
		await sleep(300);
	}
	await shot('fail-no-dialog');
	throw new Error('the dialog never opened');
}

async function press(button) {
	await page.getByRole('dialog').getByRole('button', { name: button, exact: true }).click({ timeout: 30000 });
}

async function toast(words, ms = 60000) {
	await page.waitForFunction((w) => document.body.innerText.includes(w), words, { timeout: ms }).catch(async (e) => {
		await shot('fail-toast');
		throw new Error(`no toast with "${words}": ${e.message}`);
	});
}

// The rows of the Markdown table under the caption that starts with `caption`.
function rowsUnder(body, caption) {
	const lines = body.split('\n');
	const at = lines.findIndex((l) => l.includes(caption));
	assert.ok(at >= 0, `no caption "${caption}" in:\n${body}`);
	const rows = [];
	for (let i = at + 1; i < lines.length; i++) {
		const l = lines[i].trim();
		if (!l && !rows.length) continue;
		if (!l.startsWith('|')) break;
		rows.push(l);
	}
	return { caption: lines[at], head: rows[0], rows: rows.slice(2) };
}

const count = (body, s) => body.split(s).length - 1;

try {
	await page.waitForFunction(() => !!document.body && /Welcome/.test(document.body.innerText), null, { timeout: 300000 });
	await sleep(3000);
	if (!opt['no-install']) {
		const items = await page.evaluate(() => window.require('@electron/remote').Menu.getApplicationMenu().getMenuItemById('datacircleBest')?.label);
		assert.equal(items, 'Datacircle: who is best for an API');
		ok('Tools > Datacircle lists the commands');
	}

	// A new note, as File > New note makes it, with a title and a first line.
	// File > New note: Joplin opens it with an empty title, "Creating new note..." in its place, and an empty editor.
	// Clicked again if Joplin took the first click before it was ready. Typed in once the editor is the new note's.
	const title = page.locator('input[placeholder="Creating new note..."]');
	for (let attempt = 1; ; attempt++) {
		await menu('newNote');
		const opened = await title.waitFor({ timeout: 15000 }).then(() => true, () => false);
		if (opened) break;
		if (attempt >= 5) { await shot('fail-new-note'); throw new Error('File > New note never opened a new note'); }
	}
	const editorBody = opt['rich-text'] ? page.frameLocator('iframe.tox-edit-area__iframe').locator('body') : page.locator('.cm-editor .cm-content');
	await page.waitForFunction((rich) => {
		const el = rich ? document.querySelector('iframe.tox-edit-area__iframe')?.contentDocument?.body : document.querySelector('.cm-editor .cm-content');
		return el && el.innerText.trim() === '';
	}, opt['rich-text'], { timeout: 60000 });
	await sleep(2000);
	await title.fill(TITLE);
	await sleep(1000);
	await editorBody.click();
	await page.keyboard.type('Before the tables.');
	await bodyWhen((b) => b.includes('Before the tables.'), 'its first line');
	ok('a new note, typed in');

	if (standIn) {
		const apis = await live('/apis');
		const best = await live('/apis/email-finder/best?limit=3');
		routes = {
			'/v1/apis': { body: apis },
			'/v1/apis/email-finder/best?limit=3': { body: best },
			'/v1/providers/busy': { status: 429, headers: { 'Retry-After': '30' }, body: { error: 'too many calls' } },
			'/v1/providers/broken': { status: 500, body: { error: 'boom' } },
			'/v1/plans?limit=0': { status: 400, body: { error: 'limit must be 1 or more and 50 or less' } },
		};

		await menu('datacircleBest');
		let f = await dialogFrame();
		await f.selectOption('select[name=api]', 'email-finder');
		await f.fill('input[name=limit]', '3');
		await press('Insert');
		let body = await bodyWhen((b) => b.includes('**The best Employee email APIs.**'), 'the best table from the stand-in');
		assert.equal(rowsUnder(body, '**The best Employee email APIs.**').rows.length, 3);
		assert.deepEqual(hits, ['/v1/apis', '/v1/apis/email-finder/best?limit=3'], 'the plugin called the stand-in, from the API address setting');
		ok('who is best, from the stand-in');

		const before = hits.length;
		await menu('datacircleBest');
		f = await dialogFrame();
		assert.equal(await f.inputValue('select[name=api]'), 'email-finder');
		assert.equal(await f.inputValue('input[name=limit]'), '3');
		ok('the dialog opens on the last choices');
		await press('Insert');
		body = await bodyWhen((b) => count(b, '**The best Employee email APIs.**') === 2, 'a second best table');
		assert.equal(hits.length, before, `kept answers were asked again: ${hits.slice(before)}`);
		ok('a second table of the same call asks the API nothing (kept 10 minutes)');

		await menu('datacircleProvider');
		f = await dialogFrame();
		await f.fill('input[name=provider]', 'Busy');
		await press('Insert');
		await toast('takes 60 calls a minute from one address. Try again in 30 seconds.');
		ok('a 429 says when to try again');

		await menu('datacircleProvider');
		f = await dialogFrame();
		await f.fill('input[name=provider]', 'broken');
		await press('Insert');
		await toast('answered 500: boom');
		assert.equal(hits.filter((h) => h === '/v1/providers/broken').length, 2, 'a 500 is tried twice');
		ok('a 500 is tried again once, then shown');

		const port = standIn.address().port;
		await new Promise((resolve) => standIn.close(resolve));
		standIn.closeAllConnections?.();
		await menu('datacircleProvider');
		f = await dialogFrame();
		await f.fill('input[name=provider]', 'down');
		await press('Insert');
		await toast('did not answer. Check your connection and try again.');
		ok(`no answer on ${port} is shown`);
		body = noteBody();
		assert.equal(count(body, '| Rank |'), 2, 'only the two best tables went in');
		ok('a failed call puts nothing in the note');
	} else if (opt['rich-text']) {
		// The Rich Text editor: Joplin turns the inserted Markdown into a table there, and saves the note as Markdown again.
		const best = await live('/apis/email-finder/best?limit=4');
		await menu('datacircleBest');
		const f = await dialogFrame();
		await f.selectOption('select[name=api]', 'email-finder');
		await f.fill('input[name=limit]', '4');
		await press('Insert');
		const editor = page.frames().find((fr) => /tiny|rich/i.test(fr.name() + fr.url())) || page.frames().find((fr) => fr !== page.mainFrame() && fr.url() === 'about:blank');
		const body = await bodyWhen((b) => best.plans.every((p) => b.includes(p.provider)), 'the best table in the Rich Text editor');
		assert.ok(body.includes(best.bestPage), body);
		assert.ok(/\|\s*Rank\s*\|/.test(body), body);
		ok(`who is best (Rich Text editor): a table of the 4 providers and the link to ${best.bestPage}, saved as Markdown`);
		if (editor) {
			const rows = await editor.evaluate(() => document.querySelectorAll('table tr').length).catch(() => 0);
			if (rows) { assert.ok(rows >= 5, `rows ${rows}`); ok(`the editor shows it as a table of ${rows} rows`); }
		}
		await shot('rich-text');
	} else {
		// Who is best, from Tools > Datacircle.
		const best = await live('/apis/email-finder/best?limit=5');
		await menu('datacircleBest');
		let f = await dialogFrame();
		const options = await f.$$eval('select[name=api] option', (os) => os.map((o) => o.value));
		const apis = await live('/apis');
		assert.equal(options.length, apis.length, 'the dialog lists every API');
		await f.selectOption('select[name=api]', 'email-finder');
		await f.fill('input[name=limit]', '5');
		await shot('best-dialog');
		await press('Insert');
		let body = await bodyWhen((b) => b.includes(`**The best ${best.api} APIs.**`), 'the best table');
		let t = rowsUnder(body, `**The best ${best.api} APIs.**`);
		assert.ok(t.caption.includes(`[Datacircle](${best.bestPage})`), t.caption);
		assert.equal(t.rows.length, 5);
		best.plans.forEach((p, i) => assert.ok(t.rows[i].startsWith(`| ${p.rank} | [${p.provider}](${p.page}) | ${p.plan} |`), `${t.rows[i]} vs ${p.provider}`));
		ok('who is best for an API (menu, dialog): 5 rows as the API ranks them, linked to datacircle.dev');
		assert.ok(body.startsWith('Before the tables.'), `the table went after the first line:\n${body.slice(0, 300)}`);
		ok('the table goes where the cursor is');

		// Search the plans, from the command palette.
		const found = await live('/plans?query=hunter&sort=price&limit=3');
		await menu('commandPalette');
		await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'INPUT', null, { timeout: 30000 });
		await page.keyboard.type('Datacircle: search the plans');
		await sleep(1500);
		await shot('palette');
		await page.getByText('search the plans (datacirclePlans)').click({ timeout: 30000 });
		f = await dialogFrame();
		await f.selectOption('select[name=api]', '');
		await f.fill('input[name=query]', 'hunter');
		await f.selectOption('select[name=sort]', 'price');
		await f.fill('input[name=limit]', '3');
		await press('Insert');
		body = await bodyWhen((b) => b.includes('**API plans matching "hunter", cheapest first.**'), 'the plans table');
		t = rowsUnder(body, '**API plans matching "hunter", cheapest first.**');
		assert.ok(t.caption.includes(`1 to 3 of ${found.total.toLocaleString('en-US')}`), t.caption);
		assert.ok(t.head.includes('| API |'), t.head);
		assert.equal(t.rows.length, 3);
		found.plans.forEach((p, i) => assert.ok(t.rows[i].includes(`| ${p.api} | [${p.provider}](${p.page}) | ${p.plan} |`), `${t.rows[i]} vs ${p.provider}`));
		ok('search the plans (command palette, dialog): every API, words, cheapest first, 3 rows as the API gives them');

		// One provider, from Tools > Datacircle.
		const prov = await live('/providers/bright-data');
		await menu('datacircleProvider');
		f = await dialogFrame();
		await f.fill('input[name=provider]', 'Bright Data');
		await press('Insert');
		body = await bodyWhen((b) => b.includes(`**${prov.provider}'s rank and best plan on each API.**`), 'the provider table');
		t = rowsUnder(body, `**${prov.provider}'s rank and best plan on each API.**`);
		assert.equal(t.rows.length, prov.apis.length);
		prov.apis.forEach((a, i) => assert.ok(t.rows[i].startsWith(`| [${a.api}](${a.bestPage || a.sheetPage}) | ${a.rank ?? '–'} |`), `${t.rows[i]} vs ${a.api}`));
		ok(`one provider by its name (menu, dialog): ${prov.apis.length} APIs with its rank on each`);

		// Every API, from Tools > Datacircle: no dialog.
		await menu('datacircleApis');
		body = await bodyWhen((b) => b.includes('**Every GTM API and its best plan.**'), 'the every API table');
		t = rowsUnder(body, '**Every GTM API and its best plan.**');
		assert.equal(t.rows.length, apis.length);
		assert.ok(t.rows[0].startsWith(`| [${apis[0].api}](${apis[0].sheetPage}) | ${apis[0].plans} | ${apis[0].providers} |`), t.rows[0]);
		ok(`every API (menu): ${apis.length} rows`);

		// Cancel puts nothing in.
		const was = noteBody();
		await menu('datacircleBest');
		f = await dialogFrame();
		assert.equal(await f.inputValue('select[name=api]'), 'email-finder', 'the dialog opens on the last API');
		await press('Cancel');
		await sleep(4000);
		assert.equal(noteBody(), was);
		ok('Cancel puts nothing in, and the dialog opened on the last choices');

		// A provider no one has: the API's own words in a toast, nothing in the note.
		await menu('datacircleProvider');
		f = await dialogFrame();
		await f.fill('input[name=provider]', 'Nope Xyz');
		await press('Insert');
		await toast('no provider has the slug nope-xyz');
		await sleep(2000);
		assert.equal(noteBody(), was);
		ok('a provider no one has: the API\'s 404 words in a toast, the note unchanged');

		// The note viewer renders the four tables, each crediting datacircle.dev.
		// Joplin 3.7 shows the editor alone at first: View > Layout button sequence (toggleVisiblePanes) to the editor and the viewer side by side.
		const viewer = page.frames().find((fr) => fr.url().startsWith('joplin-content://note-viewer'));
		for (let i = 0; i < 3 && viewer && !(await viewer.evaluate(() => document.querySelectorAll('table').length >= 4)); i++) {
			await menu('toggleVisiblePanes');
			await sleep(4000);
		}
		if (viewer) {
			await viewer.waitForFunction(() => document.querySelectorAll('table').length >= 4, null, { timeout: 60000 });
			const seen = await viewer.evaluate(() => ({
				tables: document.querySelectorAll('table').length,
				links: [...document.querySelectorAll('a')].filter((a) => /datacircle\.dev/.test(a.getAttribute('href') || a.dataset.href || '')).length,
			}));
			assert.ok(seen.tables >= 4 && seen.links > 4, JSON.stringify(seen));
			ok(`the viewer renders ${seen.tables} tables and ${seen.links} links to datacircle.dev`);
		}
		await shot('note');

		// No note open: a notebook of its own, empty.
		await menu('newFolder');
		await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'INPUT', null, { timeout: 30000 });
		await page.keyboard.type('Empty');
		await page.keyboard.press('Enter');
		await page.waitForFunction(() => /No notes in here/.test(document.body.innerText), null, { timeout: 30000 });
		await menu('datacircleApis');
		await toast('Open one note first');
		ok('with no note open, a toast says to open one');
	}
	console.log(`all ${passed} passed`);
} catch (error) {
	await shot('fail');
	console.error(`FAILED after ${passed}: ${error.stack || error}`);
	if (standIn) console.error(`the stand-in's calls: ${hits.join(' ')}`);
	process.exitCode = 1;
} finally {
	await j.stop();
	standIn?.close();
	if (!opt.profile) fs.rmSync(tmp, { recursive: true, force: true });
}
