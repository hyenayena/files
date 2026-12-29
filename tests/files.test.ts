import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import type {CommandContext, Logger} from '../../../src/api.js';
import {createGate} from '../src/access.js';
import {createCommand} from '../src/commands.js';
import {checkCommandDocs} from '../src/deps/core.js';
import type {WorkPlace} from '../src/deps/chat.js';
import {noopLog} from '../src/deps/host.js';
import type {PathPolicy} from '../src/deps/rules.js';
import {createStore, LIMITS, readPlain, safeName} from '../src/store.js';

function setup(o: {policy?: Partial<PathPolicy>; self?: string; write?: string[]} = {}) {
	const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'files-')));
	const dir = (n: string): string => (mkdirSync(path.join(root, n), {recursive: true}), path.join(root, n));
	const [dataDir, projectDir, iso, outside] = [dir('data/files'), dir('yena'), dir('iso'), dir('outside')];
	const policy = {deny: [path.join(projectDir, 'closed')], askRead: [], askWrite: [], readOnly: [], writable: [iso], ...o.policy} as unknown as PathPolicy;
	const store = createStore(dataDir);
	const shown: string[] = [];
	const place = {self: o.self, write: o.write?.map(w => path.join(root, w)), show: async (f: {name: string}) => void shown.push(f.name)} as unknown as WorkPlace;
	const command = createCommand({store, gate: createGate({dataDir, projectDir, policy: async () => policy}), place: () => place, projectDir, log: noopLog as Logger});
	const asked: string[] = [];
	const run = async (line: string[], answer = true, caller: string | undefined = 'claude'): Promise<string> => {
		const out: string[] = [];
		await command.run(line, {print: (s: string) => void out.push(s), caller, confirm: async (q: string) => (asked.push(q), answer)} as unknown as CommandContext);
		return out.join('\n');
	};
	return {root, dataDir, projectDir, iso, outside, store, run, asked, shown, command};
}

test('the command describes itself', () => {
	assert.deepEqual(checkCommandDocs(setup().command), []);
});

test('a file goes to the shelf and into a project', async () => {
	const t = setup();
	writeFileSync(path.join(t.projectDir, 'note one.txt'), 'hello');
	assert.match(await t.run(['put', 'note one.txt']), /^f1 {2}note-one\.txt {2}5 B/);
	assert.equal(readFileSync(path.join(t.dataDir, 'shared', 'f1-note-one.txt'), 'utf8'), 'hello');
	assert.match(await t.run(['get', 'f1', t.iso]), /Copied/);
	assert.equal(readFileSync(path.join(t.iso, 'note-one.txt'), 'utf8'), 'hello');
	await assert.rejects(t.run(['get', 'f1', t.iso]), /there already/);
	await assert.rejects(t.run(['get', 'f1', t.projectDir]), /rules close/);
	assert.deepEqual(t.asked, []);
});

test('what is closed to chats is not passed on, through a link neither', async () => {
	const t = setup();
	mkdirSync(path.join(t.projectDir, 'closed'));
	writeFileSync(path.join(t.projectDir, 'closed', 'k'), 'x');
	symlinkSync(path.join(t.projectDir, 'closed', 'k'), path.join(t.iso, 'link.txt'));
	writeFileSync(path.join(t.iso, '.env'), 'x');
	writeFileSync(path.join(t.dataDir, 'index.json'), '{"last":0,"files":[]}');
	for (const f of [path.join(t.projectDir, 'closed', 'k'), path.join(t.iso, 'link.txt'), path.join(t.iso, '.env'), path.join(t.dataDir, 'index.json')]) await assert.rejects(t.run(['put', f]), /rules close/);
	// The user's own line does not open them either: every chat could read the copy.
	await assert.rejects(t.run(['put', path.join(t.iso, '.env')], true, undefined), /rules close/);
});

test('a file from outside is asked about', async () => {
	const t = setup();
	const f = path.join(t.outside, 'a.txt');
	writeFileSync(f, 'x');
	await assert.rejects(t.run(['put', f], false), /did not agree/);
	await t.run(['put', f]);
	assert.equal(t.asked.length, 2);
	assert.equal((await t.store.list()).length, 1);
});

test('a subchat writes only into its own folders', async () => {
	const t = setup({self: 's1', write: ['iso/mine']});
	mkdirSync(path.join(t.iso, 'mine'));
	await t.store.put(Buffer.from('x'), 'a.txt', 'x');
	await assert.rejects(t.run(['get', 'f1', t.iso]), /rules close/);
	await t.run(['get', 'f1', path.join(t.iso, 'mine')]);
});

test('only pictures are shown', async () => {
	const t = setup();
	await t.store.put(Buffer.from('x'), 'a.png', 'x');
	await t.store.put(Buffer.from('x'), 'a.txt', 'x');
	await t.run(['show', 'f1']);
	await assert.rejects(t.run(['show', 'f2']), /no picture/);
	assert.deepEqual(t.shown, ['a.png']);
});

test('the oldest go, ids are not used again, strays are swept', async () => {
	const {store, dataDir} = setup();
	for (let i = 0; i < LIMITS.files + 2; i++) await store.put(Buffer.from('x'), `${i}.txt`, 'x');
	const all = await store.list();
	assert.equal(all.length, LIMITS.files);
	assert.equal(all[0]!.id, 'f3');
	await store.remove(all.at(-1)!.id);
	assert.equal((await store.put(Buffer.from('x'), 'n', 'x')).id, `f${LIMITS.files + 3}`);
	writeFileSync(path.join(dataDir, 'shared', 'stray'), 'x');
	await store.sweep();
	await assert.rejects(readPlain(path.join(dataDir, 'shared', 'stray')), {code: 'ENOENT'});
	assert.equal(await store.get('../x'), undefined);
});

test('names are safe', () => {
	assert.equal(safeName('../../звіт за рік.pdf'), 'звіт-за-рік.pdf');
	assert.equal(safeName('...'), 'file');
});
