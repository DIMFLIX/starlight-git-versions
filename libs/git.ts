/** Thin wrapper around the git CLI, used to read archived docs from refs. */

import { execFileSync } from 'node:child_process';

export function git(cwd: string, args: string[]): string {
	return execFileSync('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 }).toString();
}

export function refExists(cwd: string, ref: string): boolean {
	try {
		git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
		return true;
	} catch {
		return false;
	}
}

/** Every file under `prefix` in the given ref (recursive). */
export function listRefFiles(cwd: string, ref: string, prefix: string): string[] {
	const output = git(cwd, ['ls-tree', '-r', '--name-only', ref, '--', `${prefix}/`]);
	return output
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
}

export function showRefFile(cwd: string, ref: string, repoPath: string): string {
	return git(cwd, ['show', `${ref}:${repoPath}`]);
}
