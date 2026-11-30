/** Compare extraction builds. Only explicitly listed differences are normalized. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';

const before = resolve(process.argv[2] || '.theme-validation/before');
const after = resolve(process.argv[3] || '.theme-validation/after');
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
function files(root, dir = root) {
	return readdirSync(dir).flatMap(name => {
		const file = join(dir, name);
		return statSync(file).isDirectory() ? files(root, file) : [relative(root, file).replaceAll('\\', '/')];
	}).sort();
}
function normalize_html(text) {
	return text
		.replace(/<!--[^]*?-->/g, '')
		.replace(/<script src="\/assets\/js\/theme\.js" defer><\/script>/g, '')
		.replace(/>\s+</g, '><')
		.trim();
}
function normalize_css(text) {
	return text.replace(/\/\*# sourceMappingURL=[^]*?\*\//g, '').trim();
}
function normalize_feed(text) {
	// Jekyll Feed embeds build wall-clock time even when source is unchanged.
	return text.replace(/<updated>[^<]+<\/updated>/, '<updated>BUILD_TIME</updated>');
}
const report = { before, after, identical: 0, normalized: [], intentional: [], failures: [] };
const before_files = files(before);
const after_files = files(after);
const added = after_files.filter(file => !before_files.includes(file));
const removed = before_files.filter(file => !after_files.includes(file));
for (const file of added) {
	if (file === 'assets/js/theme.js') report.intentional.push(`Added ${file}: extracted shared initializers`);
	else report.failures.push(`Unexpected added file: ${file}`);
}
// Development-only files and source maps (which embed private theme source) are no longer published.
const not_published = ['README.md', 'package.json', 'package-lock.json', 'scripts/run-lighthouse.mjs', 'assets/css/main.css.map'];
for (const file of removed) {
	if (not_published.includes(file)) report.intentional.push(`No longer published: ${file}`);
	else report.failures.push(`Unexpected removed file: ${file}`);
}
for (const file of before_files) {
	if (!existsSync(join(after, file))) continue;
	const old_bytes = readFileSync(join(before, file));
	const new_bytes = readFileSync(join(after, file));
	if (sha256(old_bytes) === sha256(new_bytes)) { report.identical++; continue; }
	const old_text = old_bytes.toString('utf8');
	const new_text = new_bytes.toString('utf8');
	if (file.endsWith('.html') && normalize_html(old_text) === normalize_html(new_text)) {
		report.normalized.push(file); continue;
	}
	if (file === 'assets/css/main.css' && normalize_css(old_text) === normalize_css(new_text)) {
		report.intentional.push('CSS source-map URL only'); continue;
	}
	if (file === 'assets/css/main.css.map') {
		const old_map = JSON.parse(old_text);
		const new_map = JSON.parse(new_text);
		assert.deepEqual(new_map.names, old_map.names);
		assert.equal(new_map.mappings, old_map.mappings);
		assert.equal(new_map.sourcesContent.length, old_map.sourcesContent.length);
		// Module imports changed to theme paths; CSS mappings and other source text must match.
		const normalize_source = source => source.replaceAll('\r\n', '\n').replace(/@use "(?:\.\.\/settings|settings\/breakpoints|ryandynamics\/settings|breakpoints)"/g, '@use "SETTINGS"');
		assert.deepEqual(new_map.sourcesContent.map(normalize_source), old_map.sourcesContent.map(normalize_source));
		report.intentional.push('Sass source-map locations/import paths now point to theme modules'); continue;
	}
	if (file === 'feed.xml' && normalize_feed(old_text) === normalize_feed(new_text)) {
		report.intentional.push('Feed build timestamp'); continue;
	}
	if (file === 'assets/js/site.js') {
		const shared_end = old_text.indexOf('\tvar labelize =');
		const image_start = old_text.indexOf('\tvar setupImageLoading =');
		const calls_start = old_text.indexOf('\tsetupNav();', image_start);
		const normalize_js = source => source.replaceAll('\r\n', '\n');
		assert.equal(normalize_js(new_text), normalize_js('(function () {\n' + old_text.slice(shared_end, image_start) + '\tsetupProjectFilters();\n\tsetupContactForms();\n}());\n'));
		const shared = readFileSync(join(after, 'assets/js/theme.js'), 'utf8');
		assert.equal(normalize_js(shared), normalize_js(old_text.slice(0, shared_end) + old_text.slice(image_start, calls_start) + '\tsetupNav();\n\tsetupGalleries();\n' + (old_text.includes('var setupTestimonials =') ? '\tsetupTestimonials();\n' : '') + '\tsetupImageLoading();\n}());\n'));
		report.intentional.push('JS split verified: all original function bodies preserved'); continue;
	}
	// The repository README is historically copied into _site; documentation changes are expected.
	if (['README.md', 'package.json', 'package-lock.json'].includes(file)) {
		report.intentional.push(`Updated development documentation/tooling: ${file}`); continue;
	}
	// Windows autocrlf checkouts give the baseline CRLF text assets; the theme stores LF.
	if (/\.(svg|txt)$|LICENSE$/.test(file) && old_text.replaceAll('\r\n', '\n') === new_text.replaceAll('\r\n', '\n')) {
		report.intentional.push(`Line endings only (checkout CRLF vs theme LF): ${file}`); continue;
	}
	report.failures.push(`Unexpected content difference: ${file}`);
}
writeFileSync(resolve('.theme-validation/output-comparison.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(report.failures, [], 'Generated site differs beyond documented extraction changes');
