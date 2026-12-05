/** Browser regression checks against complete before/after Jekyll builds. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat, readdir, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';
import puppeteer from 'puppeteer-core';

const output = resolve('.theme-validation/browser');
await mkdir(output, { recursive: true });
async function find_chrome(dir) {
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const file = join(dir, entry.name);
		if (entry.name === 'chrome.exe' || entry.name === 'chrome') {
			if (entry.isFile()) return file;
		}
		if (entry.isDirectory()) {
			const found = await find_chrome(file);
			if (found) return found;
		}
	}
}
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
async function serve(root, baseurl = '') {
	const server = createServer(async (request, response) => {
		try {
			const url = new URL(request.url, 'http://localhost');
			assert.ok(!baseurl || url.pathname.startsWith(baseurl + '/'));
			let file = resolve(root, '.' + decodeURIComponent(url.pathname.slice(baseurl.length)));
			assert.ok(file === root || file.startsWith(root + sep));
			if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
			response.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
			response.end(await readFile(file));
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise(done => server.listen(0, '127.0.0.1', done));
	return { server, origin: `http://127.0.0.1:${server.address().port}` };
}
const before = await serve(resolve('.theme-validation/before'));
const after = await serve(resolve('.theme-validation/after'));
const website_only = process.argv.includes('--website-only');
const tools = website_only ? null : await serve(resolve('.theme-validation/tools'), '/preview');
const browser = await puppeteer.launch({
	executablePath: process.env.CHROME_PATH || await find_chrome(resolve('chrome')),
	headless: true,
	args: ['--disable-gpu'],
	protocolTimeout: 30000,
});
const report = { comparisons: [], interactions: [], failures: [], requests_failed: [] };
const routes = ['/', '/404.html', '/contact/', '/projects-and-insights/', '/privacy/', '/website-terms/', '/thanks/'];
for (const group of ['services', 'project', 'insight']) {
	for (const entry of await readdir(resolve('.theme-validation/after', group), { withFileTypes: true })) {
		if (entry.isDirectory()) routes.push(`/${group}/${entry.name}/`);
	}
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function page_for(origin, route, width) {
	const page = await browser.newPage();
	await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
	await page.setRequestInterception(true);
	page.on('request', request => {
		// Validation must not submit enquiries or depend on third-party availability.
		if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) request.abort();
		else request.continue();
	});
	page.on('pageerror', error => report.failures.push(`${route}: ${error.message}`));
	page.on('response', response => {
		if (response.status() >= 400) report.requests_failed.push(response.url());
	});
	await page.evaluateOnNewDocument(() => {
		// Freeze only autoplay timers so identical pages can be compared deterministically.
		window.setInterval = () => 0;
	});
	const response = await page.goto(origin + route, { waitUntil: 'networkidle0' });
	assert.equal(response.status(), 200);
	await page.addStyleTag({ content: '* { animation: none !important; transition: none !important; scroll-behavior: auto !important; caret-color: transparent !important; }' });
	await page.evaluate(async () => {
		const images = Array.from(document.images).filter(image => image.getClientRects().length);
		for (const image of images) image.loading = 'eager';
		for (const image of images) {
			if (!/\.gif(?:\?|$)/i.test(image.src)) continue;
			const data = await (await fetch(image.src)).arrayBuffer();
			const decoder = new ImageDecoder({ data, type: 'image/gif' });
			const { image: frame } = await decoder.decode({ frameIndex: 0 });
			const canvas = document.createElement('canvas');
			canvas.width = frame.displayWidth;
			canvas.height = frame.displayHeight;
			canvas.getContext('2d').drawImage(frame, 0, 0);
			image.src = canvas.toDataURL();
			frame.close();
			decoder.close();
		}
		await Promise.race([
			Promise.all(images.map(image => image.decode().catch(() => {}))),
			new Promise((_, reject) => setTimeout(() => reject(new Error('Visible image decoding timed out')), 20000)),
		]);
		await document.fonts.ready;
	});
	return page;
}

try {
	for (const width of [390, 850, 1440]) {
		for (const route of routes) {
			console.log(`Comparing ${route} at ${width}px`);
			const old_page = await page_for(before.origin, route, width);
			const new_page = await page_for(after.origin, route, width);
			const name = `${width}-${route.replaceAll('/', '_')}`;
			const geometry = page => page.evaluate(() => Array.from(document.body.querySelectorAll('*'))
				.filter(element => !['SCRIPT', 'STYLE'].includes(element.tagName))
				.map(element => {
					const rect = element.getBoundingClientRect();
					return [element.tagName, element.className?.baseVal ?? element.className, rect.x, rect.y, rect.width, rect.height];
				}));
			assert.deepEqual(await geometry(new_page), await geometry(old_page), `Full-page element geometry: ${route} at ${width}px`);
			await old_page.bringToFront();
			const old_image = await old_page.screenshot({ optimizeForSpeed: true, path: join(output, `${name}-before.png`) });
			await new_page.bringToFront();
			const new_image = await new_page.screenshot({ optimizeForSpeed: true, path: join(output, `${name}-after.png`) });
			const identical = hash(old_image) === hash(new_image);
			report.comparisons.push({ route, width, identical });
			if (!identical) report.failures.push(`Screenshot differs: ${route} at ${width}px`);
			const metrics = await new_page.evaluate(() => ({
				font: getComputedStyle(document.body).fontFamily,
				fonts_loaded: document.fonts.check('16px Inter'),
				broken_images: Array.from(document.images).filter(image => image.getClientRects().length && !image.naturalWidth).map(image => image.src),
				metadata: Array.from(document.querySelectorAll('script[type="application/ld+json"]'), script => JSON.parse(script.textContent)),
			}));
			assert.ok(metrics.font.includes('Inter') && metrics.fonts_loaded, `Font: ${route}`);
			assert.deepEqual(metrics.broken_images, [], `Images: ${route}`);
			await old_page.close();
			await new_page.close();
		}
		console.log(`Compared ${routes.length} routes at ${width}px`);
	}

	const mobile = await page_for(after.origin, '/', 390);
	await mobile.click('.nav-toggle');
	assert.equal(await mobile.$eval('.nav-toggle', element => element.getAttribute('aria-expanded')), 'true');
	await mobile.click('.dropdown-button');
	assert.equal(await mobile.$eval('.nav-services', element => element.open), true);
	await mobile.keyboard.press('Escape');
	assert.equal(await mobile.$eval('.nav-toggle', element => element.getAttribute('aria-expanded')), 'false');
	assert.equal(await mobile.$eval('.nav-services', element => element.open), false);
	// The testimonial carousel is unreleased; only require it where the baseline has it.
	if (await mobile.$('[data-testimonial-scroller]')) assert.ok(await mobile.$('[data-testimonial-scroller].testimonial-scroller--overflow'));
	report.interactions.push('Mobile menu, dropdown, Escape');
	await mobile.close();

	const gallery = await page_for(after.origin, '/project/drybox/', 390);
	await gallery.click('[data-gallery-trigger]');
	assert.equal(await gallery.$eval('[data-gallery-modal]', element => element.hidden), false);
	await gallery.keyboard.press('ArrowRight');
	assert.ok((await gallery.$eval('[data-gallery-counter]', element => element.textContent)).startsWith('2'));
	await gallery.keyboard.press('Escape');
	assert.equal(await gallery.$eval('[data-gallery-modal]', element => element.hidden), true);
	report.interactions.push('Gallery opens, advances with keyboard and closes');
	await gallery.close();

	const filters = await page_for(after.origin, '/projects-and-insights/', 1440);
	await filters.click('[data-filter-controls] summary');
	await filters.click('[data-filter-kinds] [data-filter-value="project"]');
	assert.ok(await filters.$$eval('[data-filter-item]:not([hidden])', elements => elements.length > 0 && elements.every(element => element.dataset.filterKind === 'project')));
	report.interactions.push('Project filters remain site-owned and functional');
	await filters.close();

	const contact = await page_for(after.origin, '/contact/', 390);
	assert.ok(await contact.$eval('[data-contact-form]', form =>
		new URL(form.action).hostname === 'formspree.io' && form.method.toLowerCase() === 'post'),
	'The enquiry form submits to Formspree');
	assert.equal(await contact.$eval('link[rel="canonical"]', element => element.href),
		'https://www.ryandynamics.com.au/contact/');
	assert.ok(await contact.$$eval('a[href]', links =>
		links.some(link => new URL(link.href).hostname === 'tools.ryandynamics.com.au')),
	'The commercial website links to Tools');
	await contact.$eval('[data-contact-form]', form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
	assert.match(await contact.$eval('[data-form-status]', element => element.textContent), /highlighted fields/);
	report.interactions.push('Invalid enquiry blocked locally without external submission');
	await contact.close();

	for (const width of tools ? [390, 1440] : []) {
		const tool_page = await page_for(tools.origin, '/preview/', width);
		assert.equal(await tool_page.$eval('link[rel="canonical"]', element => element.href), 'https://tools.ryandynamics.com.au/preview/');
		assert.equal(await tool_page.$eval('.logo-wrapper', element => element.href), 'https://www.ryandynamics.com.au/');
		assert.equal(await tool_page.$eval('.nav-links a', element => element.getAttribute('href')), '/preview/');
		assert.ok(await tool_page.$eval('.logo', element => element.naturalWidth > 0));
		assert.equal(await tool_page.$('script[src$="/site.js"]'), null);
		assert.ok(await tool_page.evaluate(() => document.fonts.check('16px Inter')));
		assert.equal(await tool_page.evaluate(() => document.body.textContent.includes('ABN')), false);
		await tool_page.screenshot({ fullPage: true, path: join(output, `tools-${width}.png`) });
		await tool_page.close();
	}
	if (tools) report.interactions.push('Independent tools consumer: baseurl, fonts, branding, cross-domain links, canonical and no business metadata');
	assert.deepEqual(report.requests_failed, [], 'Asset HTTP failures');
	assert.deepEqual(report.failures, [], 'Browser regressions');
} catch (error) {
	report.failures.push(error.stack);
	throw error;
} finally {
	await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
	await browser.close();
	for (const { server } of [before, after, tools].filter(Boolean)) await new Promise(done => server.close(done));
}
console.log(JSON.stringify(report, null, 2));
