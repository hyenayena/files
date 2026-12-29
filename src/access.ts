import {realpath} from 'node:fs/promises';
import path from 'node:path';
import {loadProjects} from './deps/project.js';
import {resolvePolicy, type PathPolicy} from './deps/rules.js';

export type Access = 'yes' | 'ask' | 'no';
export type Gate = {
	/** May a chat read this file? */
	read(real: string): Promise<Access>;
	/** May a chat write into this folder? `only`: the folders its workspace leaves it. */
	write(real: string, only: readonly string[] | undefined): Promise<Access>;
};

const inside = (p: string, dirs: readonly string[]): boolean => dirs.some(d => p === d || p.startsWith(`${d}${path.sep}`));
// Names that hold secrets wherever they are, as every chat keeps them closed.
const SECRET = [/^\.env(?!\.(example|sample|template)$)/, /\.(pem|key|p12|pfx)$/i, /^id_(rsa|dsa|ecdsa|ed25519)(?!.*\.pub$)/, /^\.(netrc|npmrc|pgpass)$/];

/**
 * What the rules let a chat touch, for a file yena copies on a chat's behalf: the copy must not be a way around them.
 * A place the rules say nothing about (outside yena and the projects) is asked about.
 */
export function createGate(o: {dataDir: string; projectDir: string; policy?: () => Promise<PathPolicy>}): Gate {
	const policy =
		o.policy ??
		(async () => {
			const projects = await loadProjects(o.dataDir);
			return resolvePolicy({provider: 'files', dataDir: o.dataDir, projectDir: o.projectDir, ...(projects && {projects})});
		});
	const closed = (p: PathPolicy, real: string): boolean =>
		p.truncated || inside(real, p.deny) || inside(real, ['/proc', '/sys', '/dev']) || (inside(real, [o.dataDir]) && !inside(real, [path.join(o.dataDir, 'shared')])) || SECRET.some(re => re.test(path.basename(real)));
	return {
		read: async real => {
			const p = await policy();
			if (closed(p, real)) return 'no';
			if (inside(real, p.askRead)) return 'ask';
			const known = [o.projectDir, ...p.writable, path.join(o.dataDir, 'shared'), path.join(path.dirname(o.dataDir), 'md')];
			return inside(real, await Promise.all(known.map(k => realpath(k).catch(() => k)))) ? 'yes' : 'ask';
		},
		write: async (real, only) => {
			const p = await policy();
			if (closed(p, real) || inside(real, p.readOnly) || !inside(real, p.writable) || (only && !inside(real, only))) return 'no';
			return inside(real, p.askWrite) ? 'ask' : 'yes';
		},
	};
}
