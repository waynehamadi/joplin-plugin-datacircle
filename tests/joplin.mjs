// Starts Joplin desktop on a profile of its own, headless under Xvfb, and drives it over the Chrome DevTools Protocol.
// Joplin refuses unknown start flags (Playwright's Electron launcher adds --inspect=0), so it starts here with the flags it knows.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright-core';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
		srv.on('error', reject);
	});
}

// exe: Joplin's binary (an AppImage's extracted joplin). profile: a folder of its own.
// settings: written into its settings.json first. home: HOME for Joplin, so nothing of it lands in ours.
export async function start({ exe, profile, home, settings = {}, log = () => {} }) {
	fs.mkdirSync(path.join(profile, 'plugins'), { recursive: true });
	fs.mkdirSync(path.join(home, '.config'), { recursive: true });
	const file = path.join(profile, 'settings.json');
	const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
	fs.writeFileSync(file, JSON.stringify({ ...old, ...settings }, null, '\t'));
	const port = await freePort();
	const child = spawn('nice', ['-n', '19', exe, '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`, '--profile', profile], {
		env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config') },
		detached: true,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let out = '';
	child.stdout.on('data', (d) => { out += d; });
	child.stderr.on('data', (d) => { out += d; });
	const stop = async () => {
		try { process.kill(-child.pid, 'SIGTERM'); } catch {}
		for (let i = 0; i < 20 && child.exitCode === null; i++) await sleep(500);
		try { process.kill(-child.pid, 'SIGKILL'); } catch {}
	};
	let browser;
	for (let i = 0; i < 240 && !browser; i++) {
		if (child.exitCode !== null) throw new Error(`Joplin exited ${child.exitCode}: ${out.slice(-2000)}`);
		try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch { await sleep(500); }
	}
	if (!browser) { await stop(); throw new Error('Joplin never opened its debugging port'); }
	const ctx = browser.contexts()[0];
	let page;
	for (let i = 0; i < 240 && !page; i++) {
		page = ctx.pages().find((p) => /\/index\.html$/.test(p.url()));
		if (!page) await sleep(500);
	}
	if (!page) { await stop(); throw new Error('Joplin never opened its main window'); }
	page.on('console', (m) => log(`main: ${m.text().slice(0, 300)}`));
	return { browser, ctx, page, port, child, output: () => out, stop: async () => { try { await browser.close(); } catch {} await stop(); } };
}
