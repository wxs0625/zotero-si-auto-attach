{
	"translatorID": "9f8c6e42-4b2a-4d7e-9c1f-2a6b8e3d5f02",
	"label": "Supporting Information Auto-Attach",
	"creator": "SI Auto-Attach Plugin",
	"target": "__TARGET_REGEX__",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 50,
	"inRepository": false,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "__LAST_UPDATED__"
}

/*
 * Generated automatically by SI Auto-Attach (siautoattach@local.zotero.org).
 * Do not edit manually; configure options in Zotero Settings -> SI Auto-Attach.
 */

const SIA_CONFIG = __SIA_CONFIG_JSON__;

const TRANSLATOR_IDS = {
	WILEY: 'fe728bc9-595a-4f03-98fc-766f1d8d0936',
	SILVERCHAIR: '3bae3a55-f021-4b59-8a14-43701f336adf',
	ATYPON: '5af42734-7cd5-4c69-97fc-bc406999bdba',
	RSC: 'ca0e7488-ef20-4485-8499-9c47e60dcfa7',
	NATURE: '6614a99-479a-4524-8e30-686e4d66663e',
	SPRINGER: 'd6c6210a-297c-4b2c-8c43-48cb503cc49e',
	SCIENCEDIRECT: 'b6d0a7a-d076-48ae-b2f0-b6de28b194e',
	CELL: 'f26cfb71-efd7-47ae-a28c-d4d8852096bd',
	EMBEDDED_METADATA: '951c027d-74ac-47d4-a107-9c3069ab7b48'
};

function getHost(url) {
	try {
		return new URL(url).hostname.toLowerCase();
	}
	catch (e) {
		return '';
	}
}

function hasSilverchairArticleId(doc) {
	if (!doc || !doc.querySelector) return false;
	return !!(
		doc.querySelector('.citation-download-wrap input[name="resourceId"]')
		|| doc.querySelector('a[data-article-id]')
		|| doc.querySelector('[data-resource-id]')
		|| doc.querySelector('a[href*="/Citation/Download"]')
	);
}

