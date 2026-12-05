import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const baseline = {
	source: '47e7fc4ce46fdbcc0bc6f967905cb673d0f5f6cf',
	theme: '55c7c886e6e6d97fa5424f27a2addefd98b465db',
	published: '73c4c13470a2b1d5ce83de7fb1340307823c1eb8',
	tree: '582a32fdff46f03582762f8f0b0f2419b9392e50',
};
const project = 'ryandynamics-website';
const live = 'https://www.ryandynamics.com.au';
const git_control_files = new Set(['.nojekyll', 'CNAME']);
const release = join(root, '.deploy', 'wp-web01-rc2');
const original = join(release, 'github-pages');
const archive = join(release, 'github-pages.zip');
const upload = join(release, 'upload');
const manifest = join(release, 'manifest.json');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const pages_headers = async () => normalise_text(await readFile(join(root, 'hosting', '_headers')));

async function file_paths(directory, prefix = '') {
	const files = [];
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = prefix + entry.name;
		if (entry.isDirectory()) {
			files.push(...await file_paths(join(directory, entry.name), path + '/'));
		} else {
			assert(entry.isFile(), `Unexpected file type: ${path}`);
			files.push(path);
		}
	}
	return files.sort();
}

async function inventory(directory) {
	const files = await file_paths(directory);
	return Object.fromEntries(await Promise.all(files.map(async path => {
		const bytes = await readFile(join(directory, path));
		return [path, { bytes: bytes.length, sha256: digest(bytes) }];
	})));
}

async function redirects() {
	const map = JSON.parse(await readFile(join(original, 'redirects.json'), 'utf8'));
	const rules = new Map(Object.entries(map).map(([from, destination]) => {
		const to = destination.startsWith('/') ? destination : destination.slice(live.length);
		assert(destination === to || destination === live + to, `Unexpected redirect origin for ${from}`);
		return [from, to];
	}));
	assert.equal(rules.size, 31, 'Unexpected published redirect map');
	for (const [from, to] of rules) {
		assert.match(from, /^\/[a-z0-9/._-]+$/);
		assert.match(to, /^\/[a-z0-9/._-]+\/$/);
		assert.notEqual(from, to);
		assert(!rules.has(to), `Redirect chain at ${from}`);
		await readFile(join(original, to.slice(1), 'index.html'));
	}
	// Some published stubs have only an extensionless entry in redirects.json.
	// Match the explicit .html URL before Pages applies its default 308.
	for (const path of await file_paths(original)) {
		if (!path.endsWith('.html')) continue;
		const url = public_path(path);
		const target = rules.get(url.slice(0, -'.html'.length));
		if (target && !rules.has(url)) rules.set(url, target);
	}
	return [...rules];
}

