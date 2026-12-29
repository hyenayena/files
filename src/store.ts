import {constants} from 'node:fs';
import {chmod, mkdir, open, readdir, readFile, readlink, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {writeFileAtomic} from './deps/host.js';

export type SharedFile = {id: string; name: string; path: string; size: number; from: string; at: number};

export const LIMITS = {fileBytes: 50 * 1024 * 1024, files: 300, allBytes: 1024 * 1024 * 1024} as const;
const ID = /^f\d{1,9}$/;

/** A name that is safe in any folder and on any line. */
export const safeName = (name: string): string => {
	const clean = path.basename(name).normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+/, '');
	const {name: stem, ext} = path.parse(clean);
	return `${stem.slice(0, 60) || 'file'}${ext.slice(0, 12)}`;
};

/** Reads a plain file and nothing else: no link at its end, no device, no more than the limit. */
export async function readPlain(file: string): Promise<Buffer> {
	const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		const st = await handle.stat();
		if (!st.isFile()) throw new Error('It is no plain file');
		// A folder on the way may have been swapped for a link since the path was checked.
		// quiet: only Linux tells; elsewhere the check of the path has to do
		const opened = await readlink(`/proc/self/fd/${handle.fd}`).catch(() => file);
		if (opened !== file) throw new Error('The file moved while it was being read');
		if (st.size > LIMITS.fileBytes) throw new Error(`A file is at most ${LIMITS.fileBytes / 1024 / 1024} MB`);
		return await handle.readFile();
	} finally {
		await handle.close();
	}
}

export type Store = ReturnType<typeof createStore>;

/** The files in one folder every chat may read, and beside it a list no chat reads. The oldest go when there are too many. */
export function createStore(dataDir: string, now: () => number = Date.now) {
	const dir = path.join(dataDir, 'shared');
	const index = path.join(dataDir, 'index.json');
	const load = async (): Promise<{last: number; files: Omit<SharedFile, 'path'>[]}> => {
		try {
			return JSON.parse(await readFile(index, 'utf8')) as {last: number; files: Omit<SharedFile, 'path'>[]};
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {last: 0, files: []};
			throw err;
		}
	};
	const at = (f: Omit<SharedFile, 'path'>): SharedFile => ({...f, path: path.join(dir, `${f.id}-${f.name}`)});
	let last: Promise<unknown> = Promise.resolve();
	const serial = <T>(fn: () => Promise<T>): Promise<T> => {
		const next = last.then(fn, fn);
		// quiet: the caller gets the failure; the next one does not wait for it
		last = next.catch(() => undefined);
		return next;
	};
	const list = async (): Promise<SharedFile[]> => (await load()).files.map(at);
	const get = async (id: string): Promise<SharedFile | undefined> => (ID.test(id) ? (await list()).find(f => f.id === id) : undefined);

	return {
		dir,
		prepare: async (): Promise<void> => {
			await mkdir(dir, {recursive: true, mode: 0o755});
			await chmod(dir, 0o755);
			// There from the start: a chat's rights are taken from what there is when it opens, and this list stays closed.
			await writeFile(index, '{"last":0,"files":[]}\n', {flag: 'wx', mode: 0o600}).catch((err: unknown) => {
				if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
			});
		},
		list: () => serial(list),
		get: (id: string) => serial(() => get(id)),
		put: (bytes: Buffer, name: string, from: string): Promise<SharedFile> =>
			serial(async () => {
				if (bytes.length > LIMITS.fileBytes) throw new Error(`A file is at most ${LIMITS.fileBytes / 1024 / 1024} MB`);
				const all = await load();
				const file = {id: `f${all.last + 1}`, name: safeName(name), size: bytes.length, from: from.slice(0, 60), at: now()};
				await mkdir(dir, {recursive: true, mode: 0o755});
				await writeFile(at(file).path, bytes, {flag: 'wx', mode: 0o644});
				const files = [...all.files, file];
				const gone: typeof files = [];
				while (files.length > LIMITS.files || files.reduce((n, f) => n + f.size, 0) > LIMITS.allBytes) gone.push(files.shift()!);
				await writeFileAtomic(index, `${JSON.stringify({last: all.last + 1, files})}\n`);
				for (const f of gone) await rm(at(f).path, {force: true});
				return at(file);
			}),
		remove: (id: string): Promise<boolean> =>
			serial(async () => {
				const all = await load();
				const f = all.files.find(x => x.id === id);
				if (!f) return false;
				await writeFileAtomic(index, `${JSON.stringify({...all, files: all.files.filter(x => x !== f)})}\n`);
				await rm(at(f).path, {force: true});
				return true;
			}),
		/** Files without an entry, left by a stop halfway. */
		sweep: (): Promise<void> =>
			serial(async () => {
				const known = new Set((await list()).map(f => path.basename(f.path)));
				for (const name of await readdir(dir)) if (!known.has(name)) await rm(path.join(dir, name), {force: true, recursive: true});
			}),
	};
}