function resolveRoute(doc, url) {
	if (!doc || doc.contentType === 'application/pdf') return null;
	if (!SIA_CONFIG.includeSi) return null;
	const host = getHost(url);
	if (!host) return null;

	if (SIA_CONFIG.publishers.wiley && (host === 'onlinelibrary.wiley.com' || host.endsWith('.onlinelibrary.wiley.com'))) {
		if (/\/(toc|results|doSearch|mainSearch\?|book\/|cochranelibrary\/)/i.test(url)) return null;
		if (doc.querySelector('meta[name="citation_book_title"]')) return null;
		if (/\/doi\/(?:(?:abs|full|epdf|pdf|pdfdirect)\/)?10\./i.test(url)) {
			return { publisher: 'wiley', delegateId: TRANSLATOR_IDS.WILEY, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.acs && host === 'pubs.acs.org') {
		if (/\/(article|fullarticle|advance-article|advance-article-abstract|article-abstract)(\/|\.aspx)/i.test(url)
			&& hasSilverchairArticleId(doc)) {
			return { publisher: 'silverchair', delegateId: TRANSLATOR_IDS.SILVERCHAIR, itemType: 'journalArticle' };
		}
		if (/\/doi\/(?:(?:abs|abstract|full|pdf)\/)?10\./i.test(url)
			&& !/\/(toc\/|action\/doSearch)/i.test(url)) {
			return { publisher: 'acs-atypon', delegateId: TRANSLATOR_IDS.ATYPON, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.rsc && (host === 'pubs.rsc.org' || host === 'www.pubs.rsc.org')) {
		if (/\/(article|fullarticle|advance-article|advance-article-abstract|article-abstract)(\/|\.aspx)/i.test(url)
			&& hasSilverchairArticleId(doc)) {
			return { publisher: 'silverchair', delegateId: TRANSLATOR_IDS.SILVERCHAIR, itemType: 'journalArticle' };
		}
		if (/\/content\/articlelanding\//i.test(url)
			&& doc.querySelector('meta[name="citation_title"]')) {
			return { publisher: 'rsc-legacy', delegateId: TRANSLATOR_IDS.RSC, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.nature && (host === 'nature.com' || host === 'www.nature.com')) {
		if (/\/articles\/[^/?#]+/i.test(url)
			&& !/\/(toc|search\?|volumes\/|archive\/)/i.test(url)
			&& (doc.querySelector('meta[name="citation_title"]') || doc.querySelector('meta[name="dc.title"]'))) {
			return { publisher: 'nature', delegateId: TRANSLATOR_IDS.NATURE, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.springer && host === 'link.springer.com') {
		if (/\/article\/10\./i.test(url) && doc.head && doc.head.getElementsByTagName('meta').length) {
			return { publisher: 'springer', delegateId: TRANSLATOR_IDS.SPRINGER, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.sciencedirect && /science-?direct\.com$/i.test(host)) {
		if (!doc.body || !doc.body.textContent.trim()) return null;
		if (url.includes('_ob=DownloadURL')
			|| url.includes('/science/advertisement/')
			|| url.includes('/pdfft')
			|| /\.pdf(?:[?#]|$)/i.test(url)
			|| doc.title === 'ScienceDirect Login'
			|| doc.title === 'ScienceDirect - Dummy') {
			return null;
		}
		if (/\/science\/article\/(?:abs\/)?pii\//i.test(url)) {
			return { publisher: 'sciencedirect', delegateId: TRANSLATOR_IDS.SCIENCEDIRECT, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.cell && (host === 'cell.com' || host.endsWith('.cell.com'))) {
		if (/\/(fulltext|abstract)\//i.test(url) && doc.querySelector('meta[name="citation_journal_title"]')) {
			return { publisher: 'cell', delegateId: TRANSLATOR_IDS.CELL, itemType: 'journalArticle' };
		}
		return null;
	}

	if (SIA_CONFIG.publishers.science && (host === 'science.org' || host === 'www.science.org')) {
		if (/\/doi\/(?:(?:abs|abstract|full|pdf|epdf)\/)?10\./i.test(url)
			&& !/\/(toc\/|action\/doSearch)/i.test(url)) {
			return { publisher: 'science', delegateId: TRANSLATOR_IDS.ATYPON, itemType: 'journalArticle' };
		}
		return null;
	}

	return null;
}

function detectWeb(doc, url) {
	const route = resolveRoute(doc, url);
	return route ? route.itemType : false;
}

function resolveAbsUrl(href, baseUrl) {
	if (!href) return null;
	try {
		const cleaned = href.replace(/&amp;/g, '&').trim();
		if (!cleaned || cleaned.startsWith('javascript:') || cleaned.startsWith('#')) return null;
		return new URL(cleaned, baseUrl).href;
	}
	catch (e) {
		return null;
	}
}

function getSiFileExt(href, containerText) {
	if (!href) return null;
	if (/\.pdf(?:[?#&]|$)/i.test(href)
		|| /\/article-supplement\/\d+\/pdf\//i.test(href)
		|| /[?&]file=[^&]+\.pdf(?:&|$)/i.test(href)) {
		return 'pdf';
	}
	if (/\.docx(?:[?#&]|$)/i.test(href)
		|| /\/article-supplement\/\d+\/docx\//i.test(href)
		|| /[?&]file=[^&]+\.docx(?:&|$)/i.test(href)) {
		return 'docx';
	}
	if (/\.doc(?:[?#&]|$)/i.test(href)
		|| /\/article-supplement\/\d+\/doc\//i.test(href)
		|| /[?&]file=[^&]+\.doc(?:&|$)/i.test(href)) {
		return 'doc';
	}
	if (containerText) {
		if (/\bpdf\s+file\b|\.pdf\b/i.test(containerText)) return 'pdf';
		if (/\bdocx\s+file\b|\.docx\b/i.test(containerText)) return 'docx';
		if (/\bdoc\s+file\b|\.doc\b|\bword\s+document\b|\bmicrosoft\s+word\b/i.test(containerText)) return 'doc';
	}
	return null;
}

function isExcludedNonSiText(label) {
	if (!SIA_CONFIG.excludeNonSi || !label) return false;
	return /article\s+plus\s+supplement|peer\s+review|reporting\s+summary|editorial\s+policy|description\s+of\s+additional\s+supplementary|standardized\s+data\s+reporting|checklist|transparent\s+peer|source\s+data|graphical\s+abstract|highlights/i.test(label);
}

function normalizeUrlForDedup(rawUrl) {
	try {
		const u = new URL(rawUrl);
		u.hash = '';
		return u.href;
	}
	catch (e) {
		return rawUrl;
	}
}

function pickPdfOrDocFallback(candidates) {
	if (!candidates || !candidates.length) return [];
	const pdfs = candidates.filter(c => c.ext === 'pdf');
	if (pdfs.length) return pdfs;
	return candidates.filter(c => c.ext === 'docx' || c.ext === 'doc');
}

function extractWileyLinksFromHtml(html, baseUrl) {
	const found = [];
	const seen = new Set();
	const regex = /(?:href\s*=\s*["']?)(\/action\/downloadSupplement\?[^"'\s<>]+|https?:\/\/[^"'\s<>]+\/action\/downloadSupplement\?[^"'\s<>]+|\/doi\/suppl\/[^"'\s<>]+\/suppl_file\/[^"'\s<>]+)/gi;
	let match;
	while ((match = regex.exec(html)) !== null) {
		const abs = resolveAbsUrl(match[1], baseUrl);
		const ext = getSiFileExt(abs);
		if (!abs || !ext) continue;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) continue;
		seen.add(key);
		found.push({ url: abs, label: '', ext });
	}
	return pickPdfOrDocFallback(found);
}

async function findWileySupportingPdfs(doc, url) {
	const results = [];
	const seen = new Set();

	const addCandidate = (href, label) => {
		const abs = resolveAbsUrl(href, url);
		const ext = getSiFileExt(abs);
		if (!abs || !ext) return;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) return;
		seen.add(key);
		results.push({ url: abs, label: (label || '').trim(), ext });
	};

	const selectors = [
		'a[href*="/action/downloadSupplement"]',
		'a[href*="/suppl_file/"]',
		'section.article-section__supporting a[href]',
		'[id*="-supinfo-"] a[href]',
		'table.support-info__table a[href]'
	];
	for (const a of doc.querySelectorAll(selectors.join(', '))) {
		addCandidate(a.getAttribute('href') || a.href, a.textContent);
	}
	const pickedDom = pickPdfOrDocFallback(results);
	if (pickedDom.length) return pickedDom;

	if (doc.documentElement && doc.documentElement.innerHTML) {
		const fromRaw = extractWileyLinksFromHtml(doc.documentElement.innerHTML, url);
		if (fromRaw.length) return fromRaw;
	}

	const candidateEndpoints = [];
	const supplEl = doc.querySelector('[data-suppl]');
	if (supplEl) {
		const attrVal = supplEl.getAttribute('data-suppl');
		if (attrVal) {
			const abs1 = resolveAbsUrl(attrVal, url);
			if (abs1) candidateEndpoints.push(abs1);
			const noQuery = attrVal.split('?')[0];
			const abs2 = resolveAbsUrl(noQuery, url);
			if (abs2 && abs2 !== abs1) candidateEndpoints.push(abs2);
		}
	}

	for (const endpoint of candidateEndpoints) {
		try {
			const html = await requestText(endpoint, {
				headers: { 'X-Requested-With': 'XMLHttpRequest' }
			});
			if (html) {
				const extracted = extractWileyLinksFromHtml(html, url);
				if (extracted.length) return extracted;
			}
		}
		catch (e) {
			Z.debug('SI Auto-Attach (Wiley) fetch failed for ' + endpoint + ': ' + e);
		}
	}

	return [];
}

function findSilverchairSupportingPdfs(doc, url) {
	const results = [];
	const seen = new Set();

	const addCandidate = (link) => {
		if (!link) return;
		const rawHref = link.getAttribute('href') || link.href;
		const abs = resolveAbsUrl(rawHref, url);
		if (!abs) return;
		const containerText = (link.parentElement ? link.parentElement.textContent : link.textContent) || '';
		const ext = getSiFileExt(abs, containerText);
		if (!ext) return;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) return;
		seen.add(key);
		results.push({ url: abs, label: (link.textContent || '').trim(), ext });
	};

	for (const a of doc.querySelectorAll('.dataSuppLink a[href]')) {
		addCandidate(a);
	}
	if (!results.length) {
		for (const a of doc.querySelectorAll('a.supplementary-material-link[href*="/article-supplement/"], a[href*="/article-supplement/"]')) {
			addCandidate(a);
		}
	}
	return pickPdfOrDocFallback(results);
}

function findAcsAtyponSupportingPdfs(doc, url) {
	const results = [];
	const seen = new Set();
	const selectors = [
		'a[href*="/doi/suppl/"]',
		'a[href*="/suppl_file/"]',
		'.supInfoBox a[href]',
		'#supInfoBox a[href]'
	];
	for (const a of doc.querySelectorAll(selectors.join(', '))) {
		const abs = resolveAbsUrl(a.getAttribute('href') || a.href, url);
		const ext = getSiFileExt(abs);
		if (!abs || !ext) continue;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) continue;
		seen.add(key);
		results.push({ url: abs, label: (a.textContent || '').trim(), ext });
	}
	return pickPdfOrDocFallback(results);
}

function findRscLegacySupportingPdfs(doc, url) {
	const results = [];
	const seen = new Set();
	for (const a of doc.querySelectorAll('.list__item-link[href], a[href*="rsc.org/suppdata/"], a[href*="/article-supplement/"]')) {
		const abs = resolveAbsUrl(a.getAttribute('href') || a.href, url);
		if (!abs) continue;
		const txt = (a.textContent || '').trim();
		const ext = getSiFileExt(abs, txt) || (/supplementary\s+information/i.test(txt) ? 'pdf' : null);
		if (!ext) continue;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) continue;
		seen.add(key);
		results.push({ url: abs, label: txt, ext });
	}
	return pickPdfOrDocFallback(results);
}

function findNatureSpringerSupportingPdfs(doc, url) {
	const all = [];
	const seen = new Set();
	const selectors = [
		'a[data-test="supp-info-link"][href]',
		'section#supplementary-information a[href]',
		'#Sec-Supplementary a[href]',
		'a[href*="MOESM"][href]'
	];
	for (const a of doc.querySelectorAll(selectors.join(', '))) {
		const abs = resolveAbsUrl(a.getAttribute('href') || a.href, url);
		const ext = getSiFileExt(abs);
		if (!abs || !ext) continue;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) continue;
		seen.add(key);
		const container = a.closest('.c-article-supplementary__item, div, li') || a;
		const label = ((a.textContent || '') + ' ' + (a.getAttribute('data-track-label') || '') + ' ' + (container.textContent || '').slice(0, 180)).trim();
		all.push({ url: abs, label, ext });
	}
	if (!all.length) return [];

	const filtered = all.filter(c => !isExcludedNonSiText(c.label));
	const pool = pickPdfOrDocFallback(filtered.length ? filtered : all);
	if (!SIA_CONFIG.excludeNonSi) return pool;
	const preferred = pool.filter(c => /supplementary\s+information|supporting\s+information|electronic\s+supplementary/i.test(c.label));
	if (preferred.length) return [preferred[0]];
	if (pool.length) return [pool[0]];
	return [];
}

function findScienceDirectCellSupportingPdfs(doc, url) {
	const all = [];
	const seen = new Set();
	const selectors = [
		'.e-component a.download-link[href]',
		'a[href*="ars.els-cdn.com"][href*="mmc"][href]',
		'a[href*="-mmc"][href]',
		'a[href*="/cms/10.1016/"][href]',
		'.supplemental-information a[href]'
	];
	for (const a of doc.querySelectorAll(selectors.join(', '))) {
		const abs = resolveAbsUrl(a.getAttribute('href') || a.href, url);
		const ext = getSiFileExt(abs);
		if (!abs || !ext) continue;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) continue;
		seen.add(key);
		const container = a.closest('[class*="e-component"], [id^="mmc"], .attachment, .supplemental-information, div, p') || a;
		const label = ((a.textContent || '') + ' ' + (container.textContent || '').slice(0, 220)).trim();
		all.push({ url: abs, label, ext });
	}

	if (!all.length && doc.documentElement && doc.documentElement.innerHTML) {
		const eidRegex = /1-s2\.0-[A-Z0-9]+-mmc\d+\.(?:pdf|docx?)/gi;
		let m;
		while ((m = eidRegex.exec(doc.documentElement.innerHTML)) !== null) {
			const abs = 'https://ars.els-cdn.com/content/image/' + m[0];
			const ext = getSiFileExt(abs);
			const key = normalizeUrlForDedup(abs);
			if (!ext || seen.has(key)) continue;
			seen.add(key);
			all.push({ url: abs, label: m[0], ext });
		}
	}

	if (!all.length) return [];

	const filtered = all.filter(c => !isExcludedNonSiText(c.label));
	const pool = pickPdfOrDocFallback(filtered);
	if (!SIA_CONFIG.excludeNonSi) return pool;
	const preferred = pool.filter(c => /document\s*s1|supplemental\s+information|supporting\s+information|supplementary|mmc1\./i.test(c.label + ' ' + c.url));
	if (preferred.length) return [preferred[0]];
	if (pool.length) return [pool[0]];
	return [];
}

function findScienceSupportingPdfs(doc, url) {
	const results = [];
	const seen = new Set();
	const selectors = [
		'section#supplementary-materials a[href]',
		'.supplementary-materials a[href]',
		'a[href*="/doi/suppl/"][href]',
		'a[href*="/action/downloadSupplement"][href]'
	];
	for (const a of doc.querySelectorAll(selectors.join(', '))) {
		const abs = resolveAbsUrl(a.getAttribute('href') || a.href, url);
		const ext = getSiFileExt(abs);
		if (!abs || !ext) continue;
		const key = normalizeUrlForDedup(abs);
		if (seen.has(key)) continue;
		seen.add(key);
		results.push({ url: abs, label: (a.textContent || '').trim(), ext });
	}
	return pickPdfOrDocFallback(results);
}

async function findSupportingInfoPDFs(route, doc, url) {
	switch (route.publisher) {
		case 'wiley':
			return await findWileySupportingPdfs(doc, url);
		case 'silverchair':
			return findSilverchairSupportingPdfs(doc, url);
		case 'acs-atypon':
			return findAcsAtyponSupportingPdfs(doc, url);
		case 'rsc-legacy':
			return findRscLegacySupportingPdfs(doc, url);
		case 'nature':
		case 'springer':
			return findNatureSpringerSupportingPdfs(doc, url);
		case 'sciencedirect':
		case 'cell':
			return findScienceDirectCellSupportingPdfs(doc, url);
		case 'science':
			return findScienceSupportingPdfs(doc, url);
		default:
			return [];
	}
}

function extractDoiFromDoc(doc, url) {
	const metaVals = getMetaValues(doc, ['citation_doi', 'dc.identifier', 'DC.Identifier', 'prism.doi']);
	for (const v of metaVals) {
		const cleaned = v.replace(/^doi:\s*/i, '').trim();
		const m = cleaned.match(/(10\.\d{4,9}\/[^\s?#&]+)/i);
		if (m) return m[1];
	}
	const urlMatch = String(url || '').match(/(10\.\d{4,9}\/[^\s?#&]+)/i);
	if (urlMatch) {
		try {
			return decodeURIComponent(urlMatch[1]).replace(/\/(?:full|abs|abstract|pdf|epdf|meta)$/i, '');
		}
		catch (e) {
			return urlMatch[1];
		}
	}
	if (doc && doc.querySelector) {
		const doiEl = doc.querySelector('a[href*="doi.org/10."]');
		if (doiEl) {
			const m = (doiEl.getAttribute('href') || '').match(/(10\.\d{4,9}\/[^\s?#&]+)/i);
			if (m) return decodeURIComponent(m[1]);
		}
	}
	return '';
}

function isPagePaywalledForFullText(doc, url, route) {
	if (!doc || !route) return false;
	if (/[?&]redirectedFrom=(?:fulltext|pdf)/i.test(url)) return true;

	if (route.publisher === 'silverchair') {
		return !doc.querySelector('a.article-pdfLink, a#pdf-link');
	}
	if (route.publisher === 'nature' || route.publisher === 'springer') {
		const hasDl = !!doc.querySelector('a[data-test="download-article-link"], .c-pdf-download__link');
		const hasPaywall = !!doc.querySelector('#access-options, [data-test="access-options"], .c-article-access-provider, a[href*="wayf.springernature.com"]');
		return !hasDl && hasPaywall;
	}
	if (route.publisher === 'sciencedirect' || route.publisher === 'cell') {
		const hasDl = !!doc.querySelector('a.ViewPdf, .pdf-download-btn-link, a[href*="/pdfft"]');
		const hasPaywall = !!doc.querySelector('.PurchaseButton, .access-buttons, [class*="GetAccess"]');
		return !hasDl && hasPaywall;
	}
	if (route.publisher === 'wiley') {
		const hasPdfBtn = !!doc.querySelector('a.pdf-download, a[href*="/doi/epdf/"], a[href*="/doi/pdfdirect/"]');
		const hasOpen = !!doc.querySelector('.open-access, .free-access');
		const hasPurchase = !!doc.querySelector('.coolBar__ctrl--purchase, a[href*="/action/ssostart"], .article-access, .get-access, .access-denied');
		return !hasPdfBtn && !hasOpen && hasPurchase;
	}
	if (route.publisher === 'acs-atypon' || route.publisher === 'science') {
		const hasPdfBtn = !!doc.querySelector('a[href*="/doi/pdf/"], a[href*="/doi/epdf/"], a.article-pdfLink');
		const hasPaywall = !!doc.querySelector('.article_header-access-denied, .purchase-link, .get-access, [class*="access-denied"]');
		return !hasPdfBtn && hasPaywall;
	}
	return false;
}

async function queryLocalServerState() {
	const port = parseInt(SIA_CONFIG.converterPort, 10) || 23120;
	const localBase = 'http://127.0.0.1:' + port;
	try {
		const pingText = await requestText(localBase + '/ping');
		if (!pingText) return { alive: false, baseUrl: localBase };
		const data = JSON.parse(pingText);
		return {
			alive: !!(data && data.ok),
			baseUrl: localBase,
			remoteFallbackEnabled: data.remoteFallbackEnabled !== undefined
				? !!data.remoteFallbackEnabled
				: !!SIA_CONFIG.remoteFallbackEnabled,
			remoteFetchFullText: data.remoteFetchFullText !== undefined
				? !!data.remoteFetchFullText
				: (SIA_CONFIG.remoteFetchFullText !== false)
		};
	}
	catch (e) {
		return {
			alive: false,
			baseUrl: localBase,
			remoteFallbackEnabled: !!SIA_CONFIG.remoteFallbackEnabled,
			remoteFetchFullText: SIA_CONFIG.remoteFetchFullText !== false
		};
	}
}

async function prepareSupportingInfoAttachments(siList, pageUrl, localSrv) {
	if (!siList || !siList.length) return [];
	const srv = localSrv || await queryLocalServerState();
	const needDocxConvert = SIA_CONFIG.convertDocxToPdf && SIA_CONFIG.redIconPreview
		&& siList.some(si => si.ext === 'docx' || si.ext === 'doc');

	const prepared = [];
	for (const si of siList) {
		if (si.ext === 'pdf') {
			prepared.push({
				url: si.url,
				rawUrl: si.url,
				mimeType: 'application/pdf',
				isPdf: true
			});
			continue;
		}

		let useLocalPdf = false;
		if (needDocxConvert && srv.alive) {
			try {
				const prepUrl = `${srv.baseUrl}/prepare?url=${encodeURIComponent(si.url)}&ref=${encodeURIComponent(pageUrl)}&ext=${encodeURIComponent(si.ext)}`;
				const respText = await requestText(prepUrl);
				const parsed = respText ? JSON.parse(respText) : null;
				useLocalPdf = !!(parsed && parsed.ready);
			}
			catch (e) {
				useLocalPdf = false;
			}
		}

		if (useLocalPdf) {
			const convUrl = `${srv.baseUrl}/docx2pdf?url=${encodeURIComponent(si.url)}&ref=${encodeURIComponent(pageUrl)}&ext=${encodeURIComponent(si.ext)}`;
			prepared.push({
				url: convUrl,
				rawUrl: si.url,
				mimeType: 'application/pdf',
				isPdf: true
			});
		}
		else {
			prepared.push({
				url: si.url,
				rawUrl: si.url,
				mimeType: si.ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/msword',
				isPdf: false
			});
		}
	}
	return prepared;
}

function hasMainPdfInAttachments(item, preparedList) {
	if (!item || !Array.isArray(item.attachments)) return false;
	const siUrls = new Set(
		(preparedList || [])
			.flatMap(si => [si && si.url ? normalizeUrlForDedup(si.url) : null, si && si.rawUrl ? normalizeUrlForDedup(si.rawUrl) : null])
			.filter(Boolean)
	);
	for (const att of item.attachments) {
		if (!att || att.document) continue;
		const isPdf = att.mimeType === 'application/pdf' || /\.pdf(?:$|[?#])/i.test(att.url || '');
		if (!isPdf) continue;
		if (/Supporting Information|Supplemental|Supplementary/i.test(att.title || '')) continue;
		const key = att.url ? normalizeUrlForDedup(att.url) : '';
		if (key && siUrls.has(key)) continue;
		return true;
	}
	return false;
}

function ensureRemoteFullTextAttachment(item, preparedList, remoteCtx) {
	if (!remoteCtx || !remoteCtx.alive || !remoteCtx.remoteFallbackEnabled || !remoteCtx.remoteFetchFullText) {
		return;
	}
	if (!Array.isArray(item.attachments)) item.attachments = [];

	const hasMain = hasMainPdfInAttachments(item, preparedList);
	if (hasMain && !remoteCtx.forceRemoteFullText) {
		return;
	}

	const doi = item.DOI || remoteCtx.doi || '';
	const title = item.title || remoteCtx.title || '';
	const pageUrl = remoteCtx.pageUrl || item.url || '';
	const publisher = remoteCtx.publisher || '';
	const remotePdfUrl = `${remoteCtx.baseUrl}/remote-pdf?kind=fulltext&doi=${encodeURIComponent(doi)}&url=${encodeURIComponent(pageUrl)}&title=${encodeURIComponent(title)}&publisher=${encodeURIComponent(publisher)}`;

	if (hasMain && remoteCtx.forceRemoteFullText) {
		for (const att of item.attachments) {
			if (!att || att.document) continue;
			const isPdf = att.mimeType === 'application/pdf' || /\.pdf(?:$|[?#])/i.test(att.url || '');
			if (isPdf && !/Supporting Information|Supplemental|Supplementary/i.test(att.title || '')) {
				att.url = remotePdfUrl;
				att.title = 'Full Text PDF';
				att.mimeType = 'application/pdf';
				att.snapshot = true;
				return;
			}
		}
	}

	item.attachments.unshift({
		url: remotePdfUrl,
		title: 'Full Text PDF',
		mimeType: 'application/pdf',
		snapshot: true
	});
}

function appendSupportingInfo(item, preparedList) {
	if (!preparedList || !preparedList.length) return;
	if (!Array.isArray(item.attachments)) item.attachments = [];

	const existingUrls = new Set(
		item.attachments
			.map(att => att && att.url ? normalizeUrlForDedup(att.url) : null)
			.filter(Boolean)
	);

	let count = 0;
	for (const si of preparedList) {
		const rawKey = normalizeUrlForDedup(si.rawUrl);
		const targetKey = normalizeUrlForDedup(si.url);
		if (existingUrls.has(rawKey) || existingUrls.has(targetKey)) continue;
		existingUrls.add(rawKey);
		existingUrls.add(targetKey);
		count += 1;
		const isConvertedPdf = si.isPdf || si.mimeType === 'application/pdf';
		const att = {
			url: si.url,
			title: isConvertedPdf
				? (count === 1 ? 'Supporting Information PDF' : `Supporting Information PDF (${count})`)
				: (count === 1 ? 'Supporting Information' : `Supporting Information (${count})`),
			snapshot: !!isConvertedPdf
		};
		if (si.mimeType) {
			att.mimeType = si.mimeType;
		}
		item.attachments.push(att);
	}
}

async function runDelegateTranslator(doc, delegateId, preparedList, remoteCtx) {
	const translator = Zotero.loadTranslator('web');
	translator.setTranslator(delegateId);
	translator.setDocument(doc);
	let completedCount = 0;
	let delegateError = null;
	translator.setHandler('itemDone', function (obj, item) {
		completedCount += 1;
		try {
			ensureRemoteFullTextAttachment(item, preparedList, remoteCtx);
			appendSupportingInfo(item, preparedList);
		}
		catch (e) {
			Z.debug('SI Auto-Attach error appending SI: ' + e);
		}
		item.complete();
	});
	translator.setHandler('error', function (obj, err) {
		delegateError = err || new Error('Delegate translator error');
	});
	await new Promise((resolve) => {
		let settled = false;
		const finish = () => {
			if (!settled) {
				settled = true;
				resolve();
			}
		};
		translator.setHandler('done', finish);
		Promise.resolve(translator.translate()).then(finish, (err) => {
			delegateError = delegateError || err;
			finish();
		});
	});
	if (completedCount === 0 && delegateError) {
		throw delegateError;
	}
	return completedCount;
}

function getMetaValues(doc, names) {
	if (!doc || !doc.querySelectorAll) return [];
	const vals = [];
	for (const name of names) {
		for (const el of doc.querySelectorAll(`meta[name="${name}"], meta[property="${name}"]`)) {
			const v = (el.getAttribute('content') || '').trim();
			if (v) vals.push(v);
		}
	}
	return vals;
}

function saveFallbackItem(doc, url, route, preparedList, remoteCtx) {
	const item = new Zotero.Item((route && route.itemType) || 'journalArticle');
	item.title = getMetaValues(doc, ['citation_title', 'dc.title', 'DC.Title', 'og:title'])[0] || (doc.title || '').trim();
	item.url = url;
	const doi = extractDoiFromDoc(doc, url);
	if (doi) item.DOI = doi;
	const pub = getMetaValues(doc, ['citation_journal_title', 'citation_book_title', 'prism.publicationName'])[0];
	if (pub) item.publicationTitle = pub;
	const date = getMetaValues(doc, ['citation_publication_date', 'citation_online_date', 'citation_date', 'dc.date'])[0];
	if (date) item.date = date;
	const vol = getMetaValues(doc, ['citation_volume', 'prism.volume'])[0];
	if (vol) item.volume = vol;
	const issue = getMetaValues(doc, ['citation_issue', 'prism.number'])[0];
	if (issue) item.issue = issue;
	const firstPage = getMetaValues(doc, ['citation_firstpage'])[0];
	const lastPage = getMetaValues(doc, ['citation_lastpage'])[0];
	if (firstPage) item.pages = lastPage ? `${firstPage}-${lastPage}` : firstPage;
	const authors = getMetaValues(doc, ['citation_author', 'dc.creator', 'DC.Creator']);
	for (const a of authors) {
		if (typeof ZU !== 'undefined' && ZU.cleanAuthor) {
			item.creators.push(ZU.cleanAuthor(a, 'author', a.includes(',')));
		}
		else {
			const parts = a.split(/\s+/);
			const lastName = parts.pop() || a;
			item.creators.push({ firstName: parts.join(' '), lastName, creatorType: 'author' });
		}
	}
	const pdfUrl = getMetaValues(doc, ['citation_pdf_url'])[0];
	if (pdfUrl && !(remoteCtx && remoteCtx.forceRemoteFullText)) {
		const absPdf = resolveAbsUrl(pdfUrl, url);
		if (absPdf) {
			item.attachments.push({
				url: absPdf,
				title: 'Full Text PDF',
				mimeType: 'application/pdf'
			});
		}
	}
	ensureRemoteFullTextAttachment(item, preparedList, remoteCtx);
	appendSupportingInfo(item, preparedList);
	item.complete();
}

async function doWeb(doc, url) {
	const route = resolveRoute(doc, url);
	if (!route) return;

	const localSrv = await queryLocalServerState();
	const doi = extractDoiFromDoc(doc, url);
	const pageTitle = getMetaValues(doc, ['citation_title', 'dc.title', 'DC.Title', 'og:title'])[0] || (doc.title || '').trim();
	const paywalled = isPagePaywalledForFullText(doc, url, route);

	const remoteCtx = {
		alive: localSrv.alive,
		baseUrl: localSrv.baseUrl,
		remoteFallbackEnabled: localSrv.remoteFallbackEnabled,
		remoteFetchFullText: localSrv.remoteFetchFullText,
		forceRemoteFullText: paywalled,
		doi,
		title: pageTitle,
		pageUrl: url,
		publisher: route.publisher
	};

	let preparedList = [];
	try {
		const siList = await findSupportingInfoPDFs(route, doc, url);
		Z.debug(`SI Auto-Attach (${route.publisher}): found ${siList.length} SI file(s)`);
		preparedList = await prepareSupportingInfoAttachments(siList, url, localSrv);

		// Pre-warm remote server if page is paywalled for Full Text or if local SI was not found
		const needFtPrewarm = paywalled && remoteCtx.remoteFetchFullText;
		const needSiPrewarm = !preparedList.length;
		if (remoteCtx.alive && remoteCtx.remoteFallbackEnabled && (needFtPrewarm || needSiPrewarm)) {
			try {
				const needFt = needFtPrewarm ? '1' : '0';
				const needSi = needSiPrewarm ? '1' : '0';
				const prepUrl = `${remoteCtx.baseUrl}/remote-prepare?doi=${encodeURIComponent(doi)}&url=${encodeURIComponent(url)}&title=${encodeURIComponent(pageTitle)}&publisher=${encodeURIComponent(route.publisher)}&needFullText=${needFt}&needSi=${needSi}`;
				const prepResp = await requestText(prepUrl);
				const prepData = prepResp ? JSON.parse(prepResp) : null;
				if (!preparedList.length && prepData && prepData.siCount > 0) {
					for (let i = 0; i < prepData.siCount; i++) {
						const rSiUrl = `${remoteCtx.baseUrl}/remote-pdf?kind=si&index=${i}&doi=${encodeURIComponent(doi)}&url=${encodeURIComponent(url)}&title=${encodeURIComponent(pageTitle)}&publisher=${encodeURIComponent(route.publisher)}`;
						preparedList.push({
							url: rSiUrl,
							rawUrl: rSiUrl,
							mimeType: 'application/pdf',
							isPdf: true
						});
					}
				}
			}
			catch (e) {
				Z.debug('SI Auto-Attach remote-prepare failed: ' + e);
			}
		}
	}
	catch (e) {
		Z.debug('SI Auto-Attach error while finding SI: ' + e);
	}

	let completed = 0;
	try {
		completed = await runDelegateTranslator(doc, route.delegateId, preparedList, remoteCtx);
	}
	catch (e) {
		Z.debug(`SI Auto-Attach primary delegate (${route.delegateId}) failed: ${e}`);
	}

	if (completed > 0) return;

	try {
		Z.debug('SI Auto-Attach falling back to Embedded Metadata translator');
		completed = await runDelegateTranslator(doc, TRANSLATOR_IDS.EMBEDDED_METADATA, preparedList, remoteCtx);
	}
	catch (e) {
		Z.debug(`SI Auto-Attach Embedded Metadata fallback failed: ${e}`);
	}

	if (completed > 0) return;

	Z.debug('SI Auto-Attach using direct meta-tag fallback item');
	saveFallbackItem(doc, url, route, preparedList, remoteCtx);
}
