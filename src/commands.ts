import {realpath, writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Command, CommandContext, Logger} from '../../../src/api.js';
import type {Gate} from './access.js';
import {commandError, sanitizeText} from './deps/core.js';
import type {WorkPlace} from './deps/chat.js';
import {readPlain, safeName, type SharedFile, type Store} from './store.js';

export type CommandDeps = {store: Store; gate: Gate; place: (ctx: CommandContext) => WorkPlace; projectDir: string; log: Logger};

const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
const plain = (s: string, max = 200): string => sanitizeText(s, max);
const size = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const usage = (line: string): Error => commandError('usage', `Usage: ${line}`);

export function createCommand({store, gate, place, projectDir, log}: CommandDeps): Command {
	// The chat, when there is one: a line typed in a window without a chat has none.
	const here = (ctx: CommandContext): WorkPlace | undefined => {
		try {
			return place(ctx);
		} catch (err) {
			if (ctx.caller !== undefined) throw err;
			return undefined;
		}
	};
	const allow = async (access: 'yes' | 'ask' | 'no', ctx: CommandContext, what: string): Promise<void> => {
		// The user's own line is their yes, but the rules hold for what a chat would then read.
		if (access === 'no') throw commandError('failed', `The rules close this to chats: ${what}`);
		if (access === 'ask' && ctx.caller !== undefined && !(await ctx.confirm?.(`Let the chat ${what}?`))) throw commandError('failed', 'The user did not agree');
	};
	const find = async (id: string): Promise<SharedFile> => {
		const f = await store.get(id);
		if (!f) throw commandError('not-found', `There is no file ${plain(id, 20)} (files list)`);
		return f;
	};
	const describe = (f: SharedFile): string => `${f.id}  ${f.name}  ${size(f.size)}  from ${plain(f.from, 60)}  ${f.path}`;
	const real = async (p: string, what: string): Promise<string> => {
		try {
			return await realpath(path.resolve(projectDir, p));
		} catch {
			throw commandError('not-found', `There is no ${what} ${plain(p)}`);
		}
	};

	return {
		name: 'files',
		description: 'Files and pictures that chats pass to one another',
		usage: 'files <subcommand>',
		args: [{name: 'subcommand', description: 'What to do'}],
		service: true,
		agent: 'safe',
		subcommands: [
			{name: 'list', usage: 'files list', description: 'The files passed on so far, the newest last', agent: 'safe'},
			{name: 'put', usage: 'files put <path> [name]', description: 'Puts a copy of a file where every chat can read it', agent: 'safe', args: [{name: 'path', description: 'The file; relative to the project folder'}, {name: 'name', description: 'Another name for it', optional: true}], notes: ['What the rules close to chats is not taken']},
			{name: 'get', usage: 'files get <file> <folder>', description: 'Copies a file into a folder of a project', agent: 'confirm', args: [{name: 'file', description: 'Its id: f1'}, {name: 'folder', description: 'A folder the chat may write; nothing in it is replaced'}]},
			{name: 'show', usage: 'files show <file>', description: 'Shows a picture to the user in the chat', agent: 'safe', args: [{name: 'file', description: 'Its id: f1'}]},
			{name: 'remove', aliases: ['rm'], usage: 'files remove <file>', description: 'Removes one', agent: 'confirm', args: [{name: 'file', description: 'Its id: f1'}]},
		],
		run: async ([sub = 'list', ...args], ctx) => {
			switch (sub) {
				case 'list': {
					const all = await store.list();
					if (all.length === 0) return ctx.print('No files yet.');
					for (const f of all.slice(-50)) ctx.print(describe(f));
					return;
				}
				case 'put': {
					if (args.length < 1 || args.length > 2) throw usage('files put <path> [name]');
					const at = here(ctx);
					const source = await real(args[0]!, 'file');
					await allow(await gate.read(source), ctx, `pass on ${plain(source)}`);
					const f = await store.put(await readPlain(source), args[1] ?? path.basename(source), at?.self === undefined ? 'the chat' : 'a subchat');
					log.info('file passed on', {id: f.id, bytes: f.size});
					return ctx.print(describe(f));
				}
				case 'get': {
					if (args.length !== 2) throw usage('files get <file> <folder>');
					const f = await find(args[0]!);
					const at = here(ctx);
					const folder = await real(args[1]!, 'folder');
					await allow(await gate.write(folder, at?.write), ctx, `write ${plain(f.name)} into ${plain(folder)}`);
					const target = path.join(folder, safeName(f.name));
					await allow(await gate.write(target, at?.write), ctx, `write ${plain(target)}`);
					try {
						await writeFile(target, await readPlain(f.path), {flag: 'wx', mode: 0o644});
					} catch (err) {
						if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw commandError('failed', `${plain(target)} is there already; nothing was replaced`);
						throw err;
					}
					return ctx.print(`Copied to ${target}`);
				}
				case 'show': {
					if (args.length !== 1) throw usage('files show <file>');
					const f = await find(args[0]!);
					if (!PICTURE.test(f.name)) throw commandError('failed', `${f.name} is no picture; tell the user its path: ${f.path}`);
					await place(ctx).show({name: f.name, path: f.path});
					return ctx.print('Shown in the chat.');
				}
				case 'remove':
				case 'rm': {
					if (args.length !== 1) throw usage('files remove <file>');
					await find(args[0]!);
					await store.remove(args[0]!);
					return ctx.print(`Removed ${args[0]}.`);
				}
				default:
					throw commandError('usage', `Unknown subcommand "${plain(sub, 40)}". See "help files"`);
			}
		},
	};
}
