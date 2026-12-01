# Datacircle for Joplin

Find the best GTM APIs. We benchmark all the GTM APIs and we put the results on our website. See them on [datacircle.dev](https://datacircle.dev).

This Joplin plugin puts our results in your notes as tables. It loads them from our open API at https://api.datacircle.dev/v1. You need no key and no account.

| Command, in Tools > Datacircle | Call |
| --- | --- |
| Datacircle: who is best for an API | `GET /apis/{slug}/best` |
| Datacircle: search the plans | `GET /plans` |
| Datacircle: one provider on each of its APIs | `GET /providers/{slug}` |
| Datacircle: every API | `GET /apis` |

## Install

You need Joplin 3.7 or later on the desktop.

1. Open Tools > Options > Plugins.
2. Search for **Datacircle** and click Install.
3. Restart Joplin.

## Use

Open a note and put your cursor where the table should go. Then run a command from Tools > Datacircle, or from the command palette (Ctrl+Shift+P, or Cmd+Shift+P on a Mac). Pick what you want in the dialog and click Insert.

- **Who is best for an API** shows one API's plans, best first, by our score out of 100. Pick the API and how many plans to show, from 1 to 50.
- **Search the plans** shows the plans a search finds. Pick an API or every API, give words from the provider's or the plan's name, and pick the order: best first, cheapest first or by provider.
- **One provider on each of its APIs** shows a provider's rank and best plan on each API. Give its name, like `Bright Data`, or its slug, like `bright-data`.
- **Every API** shows every API on our sheet with its best plan. It needs no dialog.

Each table is plain Markdown. Its first line links the page on datacircle.dev the data comes from. Each provider links to its plan's page. The data is under CC BY 4.0. Keep the link.

Each answer is kept 10 minutes, so a second table of the same thing doesn't call the API again. The API takes 60 calls a minute from one address. When something goes wrong, a message says what, and nothing goes in the note.

### From another plugin or a shortcut

Each command takes its choices as an object, and then opens no dialog:

```js
await joplin.commands.execute('datacircleBest', { api: 'email-finder', limit: 5 });
await joplin.commands.execute('datacirclePlans', { api: 'email-finder', query: 'hunter', sort: 'price', limit: 10, offset: 0 });
await joplin.commands.execute('datacircleProvider', { provider: 'Bright Data' });
await joplin.commands.execute('datacircleApis');
```

`api` takes an API's slug or its name, as `GET /apis` gives them.

## Settings

Tools > Options > Datacircle has one advanced setting, **API address**. Keep https://api.datacircle.dev/v1 unless you reach it through a proxy of your own.

## Develop

```bash
npm install
npm run dist
```

`npm run dist` writes the plugin to `publish/dev.datacircle.joplin.jpl`. To test it in Joplin desktop itself, headless, with Joplin's binary from its AppImage (`--appimage-extract`):

```bash
xvfb-run -a -s "-screen 0 1400x900x24" node tests/run.mjs --exe squashfs-root/joplin
xvfb-run -a -s "-screen 0 1400x900x24" node tests/run.mjs --exe squashfs-root/joplin --rich-text
xvfb-run -a -s "-screen 0 1400x900x24" node tests/run.mjs --exe squashfs-root/joplin --stand-in
```

The first runs every command on the live API from the menu and the command palette, and checks each table against the API's own answer. `--rich-text` runs one in the Rich Text editor. `--stand-in` serves the API from a local server and checks what you see when it refuses, is busy or is down.

## License

MIT for the code. The data is under CC BY 4.0, from [Datacircle](https://datacircle.dev).
