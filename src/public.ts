import type {SharedFile, Store} from './store.js';

export type {SharedFile} from './store.js';
export {readPlain} from './store.js';

export type SharedFiles = Pick<Store, 'get' | 'put'>;
let files: SharedFiles | undefined;

/** The files chats pass to one another, for a module that makes or reads some. Take it at each use: a reload replaces it. */
export const sharedFiles = (): SharedFiles => {
	if (!files) throw new Error('The files module does not work here');
	return files;
};

export function configureFiles(next: SharedFiles): () => void {
	files = next;
	return () => {
		if (files === next) files = undefined;
	};
}

/** The bytes of a file by its id; throws with words for the user. */
export async function readShared(id: string, read: (file: string) => Promise<Buffer>): Promise<{file: SharedFile; bytes: Buffer}> {
	const file = await sharedFiles().get(id);
	if (!file) throw new Error(`There is no file ${id.slice(0, 20)} (files list; put one there with files put <path>)`);
	return {file, bytes: await read(file.path)};
}
