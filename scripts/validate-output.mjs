/**
 * Validate a generated production site before it is published.
 * Usage: node scripts/validate-output.mjs <directory>
 * Fails on private source, source maps, development files, local paths,
 * credentials, missing required files and unresolved local links or assets.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative, extname, basename } from 'node:path';

const root = resolve(process.argv[2] ?? '_site');
if (!existsSync(root)) {
	console.error(`No such directory: ${root}`);
	process.exit(2);
}

const problems = [];
const fail = message => problems.push(message);

const walk = dir => readdirSync(dir).flatMap(name => {
	const file = join(dir, name);
	return statSync(file).isDirectory() ? [file, ...walk(file)] : [file];
});
const entries = walk(root).map(file => ({ file, path: relative(root, file).replaceAll('\\', '/'), dir: statSync(file).isDirectory() }));

// Required files.
for (const required of ['index.html', '404.html', 'sitemap.xml', 'robots.txt', 'CNAME', 'assets/css/main.css', 'assets/js/theme.js', 'assets/js/site.js']) {
	if (!existsSync(join(root, required))) fail(`Missing required file: ${required}`);
}
if (existsSync(join(root, 'CNAME')) && readFileSync(join(root, 'CNAME'), 'utf8').trim() !== 'www.ryandynamics.com.au') {
	fail('CNAME must contain exactly www.ryandynamics.com.au');
}

// Files and folders that must never be published.
const forbidden_files = [
	/\.map$/i, /\.s[ac]ss$/i, /\.ps1$/i, /\.rb$/i, /\.gem$/i, /\.log$/i,
	/(^|\/)(Gemfile(\.lock)?|package(-lock)?\.json|README\.md|theme-pin\.json|ownership\.json|\.env.*|\.gitattributes|\.gitignore)$/i,
];
const forbidden_dirs = ['_sass', 'node_modules', 'vendor', 'docs', 'scripts', '.git', '.theme-validation', 'chrome', 'reports', '.jekyll-cache', '.bundle'];
for (const { path, dir } of entries) {
	const segments = path.split('/');
	if (forbidden_dirs.some(name => segments.includes(name))) fail(`Forbidden path: ${path}`);
	else if (!dir && forbidden_files.some(pattern => pattern.test(path))) fail(`Forbidden file: ${path}`);
}

// Content that indicates leaked source, local paths or credentials.
const text_types = new Set(['.html', '.css', '.js', '.json', '.xml', '.txt', '.webmanifest', '.svg']);
const forbidden_content = [
	[/sourceMappingURL/, 'source map reference'],
	[/sourcesContent/, 'embedded source'],
	[/[A-Za-z]:[\\/]+(Users|Projects)[\\/]/, 'local Windows path'],
	[/Webdev_Ryan-Dynamics/, 'local repository path'],
	[/BEGIN [A-Z ]*PRIVATE KEY/, 'private key'],
	[/ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/, 'GitHub token'],
	[/AKIA[0-9A-Z]{16}/, 'AWS key id'],
];
for (const { file, path, dir } of entries) {
	if (dir || !text_types.has(extname(file).toLowerCase())) continue;
	const text = readFileSync(file, 'utf8');
	for (const [pattern, label] of forbidden_content) {
		if (pattern.test(text)) fail(`${label} in ${path}`);
	}
}

// Local links and assets must resolve.
let pages = 0;
let references = 0;
for (const { file, path } of entries.filter(entry => !entry.dir && entry.path.endsWith('.html'))) {
	pages++;
	const html = readFileSync(file, 'utf8');
	for (const match of html.matchAll(/\b(href|src|srcset)="([^"]+)"/g)) {
		const urls = match[1] === 'srcset' ? match[2].split(',').map(item => item.trim().split(/\s+/)[0]) : [match[2]];
		for (let url of urls) {
			if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url)) continue;
			url = url.split('#')[0].split('?')[0];
			if (!url) continue;
			references++;
			const target = url.startsWith('/') ? join(root, decodeURIComponent(url)) : join(file, '..', decodeURIComponent(url));
			if (!(existsSync(target) && (statSync(target).isFile() || existsSync(join(target, 'index.html'))))) {
				fail(`Unresolved reference ${url} in ${path}`);
			}
		}
	}
}

console.log(`Checked ${entries.filter(entry => !entry.dir).length} files, ${pages} pages, ${references} local references in ${basename(root)}`);
if (problems.length) {
	for (const problem of [...new Set(problems)].slice(0, 40)) console.error(`FAIL ${problem}`);
	console.error(`${new Set(problems).size} problem(s)`);
	process.exit(1);
}
console.log('Output validation passed');
