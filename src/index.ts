import type {ModulePlugin} from '../../../src/api.js';
import {createGate} from './access.js';
import {createCommand} from './commands.js';
import {bindToChat, setShelf, workFrom} from './deps/chat.js';
import {noopLog} from './deps/host.js';
import {configureFiles} from './public.js';
import {createStore, readPlain} from './store.js';

const plugin: ModulePlugin = async host => {
	const log = host.log ?? noopLog;
	const projectDir = host.build?.root?.path ?? process.cwd();
	const store = createStore(host.dataDir);
	// The folder is there before a chat opens: a model's settings name only folders that exist.
	await store.prepare();
	await store.sweep();
	bindToChat('files');
	const offs = [
		configureFiles(store),
		setShelf({
			get: store.get,
			read: async id => {
				const f = await store.get(id);
				if (!f) throw new Error(`There is no file ${id}`);
				return readPlain(f.path);
			},
			keep: async (source, name, from) => store.put(await readPlain(source), name, from),
		}),
	];
	host.onDispose?.(() => offs.forEach(off => off()));
	return [createCommand({store, gate: createGate({dataDir: host.dataDir, projectDir}), place: ctx => workFrom(ctx), projectDir, log})];
};

export default plugin;