async function package_release() {
	assert.equal(git(['rev-parse', baseline.published + '^{tree}']), baseline.tree);
	const publication = git(['show', '-s', '--format=%B', baseline.published]);
	assert(publication.split('\n').includes('Source: ' + baseline.source));
	assert(publication.split('\n').includes('Theme: ' + baseline.theme));
	const pin = JSON.parse(git(['show', baseline.source + ':theme-pin.json']));
	assert.equal(pin.commit, baseline.theme);

	// A pre-existing release is evidence. Require a fresh directory instead of replacing it.
	await mkdir(join(root, '.deploy'), { recursive: true });
	await mkdir(release);
	await mkdir(original);
	await mkdir(upload);
	git(['archive', '--format=zip', '--output=' + archive, baseline.published]);
	execFileSync('tar', ['-xf', archive, '-C', original]);
	execFileSync(process.execPath, [join(root, 'scripts', 'validate-output.mjs'), original], { stdio: 'inherit' });

	for (const path of await file_paths(original)) {
		if (git_control_files.has(path)) continue;
		const destination = join(upload, path);
		await mkdir(resolve(destination, '..'), { recursive: true });
		await writeFile(destination, await readFile(join(original, path)), { flag: 'wx' });
	}
	await writeFile(join(upload, '_headers'), await pages_headers(), { flag: 'wx' });
	const rules = await redirects();
	await writeFile(join(upload, '_redirects'), rules.map(([from, to]) => `${from} ${to} 301\n`).join(''), { flag: 'wx' });
	const data = await release_manifest();
	await writeFile(manifest, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
	console.log(`Packaged ${Object.keys(data.upload).length} files in ${upload}`);
	console.log(`Recovery ZIP SHA-256: ${data.archive_sha256}`);
}

async function release_manifest() {
	const originals = await inventory(original);
	const files = await inventory(upload);
	const expected = Object.entries(originals).filter(([path]) => !git_control_files.has(path));
	assert.deepEqual(Object.keys(files).sort(), [...expected.map(([path]) => path), '_headers', '_redirects'].sort());
	for (const [path, identity] of expected) assert.deepEqual(files[path], identity, path);
	assert(Object.keys(files).length <= 20_000, 'Pages Free file limit exceeded');
	assert(Object.values(files).every(file => file.bytes <= 25 * 1024 * 1024), 'Pages asset size limit exceeded');
	assert.equal(files._headers.sha256, digest(await pages_headers()));
	const expected_redirects = (await redirects()).map(([from, to]) => `${from} ${to} 301\n`).join('');
	assert.equal(files._redirects.sha256, digest(expected_redirects));
	return { ...baseline, project, archive_sha256: digest(await readFile(archive)), original: originals, upload: files };
}

async function verify_release() {
	const saved = JSON.parse(await readFile(manifest, 'utf8'));
	assert.deepEqual(await release_manifest(), saved, 'Release differs from its manifest');
	console.log(`Verified release manifest SHA-256: ${digest(await readFile(manifest))}`);
	return saved;
}

async function request(origin, path) {
	return fetch(new URL(path, origin), { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
}

function normalise_text(bytes) {
	return Buffer.from(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).replace(/\r\n/g, '\n'));
}

async function check_output(origin, manifest_files, paths, allow_live_line_endings = false) {
	const failures = [];
	const line_endings = [];
	let next = 0;
	await Promise.all(Array.from({ length: 6 }, async () => {
		while (next < paths.length) {
			const [url, path] = paths[next++];
			try {
				const response = await request(origin, url);
				const bytes = Buffer.from(await response.arrayBuffer());
				const sha256 = digest(bytes);
				if (response.status === 200 && sha256 === manifest_files[path].sha256) continue;
				const text_response = /^(text\/|application\/(javascript|xml)|image\/svg\+xml)/i
					.test(response.headers.get('content-type') ?? '');
				if (response.status === 200 && allow_live_line_endings && (text_response || path === 'assets/fonts/inter-LICENSE')) {
					const expected = await readFile(join(original, path));
					if (normalise_text(bytes).equals(normalise_text(expected))) {
						line_endings.push(path);
						continue;
					}
				}
				failures.push({ url, path, status: response.status, sha256 });
			} catch {
				failures.push({ url, path, error: 'request failed' });
			}
		}
	}));
	if (failures.length) console.error(JSON.stringify(failures, null, 2));
	assert.equal(failures.length, 0, `Body/status parity failures at ${origin}`);
	console.log(`${paths.length - line_endings.length} exact HTTP 200 bodies and ${line_endings.length} line-ending-only differences at ${origin}`);
}

function public_path(path) {
	const url = '/' + path.split('/').map(encodeURIComponent).join('/');
	return url.endsWith('/index.html') ? url.slice(0, -'index.html'.length) : url;
}

async function compare_live() {
	const saved = await verify_release();
	const paths = Object.keys(saved.original).filter(path => path !== '.nojekyll' && path !== '404.html');
	await check_output(live, saved.original, paths.map(path => [public_path(path), path]), true);
	const missing = await request(live, '/wp-web01-verification-missing');
	assert.equal(missing.status, 404);
	const body = Buffer.from(await missing.arrayBuffer());
	const expected = await readFile(join(original, '404.html'));
	assert(normalise_text(body).equals(normalise_text(expected)), 'Live 404 differs from the published artifact');
	console.log(`Live custom 404 matches ${body.equals(expected) ? 'exactly' : 'after line-ending normalisation'}`);
}

async function verify_http(input) {
	const origin = new URL(input);
	assert.equal(origin.pathname + origin.search + origin.hash, '/');
	assert(
		(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname)) ||
		(origin.protocol === 'https:' && (origin.hostname.endsWith(`.${project}.pages.dev`) ||
			origin.hostname === `${project}.pages.dev` || origin.origin === live)),
		'Use local Pages emulation or the approved website Pages hostname',
	);
	const saved = await verify_release();
	const rules = await redirects();
	const redirect_paths = new Set(rules.map(([from]) => from));
	const paths = Object.keys(saved.upload).filter(path =>
		!path.startsWith('_') && path !== '404.html' && !redirect_paths.has(public_path(path)));
	await check_output(origin, saved.upload, paths.map(path => [public_path(path), path]));
	for (const [from, to] of rules) {
		const response = await request(origin, from);
		assert.equal(response.status, 301, from);
		assert.equal(new URL(response.headers.get('location'), origin).href, new URL(to, origin).href, from);
	}
	const missing = await request(origin, '/wp-web01-verification-missing');
	assert.equal(missing.status, 404);
	assert.equal(digest(Buffer.from(await missing.arrayBuffer())), saved.upload['404.html'].sha256);
	const home = await request(origin, '/');
	assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
	if (origin.hostname.endsWith('.pages.dev')) assert.match(home.headers.get('x-robots-tag') ?? '', /noindex/i);
	console.log(`Verified ${rules.length} legacy redirects, custom 404 and response headers`);
}

const [action, origin, ...extra] = process.argv.slice(2);
assert(!extra.length && (action === 'verify-http' ? origin : !origin), 'Unexpected arguments');
switch (action) {
	case 'package': await package_release(); break;
	case 'verify': await verify_release(); break;
	case 'compare-live': await compare_live(); break;
	case 'verify-http': await verify_http(origin); break;
	default: throw new Error('Usage: node scripts/pages.mjs package|verify|compare-live|verify-http [origin]');
}
