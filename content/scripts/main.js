/* global Zotero, Components, Services, ChromeUtils, IOUtils, PathUtils */
Zotero.SIAutoAttach = (function () {
	const PREF_PREFIX = "siautoattach.";
	const TRANSLATOR_FILENAME = "Supporting Information Auto-Attach.js";
	const ITEM_MENU_ID = "siautoattach-itemmenu";
	const REQUIRED_DELEGATE_TRANSLATORS = [
		"Wiley Online Library.js",
		"Silverchair.js",
		"Atypon Journals.js",
		"RSC Publishing.js",
		"Nature Publishing Group.js",
		"Springer Link.js",
		"ScienceDirect.js",
		"Cell Press.js",
		"Embedded Metadata.js"
	];
	const PLAIN_UA_PUBLISHER_HOSTS = [
		"onlinelibrary.wiley.com",
		"advanced.onlinelibrary.wiley.com",
		"chemistry-europe.onlinelibrary.wiley.com",
		"anthrosource.onlinelibrary.wiley.com",
		"linkinghub.elsevier.com",
		"pubs.acs.org",
		"pubs.rsc.org",
		"www.nature.com",
		"nature.com",
		"link.springer.com",
		"www.sciencedirect.com",
		"sciencedirect.com",
		"ars.els-cdn.com",
		"www.cell.com",
		"cell.com",
		"www.science.org",
		"science.org"
	];

	const DEFAULTS = {
		enabled: true,
		includeSi: true,
		disableSnapshots: true,
		excludeNonSi: true,
		openVersionInNewTab: true,
		convertDocxToPdf: true,
		redIconPreview: true,
		converterPort: 23120,
		autoMergePdf: false,
		mergeMode: "separate",
		remoteFallbackEnabled: false,
		remoteServerUrl: "http://127.0.0.1:8090/api/v1/fetch",
		remoteApiKey: "",
		remoteFetchFullText: true,
		remoteAutoTriggerOnSave: true,
		pub_wiley: true,
		pub_acs: true,
		pub_rsc: true,
		pub_nature: true,
		pub_springer: true,
		pub_sciencedirect: true,
		pub_cell: true,
		pub_science: true
	};

	const PUBLISHER_PATTERNS = {
		wiley: "(?:[\\w-]+\\.)?onlinelibrary\\.wiley\\.com",
		acs: "pubs\\.acs\\.org",
		rsc: "(?:www\\.)?pubs\\.rsc\\.org",
		nature: "(?:www\\.)?nature\\.com",
		springer: "link\\.springer\\.com",
		sciencedirect: "[^/]*science-?direct\\.com",
		cell: "(?:[^/]*\\.)?cell\\.com",
		science: "(?:www\\.)?science\\.org"
	};

	let _ctx = null;
	let _prefObserverKeys = [];
	let _notifierID = null;
	let _syncingSnapshots = false;
	let _httpServer = null;
	let _activeConverterPort = null;
	const _convertingSet = new Set();
	const _convertedSet = new Set();
	const _downloadInflight = new Map();
	const _convertInflight = new Map();
	const VERSION_POPUP_ID = "siautoattach-version-switch-popup";
	const _readerDocCleanups = new Map();
	let _readerToolbarListenerRegistered = false;
	let _lastVersionPopupHiddenAt = 0;
	let _activeBatch = null;
	let _viewerLockChain = Promise.resolve();
	let _wordConvertLockChain = Promise.resolve();
	let _pdfMergerEngine = null;
	const _remoteFetchInflight = new Map();
	const _remoteFetchCache = new Map();
	const _postSaveInflight = new Set();

	function getPref(key) {
		const val = Zotero.Prefs.get(PREF_PREFIX + key);
		return val !== undefined ? val : DEFAULTS[key];
	}

	function setPref(key, value) {
		Zotero.Prefs.set(PREF_PREFIX + key, value);
	}

	function ensureDefaultPrefs() {
		const branch = Services.prefs.getDefaultBranch("extensions.zotero." + PREF_PREFIX);
		for (const [k, v] of Object.entries(DEFAULTS)) {
			try {
				if (typeof v === "boolean") branch.setBoolPref(k, v);
				else if (typeof v === "number") branch.setIntPref(k, v);
				else branch.setStringPref(k, String(v));
			} catch (e) {
				Zotero.logError(e);
			}
		}
	}

	function getRuntimeDir() {
		return PathUtils.join(Zotero.DataDirectory.dir, "si-auto-attach-runtime");
	}

	function getCacheDir() {
		return PathUtils.join(Zotero.DataDirectory.dir, "cache", "si-docx2pdf");
	}

	function getPsScriptPath() {
		return PathUtils.join(getRuntimeDir(), "convert-docx-to-pdf.ps1");
	}

	function getTranslatorPath() {
		return PathUtils.join(Zotero.getTranslatorsDirectory().path, TRANSLATOR_FILENAME);
	}

	function formatSqlDate(d) {
		const pad = n => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
	}

	async function readPluginResource(relPath) {
		const uri = _ctx.rootURI + relPath;
		const { NetUtil } = ChromeUtils.importESModule("resource://gre/modules/NetUtil.sys.mjs");
		return await new Promise((resolve, reject) => {
			NetUtil.asyncFetch(
				{ uri, loadUsingSystemPrincipal: true },
				(inputStream, status) => {
					if (!Components.isSuccessCode(status)) {
						return reject(new Error("Failed to read resource " + uri + ": " + status));
					}
					try {
						const avail = inputStream.available();
						const raw = NetUtil.readInputStreamToString(inputStream, avail, { charset: "UTF-8" });
						resolve(raw);
					} catch (e) {
						reject(e);
					}
				}
			);
		});
	}

	async function extractBundledResources() {
		const runtimeDir = getRuntimeDir();
		await IOUtils.makeDirectory(runtimeDir, { ignoreExisting: true });
		await IOUtils.makeDirectory(getCacheDir(), { ignoreExisting: true });

		for (const name of ["convert-docx-to-pdf.ps1"]) {
			const content = await readPluginResource(`content/resources/${name}`);
			const targetPath = PathUtils.join(runtimeDir, name);
			let existing = null;
			try {
				if (await IOUtils.exists(targetPath)) {
					existing = await IOUtils.readUTF8(targetPath);
				}
			} catch (e) {}
			if (existing !== content) {
				await IOUtils.writeUTF8(targetPath, content);
			}
		}
		// Clean up stale temporary fetch/job directories from interrupted runs
		try {
			const cacheDir = getCacheDir();
			const entries = await IOUtils.getChildren(cacheDir);
			for (const entry of entries) {
				const baseName = PathUtils.filename(entry);
				if (/^(?:fetch|job|remote|remote_bin|merge)_\d+_\d+$/.test(baseName)) {
					try { await IOUtils.remove(entry, { recursive: true, ignoreAbsent: true }); } catch (_) {}
				}
			}
		} catch (_) {}
		// Clean up legacy external node server script if present
		const oldSrv = PathUtils.join(runtimeDir, "si-docx2pdf-server.js");
		try {
			if (await IOUtils.exists(oldSrv)) {
				await IOUtils.remove(oldSrv, { ignoreAbsent: true });
			}
		} catch (e) {}
	}

	async function urlHash(u) {
		const data = new TextEncoder().encode(String(u));
		const hashBuf = await crypto.subtle.digest("SHA-1", data);
		return Array.from(new Uint8Array(hashBuf))
			.map(b => b.toString(16).padStart(2, "0"))
			.join("");
	}

	async function isValidWordFile(filePath) {
		try {
			if (!(await IOUtils.exists(filePath))) return false;
			const stat = await IOUtils.stat(filePath);
			if (!stat || stat.size < 500) return false;
			const headBytes = await IOUtils.read(filePath, { maxBytes: 32 });
			const headStr = new TextDecoder().decode(headBytes).trimStart().toLowerCase();
			if (headStr.startsWith("<!doc") || headStr.startsWith("<html")) {
				await IOUtils.remove(filePath, { ignoreAbsent: true });
				return false;
			}
			return true;
		} catch (e) {
			return false;
		}
	}

	async function downloadWordFile(targetUrl, referer, outFile) {
		const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
		const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
		const curlExe = "C:\\Windows\\System32\\curl.exe";
		if (await IOUtils.exists(curlExe)) {
			const cookieFile = outFile + ".cookies.txt";
			try {
				if (referer) {
					const preProc = await Subprocess.call({
						command: curlExe,
						arguments: ["-sL", "--connect-timeout", "8", "--max-time", "12", "-c", cookieFile, "-b", cookieFile, "-A", ua, referer, "-o", "NUL"],
						stdin: "ignore",
						stdout: "ignore",
						stderr: "ignore"
					});
					await waitSubprocessWithTimeout(preProc, 14000);
				}
				const args = ["-sL", "--connect-timeout", "8", "--max-time", "25", "-c", cookieFile, "-b", cookieFile, "-A", ua];
				if (referer) args.push("-e", referer);
				args.push(targetUrl, "-o", outFile);
				const dlProc = await Subprocess.call({
					command: curlExe,
					arguments: args,
					stdin: "ignore",
					stdout: "ignore",
					stderr: "ignore"
				});
				await waitSubprocessWithTimeout(dlProc, 28000);
			} catch (e) {
				Zotero.debug("SIAutoAttach curl download failed: " + e);
			} finally {
				try { await IOUtils.remove(cookieFile, { ignoreAbsent: true }); } catch (_) {}
			}
			if (await isValidWordFile(outFile)) {
				return outFile;
			}
		}

		// Fallback to Zotero's built-in HTTP stack
		const headers = { "User-Agent": ua };
		if (referer) headers["Referer"] = referer;
		const xhr = await Zotero.HTTP.request("GET", targetUrl, {
			responseType: "arraybuffer",
			headers,
			timeout: 30000,
			successCodes: false
		});
		if (xhr && xhr.status >= 200 && xhr.status < 400 && xhr.response) {
			const bytes = new Uint8Array(xhr.response);
			await IOUtils.write(outFile, bytes);
			if (await isValidWordFile(outFile)) {
				return outFile;
			}
		}
		throw new Error("Could not download Word file directly");
	}

	async function waitSubprocessWithTimeout(proc, timeoutMs) {
		let timer = null;
		try {
			await Promise.race([
				proc.wait(),
				new Promise((_, reject) => {
					timer = setTimeout(() => {
						try { proc.kill(); } catch (_) {}
						reject(new Error("Subprocess timed out after " + timeoutMs + "ms"));
					}, timeoutMs);
				})
			]);
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	function runWithWordConvertLock(fn) {
		const next = _wordConvertLockChain.then(fn, fn);
		_wordConvertLockChain = next.catch(() => {});
		return next;
	}

	async function runPsDocxToPdf(srcPath, dstPath) {
		return await runWithWordConvertLock(async () => {
			await extractBundledResources();
			const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
			const proc = await Subprocess.call({
				command: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
				arguments: [
					"-NoProfile",
					"-NonInteractive",
					"-WindowStyle",
					"Hidden",
					"-ExecutionPolicy",
					"Bypass",
					"-File",
					getPsScriptPath(),
					srcPath,
					dstPath
				],
				stdin: "ignore",
				stdout: "ignore",
				stderr: "ignore"
			});
			await waitSubprocessWithTimeout(proc, 45000);
			if (!(await IOUtils.exists(dstPath))) {
				throw new Error("PDF output not generated");
			}
			const stat = await IOUtils.stat(dstPath);
			if (!stat || stat.size < 500) {
				throw new Error("PDF output empty");
			}
			return dstPath;
		});
	}

	async function ensureDownloaded(targetUrl, referer, extHint) {
		const h = await urlHash(targetUrl);
		const ext = extHint === "doc" ? ".doc" : ".docx";
		const docxPath = PathUtils.join(getCacheDir(), h + ext);
		if (await isValidWordFile(docxPath)) {
			return docxPath;
		}
		if (_downloadInflight.has(h)) {
			return await _downloadInflight.get(h);
		}
		const task = downloadWordFile(targetUrl, referer, docxPath);
		_downloadInflight.set(h, task);
		try {
			return await task;
		} finally {
			_downloadInflight.delete(h);
		}
	}

	async function ensureConverted(targetUrl, referer, extHint) {
		const h = await urlHash(targetUrl);
		const pdfPath = PathUtils.join(getCacheDir(), h + ".pdf");
		if (await IOUtils.exists(pdfPath)) {
			const stat = await IOUtils.stat(pdfPath);
			if (stat && stat.size > 500) return pdfPath;
		}
		if (_convertInflight.has(h)) {
			return await _convertInflight.get(h);
		}
		const task = (async () => {
			const docxPath = await ensureDownloaded(targetUrl, referer, extHint);
			await runPsDocxToPdf(docxPath, pdfPath);
			return pdfPath;
		})();
		_convertInflight.set(h, task);
		try {
			return await task;
		} finally {
			_convertInflight.delete(h);
		}
	}

	function sendTextResponse(request, response, status, statusText, contentType, text) {
		const bytes = new TextEncoder().encode(String(text));
		response.setStatusLine(request.httpVersion, status, statusText);
		response.setHeader("Content-Type", contentType, false);
		response.setHeader("Content-Length", String(bytes.byteLength), false);
		const bos = Components.classes["@mozilla.org/binaryoutputstream;1"]
			.createInstance(Components.interfaces.nsIBinaryOutputStream);
		bos.setOutputStream(response.bodyOutputStream);
		bos.writeByteArray(Array.from(bytes));
		response.finish();
	}

	function sendBinaryPdfResponse(request, response, pdfBytes, filename) {
		response.setStatusLine(request.httpVersion, 200, "OK");
		response.setHeader("Content-Type", "application/pdf", false);
		response.setHeader("Content-Length", String(pdfBytes.byteLength), false);
		response.setHeader("Content-Disposition", `inline; filename="${filename || "Document.pdf"}"`, false);
		if (String(request.method || "GET").toUpperCase() !== "HEAD") {
			const bos = Components.classes["@mozilla.org/binaryoutputstream;1"]
				.createInstance(Components.interfaces.nsIBinaryOutputStream);
			bos.setOutputStream(response.bodyOutputStream);
			for (let offset = 0; offset < pdfBytes.byteLength; offset += 65536) {
				const slice = pdfBytes.subarray(offset, Math.min(offset + 65536, pdfBytes.byteLength));
				bos.writeByteArray(Array.from(slice));
			}
		}
		response.finish();
	}

	async function downloadRemoteEntryToCacheFile(entry, cachePrefix, baseEndpointUrl) {
		if (!entry) return null;
		const obj = typeof entry === "string" ? { url: entry } : entry;
		const extHint = String(obj.ext || "").toLowerCase().replace(/^\./, "") || (
			/\.docx(?:$|[?#])/i.test(obj.url || obj.filename || "") ? "docx" :
			/\.doc(?:$|[?#])/i.test(obj.url || obj.filename || "") ? "doc" : "pdf"
		);

		let bytes = null;
		if (obj.base64) {
			try { bytes = decodeBase64ToBytes(obj.base64); } catch (e) { Zotero.logError(e); }
		} else if (obj.url) {
			let resolvedUrl = obj.url;
			try { resolvedUrl = new URL(obj.url, baseEndpointUrl).href; } catch (_) {}
			let sameOrigin = false;
			try { sameOrigin = new URL(resolvedUrl).origin === new URL(baseEndpointUrl).origin; } catch (_) {}
			const extraHeaders = sameOrigin ? buildRemoteAuthHeaders() : {};
			try {
				const xhr = await Zotero.HTTP.request("GET", resolvedUrl, {
					responseType: "arraybuffer",
					timeout: 180000,
					successCodes: false,
					headers: {
						"Accept": "application/pdf,application/octet-stream,*/*;q=0.8",
						...extraHeaders
					}
				});
				if (xhr.status >= 200 && xhr.status < 400 && xhr.response) {
					bytes = new Uint8Array(xhr.response);
				}
			} catch (e) {
				Zotero.debug("SIAutoAttach remote cache download failed: " + e);
			}
		}

		if (!bytes || bytes.byteLength < 500) return null;
		const kind = detectBinarySiKind(bytes, extHint);
		if (!kind) return null;

		const finalPdfPath = cachePrefix + ".pdf";
		if (kind === "pdf") {
			await IOUtils.write(finalPdfPath, bytes);
			return finalPdfPath;
		}
		if (kind === "docx" || kind === "doc") {
			const srcPath = cachePrefix + "." + kind;
			await IOUtils.write(srcPath, bytes);
			if (getPref("convertDocxToPdf")) {
				try {
					await runPsDocxToPdf(srcPath, finalPdfPath);
					if (await IOUtils.exists(finalPdfPath)) {
						return finalPdfPath;
					}
				} catch (e) {
					Zotero.logError(e);
				}
			}
		}
		return null;
	}

	async function ensureRemoteCachedFiles({ doi = "", url = "", title = "", publisher = "", needFullText = false, needSi = false } = {}) {
		if (!getPref("enabled") || !getPref("remoteFallbackEnabled")) return null;
		const endpoint = normalizeRemoteFetchEndpoint(getPref("remoteServerUrl"));
		if (!endpoint || !/^https?:\/\//i.test(endpoint)) return null;

		const keySeed = (doi || url || title || "").trim().toLowerCase();
		if (!keySeed) return null;
		const key = await urlHash(keySeed);

		const isFresh = async (entry) => {
			if (!entry || (Date.now() - entry.ts > 30 * 60 * 1000)) return false;
			if (needFullText) {
				if (!entry.fullTextPath || !(await IOUtils.exists(entry.fullTextPath))) return false;
			}
			if (needSi) {
				if (!entry.siAttempted) return false;
				for (const p of entry.siPaths) {
					if (!(await IOUtils.exists(p))) return false;
				}
			}
			return true;
		};

		const existing = _remoteFetchCache.get(key);
		if (await isFresh(existing)) {
			return existing;
		}

		if (_remoteFetchInflight.has(key)) {
			try {
				const inflightRes = await _remoteFetchInflight.get(key);
				if (await isFresh(inflightRes)) {
					return inflightRes;
				}
			} catch (_) {}
		}

		const prev = _remoteFetchCache.get(key);
		const reqFullText = !!needFullText || !!(prev && prev.fullTextPath);
		const reqSi = !!needSi || !!(prev && prev.siAttempted);

		const task = (async () => {
			const payload = {
				doi: String(doi || "").trim(),
				url: String(url || "").trim(),
				title: String(title || "").trim(),
				publicationTitle: "",
				publisher: publisher || detectPublisherTag(url, doi),
				needFullText: reqFullText,
				needSi: reqSi,
				candidateSiUrls: []
			};

			const resp = await Zotero.HTTP.request("POST", endpoint, {
				body: JSON.stringify(payload),
				responseType: "arraybuffer",
				timeout: 180000,
				successCodes: false,
				headers: {
					"Content-Type": "application/json",
					"Accept": "application/json,application/pdf,application/octet-stream,*/*;q=0.8",
					...buildRemoteAuthHeaders()
				}
			});
			if (!resp || resp.status < 200 || resp.status >= 400 || !resp.response) {
				return { key, ts: Date.now(), fullTextPath: prev?.fullTextPath || null, siPaths: prev?.siPaths || [], siAttempted: reqSi };
			}

			const rawBytes = new Uint8Array(resp.response);
			if (!rawBytes.byteLength) {
				return { key, ts: Date.now(), fullTextPath: prev?.fullTextPath || null, siPaths: prev?.siPaths || [], siAttempted: reqSi };
			}

			const cacheDir = getCacheDir();
			await IOUtils.makeDirectory(cacheDir, { ignoreExisting: true });
			let fullTextPath = prev?.fullTextPath || null;
			let siPaths = prev?.siPaths ? [...prev.siPaths] : [];

			const ct = String(resp.getResponseHeader?.("Content-Type") || "").toLowerCase();
			const directBinKind = (!ct.includes("application/json") && !ct.includes("text/"))
				? detectBinarySiKind(rawBytes, null)
				: null;

			if (directBinKind === "pdf") {
				const attType = String(resp.getResponseHeader?.("X-Attachment-Type") || "").toLowerCase();
				const isFt = attType === "fulltext" || (reqFullText && !reqSi);
				if (isFt) {
					const p = PathUtils.join(cacheDir, `rc_${key}_ft.pdf`);
					await IOUtils.write(p, rawBytes);
					fullTextPath = p;
				} else {
					const p = PathUtils.join(cacheDir, `rc_${key}_si_0.pdf`);
					await IOUtils.write(p, rawBytes);
					siPaths = [p];
				}
				const res = { key, ts: Date.now(), fullTextPath, siPaths, siAttempted: reqSi };
				_remoteFetchCache.set(key, res);
				return res;
			}

			let parsed = null;
			try {
				parsed = JSON.parse(new TextDecoder("utf-8").decode(rawBytes));
			} catch (_) {
				return { key, ts: Date.now(), fullTextPath, siPaths, siAttempted: reqSi };
			}
			const root = (parsed && typeof parsed.data === "object" && !Array.isArray(parsed.data)) ? parsed.data : parsed;
			if (!root) {
				return { key, ts: Date.now(), fullTextPath, siPaths, siAttempted: reqSi };
			}

			if (reqFullText && !fullTextPath) {
				const ftEntry = root.fullText || root.full_text
					|| (root.fullTextUrl || root.full_text_url || root.pdfUrl ? { url: root.fullTextUrl || root.full_text_url || root.pdfUrl } : null)
					|| (root.fullTextBase64 || root.full_text_base64 ? { base64: root.fullTextBase64 || root.full_text_base64 } : null);
				if (ftEntry) {
					fullTextPath = await downloadRemoteEntryToCacheFile(ftEntry, PathUtils.join(cacheDir, `rc_${key}_ft`), endpoint);
				}
			}

			if (reqSi && !siPaths.length) {
				const rawSi = root.si || root.supportingInformation || root.supporting_information
					|| root.siUrls || root.si_urls
					|| (root.siUrl || root.si_url ? [root.siUrl || root.si_url] : null)
					|| (root.siBase64 || root.si_base64 ? [{ base64: root.siBase64 || root.si_base64, ext: root.siExt || "pdf" }] : null);
				const siList = Array.isArray(rawSi) ? rawSi : (rawSi ? [rawSi] : []);
				for (let i = 0; i < siList.length; i++) {
					const saved = await downloadRemoteEntryToCacheFile(siList[i], PathUtils.join(cacheDir, `rc_${key}_si_${i}`), endpoint);
					if (saved) siPaths.push(saved);
				}
			}

			const finalRes = { key, ts: Date.now(), fullTextPath, siPaths, siAttempted: reqSi };
			_remoteFetchCache.set(key, finalRes);
			return finalRes;
		})();

		_remoteFetchInflight.set(key, task);
		try {
			return await task;
		} finally {
			if (_remoteFetchInflight.get(key) === task) {
				_remoteFetchInflight.delete(key);
			}
		}
	}

	async function handleHttpConverterRequest(request, response) {
		response.setHeader("Access-Control-Allow-Origin", "*", false);
		response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS", false);
		response.setHeader("Access-Control-Allow-Headers", "Content-Type", false);
		if (request.method === "OPTIONS") {
			response.setStatusLine(request.httpVersion, 204, "No Content");
			response.finish();
			return;
		}

		const pathname = request.path || "/";
		const params = new URLSearchParams(request.queryString || "");

		if (pathname === "/ping") {
			sendTextResponse(
				request,
				response,
				200,
				"OK",
				"application/json",
				JSON.stringify({
					ok: true,
					engine: "zotero-builtin",
					port: _activeConverterPort,
					remoteFallbackEnabled: !!getPref("remoteFallbackEnabled"),
					remoteFetchFullText: !!getPref("remoteFetchFullText")
				})
			);
			return;
		}

		if (pathname === "/prepare") {
			const targetUrl = params.get("url");
			const referer = params.get("ref") || "";
			const extHint = params.get("ext") || "docx";
			if (!targetUrl) {
				sendTextResponse(request, response, 400, "Bad Request", "application/json", JSON.stringify({ ready: false }));
				return;
			}
			try {
				const h = await urlHash(targetUrl);
				const pdfPath = PathUtils.join(getCacheDir(), h + ".pdf");
				if (await IOUtils.exists(pdfPath)) {
					const stat = await IOUtils.stat(pdfPath);
					if (stat && stat.size > 500) {
						sendTextResponse(request, response, 200, "OK", "application/json", JSON.stringify({ ready: true, cached: true }));
						return;
					}
				}
				const dlOk = await Promise.race([
					ensureDownloaded(targetUrl, referer, extHint).then(() => true).catch(() => false),
					Zotero.Promise.delay(3500).then(() => false)
				]);
				if (!dlOk) {
					sendTextResponse(request, response, 200, "OK", "application/json", JSON.stringify({ ready: false }));
					return;
				}
				const convPromise = ensureConverted(targetUrl, referer, extHint);
				await Promise.race([
					convPromise.catch(() => null),
					Zotero.Promise.delay(2500)
				]);
				sendTextResponse(request, response, 200, "OK", "application/json", JSON.stringify({ ready: true }));
			} catch (e) {
				sendTextResponse(request, response, 200, "OK", "application/json", JSON.stringify({ ready: false, error: String(e) }));
			}
			return;
		}

		if (pathname === "/docx2pdf") {
			const targetUrl = params.get("url");
			const referer = params.get("ref") || "";
			const extHint = params.get("ext") || "docx";
			if (!targetUrl) {
				sendTextResponse(request, response, 400, "Bad Request", "text/plain", "Missing url");
				return;
			}
			try {
				const pdfPath = await ensureConverted(targetUrl, referer, extHint);
				const pdfBytes = await IOUtils.read(pdfPath);
				sendBinaryPdfResponse(request, response, pdfBytes, "Supporting Information PDF.pdf");
			} catch (e) {
				sendTextResponse(request, response, 500, "Internal Server Error", "text/plain", "Conversion error: " + String(e));
			}
			return;
		}

		if (pathname === "/remote-prepare") {
			if (!getPref("enabled") || !getPref("remoteFallbackEnabled")) {
				sendTextResponse(request, response, 200, "OK", "application/json", JSON.stringify({ ready: false, hasFullText: false, siCount: 0 }));
				return;
			}
			const doi = params.get("doi") || "";
			const url = params.get("url") || "";
			const title = params.get("title") || "";
			const publisher = params.get("publisher") || "";
			const needFullText = params.get("needFullText") === "1";
			const needSi = params.get("needSi") === "1";
			try {
				const task = ensureRemoteCachedFiles({ doi, url, title, publisher, needFullText, needSi });
				const waitMs = needSi ? 3500 : 1200;
				const res = await Promise.race([
					task.catch(() => null),
					Zotero.Promise.delay(waitMs).then(() => null)
				]);
				sendTextResponse(
					request,
					response,
					200,
					"OK",
					"application/json",
					JSON.stringify({
						ready: true,
						hasFullText: !!(res && res.fullTextPath),
						siCount: res && Array.isArray(res.siPaths) ? res.siPaths.length : 0
					})
				);
			} catch (e) {
				sendTextResponse(request, response, 200, "OK", "application/json", JSON.stringify({ ready: false, hasFullText: false, siCount: 0, error: String(e) }));
			}
			return;
		}

		if (pathname === "/remote-pdf") {
			if (!getPref("enabled") || !getPref("remoteFallbackEnabled")) {
				sendTextResponse(request, response, 403, "Forbidden", "text/plain", "Remote fallback disabled");
				return;
			}
			const kind = params.get("kind") === "si" ? "si" : "fulltext";
			const index = Math.max(0, parseInt(params.get("index") || "0", 10) || 0);
			const doi = params.get("doi") || "";
			const url = params.get("url") || "";
			const title = params.get("title") || "";
			const publisher = params.get("publisher") || "";
			try {
				const res = await ensureRemoteCachedFiles({
					doi,
					url,
					title,
					publisher,
					needFullText: kind === "fulltext",
					needSi: kind === "si"
				});
				const targetPath = kind === "fulltext"
					? res?.fullTextPath
					: res?.siPaths?.[index];
				if (!targetPath || !(await IOUtils.exists(targetPath))) {
					sendTextResponse(request, response, 404, "Not Found", "text/plain", "Remote PDF not available");
					return;
				}
				const pdfBytes = await IOUtils.read(targetPath);
				const filename = kind === "fulltext" ? "Full Text PDF.pdf" : "Supporting Information PDF.pdf";
				sendBinaryPdfResponse(request, response, pdfBytes, filename);
			} catch (e) {
				sendTextResponse(request, response, 502, "Bad Gateway", "text/plain", "Remote fetch error: " + String(e));
			}
			return;
		}

		sendTextResponse(request, response, 404, "Not Found", "text/plain", "Not found");
	}

	async function stopConverterServer() {
		if (_httpServer) {
			try {
				await _httpServer.stop();
			} catch (e) {}
			_httpServer = null;
		}
		_activeConverterPort = null;
	}

	async function syncConverterServer() {
		const enabled = !!getPref("enabled");
		const port = parseInt(getPref("converterPort"), 10) || 23120;

		if (!enabled) {
			await stopConverterServer();
			return;
		}

		if (_httpServer && _activeConverterPort === port) {
			return;
		}

		await stopConverterServer();

		// If a legacy external server is occupying the port, ask it to shut down first
		try {
			await Zotero.HTTP.request("POST", `http://127.0.0.1:${port}/shutdown`, {
				timeout: 800,
				successCodes: false
			});
			await Zotero.Promise.delay(200);
		} catch (_) {}

		try {
			const { HttpServer } = ChromeUtils.importESModule("chrome://remote/content/server/httpd.sys.mjs");
			const srv = new HttpServer();
			srv.registerPrefixHandler("/", (request, response) => {
				response.processAsync();
				handleHttpConverterRequest(request, response).catch(e => {
					Zotero.logError(e);
					try {
						sendTextResponse(request, response, 500, "Internal Server Error", "text/plain", String(e));
					} catch (_) {
						try { response.finish(); } catch (__) {}
					}
				});
			});
			srv.start(port);
			_httpServer = srv;
			_activeConverterPort = port;
		} catch (e) {
			Zotero.logError(e);
		}
	}

	function syncSnapshotPref() {
		if (_syncingSnapshots) return;
		_syncingSnapshots = true;
		try {
			const disableSnaps = !!getPref("disableSnapshots");
			const targetAutoSnaps = !disableSnaps;
			if (Zotero.Prefs.get("automaticSnapshots") !== targetAutoSnaps) {
				Zotero.Prefs.set("automaticSnapshots", targetAutoSnaps);
			}
		} finally {
			_syncingSnapshots = false;
		}
	}

	async function countTranslatorFiles() {
		try {
			const dir = Zotero.getTranslatorsDirectory().path;
			const children = await IOUtils.getChildren(dir);
			return children.filter(p => /\.js$/i.test(p)).length;
		} catch (e) {
			return 0;
		}
	}

	async function findOmniJaWithTranslators() {
		const candidates = [];
		try {
			const aChrom = Services.dirsvc.get("AChrom", Components.interfaces.nsIFile);
			if (aChrom && aChrom.parent) {
				candidates.push(PathUtils.join(aChrom.parent.path, "omni.ja"));
			}
		} catch (e) {}
		try {
			const curProc = Services.dirsvc.get("CurProcD", Components.interfaces.nsIFile);
			if (curProc) {
				candidates.push(PathUtils.join(curProc.path, "app", "omni.ja"));
				candidates.push(PathUtils.join(curProc.path, "omni.ja"));
			}
		} catch (e) {}

		const seen = new Set();
		for (const omniPath of candidates) {
			if (!omniPath || seen.has(omniPath)) continue;
			seen.add(omniPath);
			try {
				if (!(await IOUtils.exists(omniPath))) continue;
				const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
				const zr = Components.classes["@mozilla.org/libjar/zip-reader;1"]
					.createInstance(Components.interfaces.nsIZipReader);
				zr.open(new FileUtils.File(omniPath));
				try {
					const entries = zr.findEntries("translators/*.js");
					if (entries && entries.hasMore()) {
						return omniPath;
					}
				} finally {
					zr.close();
				}
			} catch (e) {}
		}
		return null;
	}

	async function ensureBundledTranslators() {
		try {
			if (Zotero.Schema && Zotero.Schema.schemaUpdatePromise) {
				await Zotero.Schema.schemaUpdatePromise;
			}
		} catch (e) {}

		const dir = Zotero.getTranslatorsDirectory().path;
		let missingRequired = false;
		for (const name of REQUIRED_DELEGATE_TRANSLATORS) {
			if (!(await IOUtils.exists(PathUtils.join(dir, name)))) {
				missingRequired = true;
				break;
			}
		}
		const existingCount = await countTranslatorFiles();
		if (!missingRequired && existingCount >= 50) {
			return 0;
		}

		Zotero.debug(`SI Auto-Attach: translators directory incomplete (count=${existingCount}, missingRequired=${missingRequired}); restoring bundled translators...`);

		let restored = 0;
		const omniPath = await findOmniJaWithTranslators();
		if (omniPath) {
			const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
			const zr = Components.classes["@mozilla.org/libjar/zip-reader;1"]
				.createInstance(Components.interfaces.nsIZipReader);
			zr.open(new FileUtils.File(omniPath));
			try {
				const entries = zr.findEntries("translators/*.js");
				while (entries.hasMore()) {
					const entry = entries.getNext();
					const fileName = entry.slice("translators/".length);
					if (!fileName || fileName.includes("/") || fileName.includes("\\")) continue;
					const destPath = PathUtils.join(dir, fileName);
					if (await IOUtils.exists(destPath)) continue;
					try {
						zr.extract(entry, new FileUtils.File(destPath));
						restored++;
					} catch (ex) {
						Zotero.logError(ex);
					}
				}
			} finally {
				zr.close();
			}
		}

		if (restored > 0) {
			Zotero.debug(`SI Auto-Attach: restored ${restored} official bundled translator(s) from ${omniPath}`);
		}
		return restored;
	}

	async function syncTranslator(forceReinit = false) {
		let restoredCount = 0;
		try {
			restoredCount = await ensureBundledTranslators();
		} catch (e) {
			Zotero.logError(e);
		}
		const enabled = !!getPref("enabled");
		const includeSi = !!getPref("includeSi");
		const translatorPath = getTranslatorPath();

		const enabledHosts = Object.keys(PUBLISHER_PATTERNS)
			.filter(pub => !!getPref("pub_" + pub))
			.map(pub => PUBLISHER_PATTERNS[pub]);

		if (!enabled || !includeSi || enabledHosts.length === 0) {
			let removed = false;
			if (await IOUtils.exists(translatorPath)) {
				await IOUtils.remove(translatorPath, { ignoreAbsent: true });
				removed = true;
			}
			if (removed || forceReinit) {
				await Zotero.Translators.reinit();
			}
			return;
		}

		const cfg = {
			includeSi: true,
			convertDocxToPdf: !!getPref("convertDocxToPdf"),
			redIconPreview: !!getPref("redIconPreview"),
			excludeNonSi: !!getPref("excludeNonSi"),
			converterPort: parseInt(getPref("converterPort"), 10) || 23120,
			remoteFallbackEnabled: !!getPref("remoteFallbackEnabled"),
			remoteFetchFullText: !!getPref("remoteFetchFullText"),
			publishers: {
				wiley: !!getPref("pub_wiley"),
				acs: !!getPref("pub_acs"),
				rsc: !!getPref("pub_rsc"),
				nature: !!getPref("pub_nature"),
				springer: !!getPref("pub_springer"),
				sciencedirect: !!getPref("pub_sciencedirect"),
				cell: !!getPref("pub_cell"),
				science: !!getPref("pub_science")
			}
		};

		const targetRegex = `^https?://(${enabledHosts.join("|")})/`;
		const template = await readPluginResource("content/resources/translator-template.js");

		const buildSource = (lastUpdatedStr) => {
			return template
				.replace("__TARGET_REGEX__", targetRegex.replace(/\\/g, "\\\\"))
				.replace("__LAST_UPDATED__", lastUpdatedStr)
				.replace("__SIA_CONFIG_JSON__", JSON.stringify(cfg));
		};

		let needWrite = true;
		if (!forceReinit && await IOUtils.exists(translatorPath)) {
			try {
				const existing = await IOUtils.readUTF8(translatorPath);
				const stripTimestamp = s => s.replace(/"lastUpdated":\s*"[^"]+"/, '"lastUpdated": "__TS__"');
				const candidate = buildSource("__TS__");
				if (stripTimestamp(existing) === stripTimestamp(candidate)) {
					needWrite = false;
				}
			} catch (e) {}
		}

		if (needWrite || forceReinit) {
			const finalCode = buildSource(formatSqlDate(new Date()));
			await IOUtils.writeUTF8(translatorPath, finalCode);
			await Zotero.Translators.reinit();
		} else if (restoredCount > 0) {
			await Zotero.Translators.reinit();
		}
	}

	async function convertDocxAttachment(att, allowAnyTitle) {
		if (!att || att.deleted || !att.isAttachment?.()) return { ok: false, reason: "not_attachment" };
		const attId = att.id;
		if (!attId || _convertingSet.has(attId) || _convertedSet.has(attId)) {
			return { ok: false, reason: "already_converted" };
		}

		_convertingSet.add(attId);
		try {
			const attTitle = String(att.getField?.("title") || "").trim();
			if (!isWordAttachment(att)) return { ok: false, reason: "not_word" };

			if (!allowAnyTitle) {
				const isLikelySi = /Supporting Information|Supplemental|Supplementary|\bSI\b|[_\-\s](?:sup|suppl|misc|appendix)/i.test(attTitle + " " + (att.attachmentFilename || ""));
				const parent = att.parentItemID ? Zotero.Items.get(att.parentItemID) : null;
				const attCount = parent?.numAttachments?.() || 1;
				if (!isLikelySi && attCount > 2) {
					return { ok: false, reason: "title_mismatch" };
				}
			}

			let filePath = await att.getFilePathAsync?.();
			if (!filePath || !(await IOUtils.exists(filePath))) {
				filePath = att.getFilePath?.();
			}
			if (!filePath || !(await IOUtils.exists(filePath))) {
				return { ok: false, reason: "file_not_found" };
			}

			const jobDir = PathUtils.join(getCacheDir(), `job_${attId}_${Date.now()}`);
			await IOUtils.makeDirectory(jobDir, { ignoreExisting: true });

			let srcInputPath = filePath;
			if (!/\.(docx?)$/i.test(filePath)) {
				let ext = String(att.attachmentContentType || "").toLowerCase().includes("msword") ? "doc" : "docx";
				try {
					const head = await IOUtils.read(filePath, { maxBytes: 8 });
					const detected = detectBinarySiKind(head, ext);
					if (detected === "doc" || detected === "docx") ext = detected;
				} catch (_) {}
				srcInputPath = PathUtils.join(jobDir, `source.${ext}`);
				await IOUtils.copy(filePath, srcInputPath);
			}

			const cleanTitle = isSiTitleOrName(attTitle, att.attachmentFilename)
				? (attTitle.replace(/\.(docx?)$/i, "") + " PDF").replace(/\s+PDF\s+PDF$/i, " PDF")
				: "Supporting Information PDF";
			const safePdfName = cleanTitle.replace(/[\\/:*?"<>|]/g, "_") + ".pdf";
			const outPdf = PathUtils.join(jobDir, safePdfName);

			await runPsDocxToPdf(srcInputPath, outPdf);

			if (await IOUtils.exists(outPdf)) {
				_convertedSet.add(attId);
				const parentID = att.parentItemID;
				await Zotero.Attachments.importFromFile({
					file: outPdf,
					parentItemID: parentID || undefined,
					libraryID: att.libraryID,
					title: cleanTitle,
					contentType: "application/pdf"
				});
				await att.eraseTx();
				try { await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }); } catch (e) {}
				return { ok: true };
			}
			try { await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }); } catch (e) {}
		} catch (e) {
			Zotero.logError(e);
			return { ok: false, error: String(e) };
		} finally {
			_convertingSet.delete(attId);
		}
		return { ok: false, reason: "conversion_failed" };
	}

	async function scanParentForDocxSi(parentItem, allowAnyTitle) {
		if (!parentItem || !parentItem.isRegularItem?.()) return false;
		const attempts = allowAnyTitle ? 1 : 20;
		for (let attempt = 0; attempt < attempts; attempt++) {
			const attIDs = parentItem.getAttachments();
			for (const id of attIDs) {
				const att = Zotero.Items.get(id);
				if (att && isWordAttachment(att)) {
					const res = await convertDocxAttachment(att, allowAnyTitle);
					if (res && res.ok) return true;
				}
			}
			if (attempt + 1 < attempts) {
				await Zotero.Promise.delay(2000);
			}
		}
		return false;
	}

	function syncAttachmentObserver() {
		const needObserver = !!getPref("enabled") && (
			!!getPref("convertDocxToPdf")
			|| !!getPref("autoMergePdf")
			|| (!!getPref("remoteFallbackEnabled") && !!getPref("remoteAutoTriggerOnSave"))
		);
		if (needObserver && !_notifierID) {
			_notifierID = Zotero.Notifier.registerObserver({
				notify: async function (event, type, ids) {
					if (event !== "add" && event !== "modify") return;
					if (type !== "item" && type !== "file") return;
					for (const id of ids) {
						const obj = Zotero.Items.get(id);
						if (!obj) continue;
						if (obj.isAttachment && obj.isAttachment()) {
							if (getPref("convertDocxToPdf")) {
								Zotero.Promise.delay(600).then(() => convertDocxAttachment(obj, false));
							}
							if (obj.parentItemID) {
								const parent = Zotero.Items.get(obj.parentItemID);
								if (parent && parent.isRegularItem?.()) {
									void schedulePostSaveWork(parent);
								}
							}
						} else if (obj.isRegularItem && obj.isRegularItem()) {
							if (getPref("convertDocxToPdf")) {
								void scanParentForDocxSi(obj, false);
							}
							void schedulePostSaveWork(obj);
						}
					}
				}
			}, ["item", "file"], "siautoattachDocxConverter");
		} else if (!needObserver && _notifierID) {
			Zotero.Notifier.unregisterObserver(_notifierID);
			_notifierID = null;
		}
	}

	function resolveParents(items) {
		const seen = new Set();
		const out = [];
		for (const item of items) {
			let target = item;
			if (item.isAttachment && item.isAttachment() && item.parentItemID) {
				target = Zotero.Items.get(item.parentItemID);
			}
			if (target && target.isRegularItem && target.isRegularItem() && !seen.has(target.id)) {
				seen.add(target.id);
				out.push(target);
			}
		}
		return out;
	}

	function canFetchItem(item) {
		if (!item || !item.isRegularItem()) return false;
		const url = String(item.getField("url") || "").trim();
		const doi = String(item.getField("DOI") || "").trim();
		return /^https?:\/\//i.test(url) || Boolean(doi);
	}

	function isWordAttachment(att) {
		if (!att || att.deleted || !att.isAttachment?.()) return false;
		const ct = String(att.attachmentContentType || "").toLowerCase();
		if (ct.includes("word") || ct.includes("officedocument.wordprocessingml") || ct.includes("msword")) {
			return true;
		}
		const fn = String(att.attachmentFilename || "");
		if (/\.(docx?)$/i.test(fn)) return true;
		const p = String(att.attachmentPath || "");
		if (/\.(docx?)$/i.test(p)) return true;
		const title = String(att.getField?.("title") || "");
		if (/\.(docx?)$/i.test(title)) return true;
		const fp = String(att.getFilePath?.() || "");
		if (/\.(docx?)$/i.test(fp)) return true;
		return false;
	}

	function hasWordAttachment(items) {
		for (const item of (items || [])) {
			if (isWordAttachment(item)) return true;
			if (item.isRegularItem?.()) {
				const atts = item.getAttachments?.() || [];
				for (const id of atts) {
					const att = Zotero.Items.get(id);
					if (isWordAttachment(att)) return true;
				}
			}
		}
		return false;
	}

	function registerPublisherPlainUAHosts() {
		try {
			if (!Zotero.VersionHeader?.registerPlainUAHost) return;
			for (const host of PLAIN_UA_PUBLISHER_HOSTS) {
				Zotero.VersionHeader.registerPlainUAHost(host);
			}
		} catch (e) {
			Zotero.logError(e);
		}
	}

	function getPlainFirefoxUA() {
		try {
			if (Zotero.VersionHeader?.getPlainFirefoxUA) {
				return Zotero.VersionHeader.getPlainFirefoxUA();
			}
		} catch (_) {}
		return "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
	}

	function isChallengeHtml(html, status, finalUrl) {
		if (finalUrl && /\/action\/cookieAbsent/i.test(String(finalUrl))) {
			return true;
		}
		const head = String(html || "").slice(0, 12000);
		if (status === 403 || status === 503) {
			if (!head.trim() || /just a moment|checking your browser|cf_chl_|challenges\.cloudflare\.com|enable javascript and cookies|attention required|verify you are human|captcha/i.test(head)) {
				return true;
			}
		}
		if (/<title>\s*(?:just a moment|attention required|one more step|access denied|robot or human|cookie absent|error\s*-\s*cookies\s*turned\s*off)/i.test(head.slice(0, 4000))) {
			return true;
		}
		if (/window\._cf_chl_opt|\/cdn-cgi\/challenge-platform\/|action\/cookieAbsent/i.test(head)) {
			return true;
		}
		return false;
	}

	function getHostSafe(url) {
		try {
			return new URL(url).hostname.toLowerCase();
		} catch (_) {
			return "";
		}
	}

	function runWithViewerLock(fn) {
		const next = _viewerLockChain.then(fn, fn);
		_viewerLockChain = next.catch(() => {});
		return next;
	}

	async function withHardTimeout(promise, timeoutMs, label) {
		let timer = null;
		try {
			return await Promise.race([
				promise,
				new Promise((_, reject) => {
					timer = setTimeout(() => reject(new Error(`${label || "Operation"} timed out (${timeoutMs}ms)`)), timeoutMs);
				})
			]);
		} finally {
			if (timer) clearTimeout(timer);
		}
	}

	async function fetchHtmlViaHiddenBrowser(url, { maxWaitMs = 9000, batchCtx = null } = {}) {
		if (batchCtx?.cancelled) return null;
		let HiddenBrowser;
		try {
			HiddenBrowser = ChromeUtils.importESModule("chrome://zotero/content/HiddenBrowser.mjs").HiddenBrowser;
		} catch (_) {
			try {
				HiddenBrowser = ChromeUtils.import("chrome://zotero/content/HiddenBrowser.jsm").HiddenBrowser;
			} catch (__) {
				return null;
			}
		}

		const browser = new HiddenBrowser({
			useHiddenFrame: true,
			customUserAgent: getPlainFirefoxUA()
		});
		try {
			await withHardTimeout(browser._createdPromise, 5000, "HiddenBrowser init");
			if (batchCtx?.cancelled) return null;
			const loaded = await withHardTimeout(browser.load(url), 7000, "HiddenBrowser load");
			if (!loaded || batchCtx?.cancelled) return null;

			const deadline = Date.now() + maxWaitMs;
			while (Date.now() < deadline && !batchCtx?.cancelled) {
				await Zotero.Promise.delay(700);
				if (batchCtx?.cancelled) break;
				try {
					const data = await browser.getPageData(["documentHTML", "channelInfo"], { timeout: 3500 });
					const html = String(data?.documentHTML || "");
					const status = data?.channelInfo?.responseStatus || 200;
					const curSpec = browser.currentURI?.spec || url;
					if (curSpec && !curSpec.startsWith("about:") && html.length > 200 && !isChallengeHtml(html, status, curSpec)) {
						return { url: curSpec, html };
					}
				} catch (_) {}
			}
		} catch (e) {
			Zotero.debug("SIAutoAttach HiddenBrowser load failed: " + e);
		} finally {
			try { browser.destroy(); } catch (_) {}
		}
		return null;
	}

	async function fetchHtmlViaViewer(url, { timeoutMs = 90000, batchCtx = null } = {}) {
		if (typeof Zotero.openInViewer !== "function" || batchCtx?.cancelled) return null;

		return await runWithViewerLock(async () => {
			if (batchCtx?.cancelled) return null;
			const host = getHostSafe(url);
			if (batchCtx && host && batchCtx.viewerCancelledHosts.has(host)) return null;

			const customUserAgent = getPlainFirefoxUA();
			let win = null;
			let wmListener = null;
			let closedByUser = false;
			let trackedXulWin = null;

			try {
				wmListener = {
					onOpenWindow(xulWin) {
						if (!trackedXulWin) trackedXulWin = xulWin;
					},
					onCloseWindow(xulWin) {
						if (trackedXulWin && xulWin === trackedXulWin) {
							closedByUser = true;
						}
					}
				};
				Services.wm.addListener(wmListener);

				win = Zotero.openInViewer(url, { customUserAgent });
				if (win && win.document?.readyState !== "complete") {
					await withHardTimeout(
						new Promise((resolve) => win.addEventListener("load", resolve, { once: true })),
						10000,
						"Viewer window load"
					);
				}
				if (!win || win.closed || batchCtx?.cancelled) return null;

				const browser = win.document.querySelector("browser");
				try { Zotero.Utilities.Internal.activate(win); } catch (_) { try { win.focus(); } catch (__) {} }
				if (!browser) return null;

				const deadline = Date.now() + timeoutMs;
				let stableCleanCount = 0;
				while (Date.now() < deadline && !closedByUser && !win.closed && !batchCtx?.cancelled) {
					await Zotero.Promise.delay(600);
					if (closedByUser || win.closed || batchCtx?.cancelled) break;
					try {
						const curSpec = browser.currentURI?.spec || "";
						if (!curSpec || curSpec.startsWith("about:") || curSpec.startsWith("chrome:")) {
							stableCleanCount = 0;
							continue;
						}
						const actor = browser.browsingContext?.currentWindowGlobal?.getActor("PageData");
						if (!actor) {
							stableCleanCount = 0;
							continue;
						}
						const html = String(await withHardTimeout(actor.sendQuery("documentHTML"), 4000, "Viewer documentHTML") || "");
						let status = 200;
						try {
							const ci = await withHardTimeout(actor.sendQuery("channelInfo"), 2500, "Viewer channelInfo");
							if (ci && typeof ci.responseStatus === "number") status = ci.responseStatus;
						} catch (_) {}

						if (html.length > 400 && !isChallengeHtml(html, status, curSpec)) {
							stableCleanCount += 1;
							if (stableCleanCount >= 2) {
								if (batchCtx && host) batchCtx.viewerClearedHosts.add(host);
								return { url: curSpec, html };
							}
						} else {
							stableCleanCount = 0;
						}
					} catch (_) {
						stableCleanCount = 0;
					}
				}
				if (closedByUser && batchCtx && host) {
					batchCtx.viewerCancelledHosts.add(host);
				}
			} catch (e) {
				Zotero.debug("SIAutoAttach Viewer load failed: " + e);
			} finally {
				if (wmListener) {
					try { Services.wm.removeListener(wmListener); } catch (_) {}
				}
				if (win && !win.closed) {
					try { win.close(); } catch (_) {}
				}
			}
			return null;
		});
	}

	function extractMetaRefreshUrl(html, baseUrl) {
		if (!html || html.length > 15000) return null;
		const m = html.match(/<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*'?([^"';>]+)'?["']/i);
		if (!m || !m[1]) return null;
		try {
			return new URL(m[1].replace(/&amp;/g, "&").trim(), baseUrl).href;
		} catch (_) {
			return null;
		}
	}

	async function fetchHtmlForItem(url, { allowViewer = true, xhr = false, referer = "", onNeedViewer = null, batchCtx = null, _hop = 0 } = {}) {
		if (batchCtx?.cancelled) return null;
		const host = getHostSafe(url);
		if (host) {
			try { Zotero.VersionHeader?.registerPlainUAHost?.(host); } catch (_) {}
		}

		let sawChallenge = false;
		let cancelReq = null;
		let targetForBrowser = url;
		try {
			const headers = {
				"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
			};
			if (xhr) headers["X-Requested-With"] = "XMLHttpRequest";
			if (referer) headers["Referer"] = referer;
			const resp = await Zotero.HTTP.request("GET", url, {
				timeout: 45000,
				successCodes: false,
				headers,
				cancellerReceiver: (fn) => {
					cancelReq = fn;
					batchCtx?.activeCancellers.add(fn);
				}
			});
			const finalUrl = resp.responseURL || url;
			const html = String(resp.responseText || "");
			if (resp.status >= 200 && resp.status < 400 && html && !isChallengeHtml(html, resp.status, finalUrl)) {
				if (_hop < 2) {
					const refreshUrl = extractMetaRefreshUrl(html, finalUrl);
					if (refreshUrl && refreshUrl !== finalUrl) {
						return await fetchHtmlForItem(refreshUrl, { allowViewer, xhr: false, referer: finalUrl, onNeedViewer, batchCtx, _hop: _hop + 1 });
					}
				}
				return { url: finalUrl, html };
			}
			if (isChallengeHtml(html, resp.status, finalUrl) || resp.status === 403 || resp.status === 503) {
				sawChallenge = true;
				if (finalUrl && !/\/action\/cookieAbsent/i.test(finalUrl)) {
					targetForBrowser = finalUrl;
				}
			} else {
				return null;
			}
		} catch (e) {
			return null;
		} finally {
			if (cancelReq) batchCtx?.activeCancellers.delete(cancelReq);
		}

		if (!sawChallenge || batchCtx?.cancelled) return null;

		const bHost = getHostSafe(targetForBrowser) || host;
		if (bHost) {
			try { Zotero.VersionHeader?.registerPlainUAHost?.(bHost); } catch (_) {}
		}

		const hiddenPage = await fetchHtmlViaHiddenBrowser(targetForBrowser, { maxWaitMs: 9000, batchCtx });
		if (hiddenPage) return hiddenPage;

		if (allowViewer && !batchCtx?.cancelled) {
			if (batchCtx && bHost && (batchCtx.viewerCancelledHosts.has(bHost) || batchCtx.viewerPromptedHosts.has(bHost))) {
				if (batchCtx.viewerClearedHosts.has(bHost)) {
					return await fetchHtmlForItem(targetForBrowser, { allowViewer: false, xhr, referer, batchCtx, _hop: _hop + 1 });
				}
				return null;
			}
			if (batchCtx && bHost) batchCtx.viewerPromptedHosts.add(bHost);
			try { onNeedViewer?.(); } catch (_) {}
			const viewerPage = await fetchHtmlViaViewer(targetForBrowser, { batchCtx });
			if (viewerPage) return viewerPage;
		}
		return null;
	}

	async function readLocalSnapshotHtml(item) {
		try {
			for (const id of item.getAttachments()) {
				const att = Zotero.Items.get(id);
				if (!att || att.deleted || !att.isSnapshotAttachment?.()) continue;
				const fp = await att.getFilePathAsync();
				if (!fp || !(await IOUtils.exists(fp))) continue;
				const stat = await IOUtils.stat(fp);
				if (!stat || stat.size < 200 || stat.size > 15 * 1024 * 1024) continue;
				const html = await IOUtils.readUTF8(fp);
				if (html && html.length > 200) {
					return { html, url: String(att.getField("url") || item.getField("url") || "").trim() };
				}
			}
		} catch (_) {}
		return null;
	}

	function extractSiCandidatesFromHtml(html, baseUrl) {
		const excludeNonSi = !!getPref("excludeNonSi");
		const allowWord = !!getPref("convertDocxToPdf");
		const excludeRe = /article\s+plus\s+supplement|peer\s+review|reporting\s+summary|editorial\s+policy|description\s+of\s+additional\s+supplementary|standardized\s+data\s+reporting|checklist|transparent\s+peer|source\s+data|graphical\s+abstract|highlights/i;
		const found = [];
		const seen = new Set();

		const add = (rawHref, label) => {
			if (!rawHref || rawHref.startsWith("#") || /^(javascript|mailto):/i.test(rawHref)) return;
			let abs;
			try {
				abs = new URL(rawHref.replace(/&amp;/g, "&").trim(), baseUrl).href;
			} catch (e) { return; }
			if (excludeNonSi && excludeRe.test((label || "") + " " + abs)) return;

			let ext = null;
			if (/\.pdf(?:[?#&]|$)|\/article-supplement\/\d+\/pdf\/|[?&]file=[^&]+\.pdf(?:&|$)/i.test(abs)) ext = "pdf";
			else if (/\.docx(?:[?#&]|$)|\/article-supplement\/\d+\/docx\/|[?&]file=[^&]+\.docx(?:&|$)/i.test(abs)) ext = "docx";
			else if (/\.doc(?:[?#&]|$)|\/article-supplement\/\d+\/doc\/|[?&]file=[^&]+\.doc(?:&|$)/i.test(abs)) ext = "doc";
			if (!ext) return;
			if (seen.has(abs)) return;
			seen.add(abs);
			found.push({ url: abs, ext, label: label || "" });
		};

		// Fast regex pass FIRST (<5ms even on 5MB Snapshot HTMLs without freezing the UI thread)
		const fastPatterns = [
			/(?:href\s*=\s*["']?)(\/action\/downloadSupplement\?[^"'\s<>]+|https?:\/\/[^"'\s<>]+\/action\/downloadSupplement\?[^"'\s<>]+|\/doi\/suppl\/[^"'\s<>]+\/suppl_file\/[^"'\s<>]+)/gi,
			/(?:href\s*=\s*["']?)((?:https?:\/\/[^"'\s<>]+)?\/article-supplement\/\d+\/(?:pdf|docx?)\/[^"'\s<>]+)/gi,
			/(?:href\s*=\s*["']?)(https?:\/\/static-content\.springer\.com\/esm\/[^"'\s<>]+MOESM[^"'\s<>]+)/gi,
			/(?:href\s*=\s*["']?)((?:https?:\/\/[^"'\s<>]+)?\/doi\/suppl\/[^"'\s<>]+\.(?:pdf|docx?)(?:[?#][^"'\s<>]*)?)/gi,
			/(?:href\s*=\s*["']?)(https?:\/\/[^"'\s<>]*rsc\.org\/suppdata\/[^"'\s<>]+)/gi,
			/(?:href\s*=\s*["']?)(https?:\/\/ars\.els-cdn\.com\/content\/image\/[^"'\s<>]*mmc\d+\.(?:pdf|docx?)[^"'\s<>]*)/gi
		];
		for (const re of fastPatterns) {
			let m;
			while ((m = re.exec(html)) !== null) {
				const ctxSlice = html.slice(Math.max(0, m.index - 80), m.index + m[0].length + 220).replace(/<[^>]+>/g, " ");
				add(m[1], ctxSlice);
			}
		}

		if (!found.length) {
			const eidRegex = /1-s2\.0-[A-Z0-9]+-mmc\d+\.(?:pdf|docx?)/gi;
			let m;
			while ((m = eidRegex.exec(html)) !== null) {
				const ctxSlice = html.slice(Math.max(0, m.index - 80), m.index + m[0].length + 220).replace(/<[^>]+>/g, " ");
				add("https://ars.els-cdn.com/content/image/" + m[0], ctxSlice);
			}
		}

		if (!found.length && html.length <= 1500000) {
			const doc = new DOMParser().parseFromString(html, "text/html");
			const selectors = [
				'a[href*="/action/downloadSupplement"]',
				'.dataSuppLink a[href]',
				'a[href*="/article-supplement/"]',
				'a[href*="/doi/suppl/"]',
				'a[href*="/suppl_file/"]',
				'a[data-test="supp-info-link"][href]',
				'a[href*="MOESM"][href]',
				'.e-component a.download-link[href]',
				'a[href*="ars.els-cdn.com"][href*="mmc"][href]',
				'.list__item-link[href]'
			];
			for (const a of doc.querySelectorAll(selectors.join(", "))) {
				const txt = (a.textContent || "") + " " + (a.parentElement?.textContent || "").slice(0, 180);
				add(a.getAttribute("href") || a.href, txt);
			}
		}

		const pdfs = found.filter(c => c.ext === "pdf");
		if (pdfs.length) return pdfs;
		return found.filter(c => c.ext === "docx" || c.ext === "doc");
	}

	function extractWileySupplUrl(html, baseUrl, doi) {
		const origin = (() => {
			try {
				const u = new URL(baseUrl || "");
				if (/onlinelibrary\.wiley\.com$/i.test(u.hostname)) return u.origin;
			} catch (_) {}
			return "https://onlinelibrary.wiley.com";
		})();

		if (html) {
			const m = html.match(/data-suppl\s*=\s*["']([^"']+)["']/i);
			if (m && m[1]) {
				try {
					return new URL(m[1].replace(/&amp;/g, "&").split("?")[0], origin + "/").href;
				} catch (_) {}
			}
		}
		const cleanDoi = String(doi || "").trim();
		if (cleanDoi) {
			return `${origin}/doi/suppl/${cleanDoi}`;
		}
		const mUrl = String(baseUrl || "").match(/onlinelibrary\.wiley\.com\/doi\/(?:(?:abs|full|epdf|pdf|pdfdirect)\/)?(10\.[^?#]+)/i);
		if (mUrl && mUrl[1]) {
			return `${origin}/doi/suppl/${mUrl[1]}`;
		}
		return null;
	}

	function extractElsevierPii(url) {
		const s = String(url || "");
		if (!/(?:elsevier\.com|sciencedirect\.com|cell\.com)/i.test(s)) return null;
		const m = s.match(/(?:\/pii\/|\/(?:abstract|fulltext)\/)([SB][0-9A-Z()-]{15,24})/i);
		if (!m || !m[1]) return null;
		const normalized = m[1].replace(/[^0-9A-Z]/gi, "").toUpperCase();
		return normalized.length >= 16 ? normalized : null;
	}

	function buildNatureCdnUrl(doi, url) {
		const src = String(doi || "") + " " + String(url || "");
		const m = src.match(/s(\d{5})-(\d{3})-(\d{4,6})-([a-z0-9])/i);
		if (!m) return null;
		const journal = m[1];
		const yr3 = m[2];
		const year = yr3.startsWith("0") ? ("20" + yr3.slice(1)) : ("2" + yr3);
		const num = String(parseInt(m[3], 10));
		const fullId = `s${journal}-${yr3}-${m[3]}-${m[4].toLowerCase()}`;
		return `https://static-content.springer.com/esm/art%3A10.1038%2F${fullId}/MediaObjects/${journal}_${year}_${num}_MOESM1_ESM.pdf`;
	}

	async function probeDirectUrl(url, expectedExt, batchCtx) {
		if (batchCtx?.cancelled) return null;
		let cancelReq = null;
		try {
			const resp = await Zotero.HTTP.request("HEAD", url, {
				timeout: 15000,
				successCodes: false,
				cancellerReceiver: (fn) => {
					cancelReq = fn;
					batchCtx?.activeCancellers.add(fn);
				}
			});
			if (resp.status >= 200 && resp.status < 300) {
				const ct = String(resp.getResponseHeader?.("Content-Type") || "").toLowerCase();
				if (!ct.includes("text/html")) {
					return { url, ext: expectedExt, label: "Direct CDN" };
				}
			}
		} catch (_) {
		} finally {
			if (cancelReq) batchCtx?.activeCancellers.delete(cancelReq);
		}
		return null;
	}

	function detectBinarySiKind(bytes, extHint) {
		if (!bytes || bytes.byteLength < 8) return null;
		if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
			return "pdf";
		}
		if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
			return "docx";
		}
		if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
			return "doc";
		}
		const head = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart().toLowerCase();
		if (head.startsWith("<!doc") || head.startsWith("<html") || head.startsWith("<?xml")) {
			return null;
		}
		return extHint || null;
	}

	async function downloadBinaryWithStallGuard(url, referrerUrl, { stallMs = 25000, maxTotalMs = 180000, onProgress = null, batchCtx = null } = {}) {
		if (batchCtx?.cancelled) return { status: 0, bytes: null, reason: "cancelled" };

		let cancelFn = null;
		let stallTimer = null;
		let lastLoaded = -1;
		let stalled = false;

		const armStallTimer = () => {
			if (stallTimer) clearTimeout(stallTimer);
			stallTimer = setTimeout(() => {
				stalled = true;
				try { cancelFn?.(); } catch (_) {}
			}, stallMs);
		};

		try {
			armStallTimer();
			const xhr = await Zotero.HTTP.request("GET", url, {
				responseType: "arraybuffer",
				timeout: maxTotalMs,
				successCodes: false,
				headers: {
					"Accept": "application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/octet-stream,*/*;q=0.8",
					"Referer": referrerUrl || url
				},
				cancellerReceiver: (fn) => {
					cancelFn = fn;
					batchCtx?.activeCancellers.add(fn);
				},
				requestObserver: (req) => {
					try {
						req.addEventListener("progress", (ev) => {
							if (ev.loaded > lastLoaded) {
								lastLoaded = ev.loaded;
								armStallTimer();
								try { onProgress?.(ev.loaded, ev.lengthComputable ? ev.total : 0); } catch (_) {}
							}
						});
					} catch (_) {}
				}
			});
			const u8 = xhr.response ? new Uint8Array(xhr.response) : null;
			return { status: xhr.status || 0, bytes: u8, reason: "ok" };
		} catch (e) {
			return { status: 0, bytes: null, reason: stalled ? "stalled" : "error", error: e };
		} finally {
			if (stallTimer) clearTimeout(stallTimer);
			if (cancelFn) batchCtx?.activeCancellers.delete(cancelFn);
		}
	}

	async function downloadAndAttachSi(item, target, referrerUrl, { onProgress = null, batchCtx = null } = {}) {
		if (batchCtx?.cancelled) return false;
		const host = getHostSafe(target.url);
		if (host) {
			try { Zotero.VersionHeader?.registerPlainUAHost?.(host); } catch (_) {}
		}

		const jobDir = PathUtils.join(getCacheDir(), `fetch_${item.id}_${Date.now()}`);
		await IOUtils.makeDirectory(jobDir, { ignoreExisting: true });
		try {
			let dl = await downloadBinaryWithStallGuard(target.url, referrerUrl, {
				stallMs: 30000,
				maxTotalMs: 240000,
				onProgress,
				batchCtx
			});
			if (!batchCtx?.cancelled && (!dl.bytes || dl.status < 200 || dl.status >= 400) && (dl.reason === "stalled" || dl.reason === "error")) {
				await Zotero.Promise.delay(800);
				dl = await downloadBinaryWithStallGuard(target.url, referrerUrl, {
					stallMs: 30000,
					maxTotalMs: 240000,
					onProgress,
					batchCtx
				});
			}
			if (batchCtx?.cancelled) return false;

			let u8 = dl.bytes;
			let kind = (dl.status >= 200 && dl.status < 400 && u8 && u8.byteLength >= 500)
				? detectBinarySiKind(u8, target.ext)
				: null;

			// If direct binary download failed on a Word file (e.g. publisher blocked without cookies), fall back to curl downloadWordFile
			if ((!kind || (kind !== "docx" && kind !== "doc")) && (target.ext === "docx" || target.ext === "doc")) {
				const tempWord = PathUtils.join(jobDir, `temp_dl.${target.ext}`);
				try {
					const dlPath = await downloadWordFile(target.url, referrerUrl, tempWord);
					if (dlPath && (await IOUtils.exists(dlPath))) {
						u8 = await IOUtils.read(dlPath);
						kind = detectBinarySiKind(u8, target.ext);
					}
				} catch (_) {}
			}

			if (u8 && kind === "pdf") {
				const pdfFile = PathUtils.join(jobDir, "Supporting Information PDF.pdf");
				await IOUtils.write(pdfFile, u8);
				await Zotero.Attachments.importFromFile({
					file: pdfFile,
					parentItemID: item.id,
					libraryID: item.libraryID,
					title: "Supporting Information PDF",
					contentType: "application/pdf"
				});
				return true;
			}

			if (u8 && (kind === "docx" || kind === "doc")) {
				const srcFile = PathUtils.join(jobDir, `Supporting Information.${kind}`);
				await IOUtils.write(srcFile, u8);
				if (getPref("convertDocxToPdf")) {
					const outPdf = PathUtils.join(jobDir, "Supporting Information PDF.pdf");
					try {
						await runPsDocxToPdf(srcFile, outPdf);
						if (await IOUtils.exists(outPdf)) {
							await Zotero.Attachments.importFromFile({
								file: outPdf,
								parentItemID: item.id,
								libraryID: item.libraryID,
								title: "Supporting Information PDF",
								contentType: "application/pdf"
							});
							return true;
						}
					} catch (convErr) {
						Zotero.logError(convErr);
					}
				}
				await Zotero.Attachments.importFromFile({
					file: srcFile,
					parentItemID: item.id,
					libraryID: item.libraryID,
					title: "Supporting Information PDF"
				});
				return true;
			}

			return false;
		} finally {
			try { await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }); } catch (_) {}
		}
	}

	function isSiTitleOrName(title, filePath) {
		const t = String(title || "").trim();
		const f = String(filePath || "").trim();
		if (/^Full Text \+ SI PDF$/i.test(t)) return false;
		return /Supporting Information|Supplemental Information|Supplementary Information|\bSI\s*PDF\b|(?:^|[_\-\s])(?:MOESM\d+|mmc\d+|suppl?_\d+)/i.test(t + " " + f);
	}

	async function inspectItemAttachmentState(item) {
		const state = {
			hasMainPdf: false,
			hasSi: false,
			mainPdfAtt: null,
			siPdfAtts: [],
			mergedPdfAtt: null,
			wordSiAtts: []
		};
		if (!item || !item.isRegularItem?.()) return state;

		for (const id of item.getAttachments()) {
			const att = Zotero.Items.get(id);
			if (!att || att.deleted || !att.isAttachment?.()) continue;
			const title = String(att.getField("title") || "").trim();
			const fp = await att.getFilePathAsync();
			if (!fp || !(await IOUtils.exists(fp))) continue;
			let stat = null;
			try { stat = await IOUtils.stat(fp); } catch (_) {}
			if (!stat || stat.size < 500) continue;

			if (isWordAttachment(att)) {
				state.wordSiAtts.push(att);
				state.hasSi = true;
				continue;
			}

			const isPdf = !!(att.isPDFAttachment?.() || /\.pdf$/i.test(fp));
			if (!isPdf) continue;

			if (/^Full Text \+ SI PDF$/i.test(title)) {
				state.mergedPdfAtt = att;
				state.hasSi = true;
				continue;
			}

			if (isSiTitleOrName(title, PathUtils.filename(fp))) {
				state.siPdfAtts.push(att);
				state.hasSi = true;
				continue;
			}

			if (!state.mainPdfAtt || /^Full Text PDF$/i.test(title)) {
				state.mainPdfAtt = att;
				state.hasMainPdf = true;
			}
		}

		// Check if mainPdfAtt already has merged SI marker in its tail/outlines
		if (state.mainPdfAtt && !state.hasSi) {
			try {
				const fp = await state.mainPdfAtt.getFilePathAsync();
				const raw = await IOUtils.read(fp);
				const txt = new TextDecoder("latin1").decode(raw);
				if (txt.includes("Supporting Information [SI-Auto-Attach]")) {
					state.hasSi = true;
				}
			} catch (_) {}
		}

		return state;
	}

	function canMergeItem(item) {
		if (!item || !item.isRegularItem?.()) return false;
		let hasMain = false;
		let hasSi = false;
		for (const id of item.getAttachments()) {
			const att = Zotero.Items.get(id);
			if (!att || att.deleted || !att.isAttachment?.()) continue;
			const title = String(att.getField?.("title") || "").trim();
			if (/^Full Text \+ SI PDF$/i.test(title)) continue;
			if (isWordAttachment(att)) {
				hasSi = true;
				continue;
			}
			const fp = att.getFilePath?.() || "";
			if (att.isPDFAttachment?.() || /\.pdf$/i.test(fp)) {
				if (isSiTitleOrName(title, fp)) hasSi = true;
				else hasMain = true;
			}
		}
		return hasMain && hasSi;
	}

	async function getPdfMergerEngine() {
		if (_pdfMergerEngine) return _pdfMergerEngine;

		let workerCode = "";
		if (Zotero.File?.getResourceAsync) {
			workerCode = await Zotero.File.getResourceAsync("resource://zotero/document-worker/worker.js");
		} else {
			const { NetUtil } = ChromeUtils.importESModule("resource://gre/modules/NetUtil.sys.mjs");
			workerCode = await new Promise((resolve, reject) => {
				NetUtil.asyncFetch(
					{ uri: "resource://zotero/document-worker/worker.js", loadUsingSystemPrincipal: true },
					(inputStream, status) => {
						if (!Components.isSuccessCode(status)) {
							return reject(new Error("Failed to load Zotero document-worker: " + status));
						}
						try {
							const chunks = [];
							while (true) {
								const avail = inputStream.available();
								if (!avail) break;
								chunks.push(NetUtil.readInputStreamToString(inputStream, avail, { charset: "UTF-8" }));
							}
							resolve(chunks.join(""));
						} catch (e) {
							reject(e);
						}
					}
				);
			});
		}

		const target = "async function deletePages(buf, pageIndexes, password) {";
		if (!workerCode || !workerCode.includes(target)) {
			throw new Error("PDFAssembler anchor not found in document-worker");
		}

		const injected = `
exports.__mergePDFBuffers = async function(buffers) {
	buffers = buffers.map(b => new Uint8Array(b));
	let basePdf = new PDFAssembler();
	await basePdf.init(buffers[0], "");
	let baseStruct = await basePdf.getPDFStructure();
	if (baseStruct["/Info"]?.["/SIAutoAttachMerged"] === "(true)" ||
		baseStruct["/Root"]?.["/Outlines"]?.["/Last"]?.["/Title"] === "(Supporting Information [SI-Auto-Attach])") {
		return { alreadyMerged: true, bytes: null };
	}
	let mainKids = baseStruct["/Root"]?.["/Pages"]?.["/Kids"] || [];
	let firstMainPage = mainKids[0];
	let firstSiPage = null;
	for (let i = 1; i < buffers.length; i++) {
		let nextPdf = new PDFAssembler();
		await nextPdf.init(buffers[i], "");
		let nextStruct = await nextPdf.getPDFStructure();
		let nextKids = nextStruct["/Root"]?.["/Pages"]?.["/Kids"] || [];
		if (!firstSiPage && nextKids.length) firstSiPage = nextKids[0];
		for (let page of nextKids) {
			baseStruct["/Root"]["/Pages"]["/Kids"].push(page);
		}
	}
	delete baseStruct["/Root"]["/PageLabels"];
	if (!baseStruct["/Info"]) baseStruct["/Info"] = { num: 0, gen: 0 };
	if (typeof baseStruct["/Info"].num !== "number") baseStruct["/Info"].num = 0;
	if (typeof baseStruct["/Info"].gen !== "number") baseStruct["/Info"].gen = 0;
	baseStruct["/Info"]["/SIAutoAttachMerged"] = "(true)";
	try {
		if (firstMainPage && firstSiPage) {
			const existingOutlines = baseStruct["/Root"]["/Outlines"];
			if (existingOutlines && existingOutlines["/Last"] && typeof existingOutlines["/Last"] === "object") {
				if (typeof existingOutlines.num !== "number") existingOutlines.num = 0;
				if (typeof existingOutlines.gen !== "number") existingOutlines.gen = 0;
				if (typeof existingOutlines["/Last"].num !== "number") existingOutlines["/Last"].num = 0;
				if (typeof existingOutlines["/Last"].gen !== "number") existingOutlines["/Last"].gen = 0;
				const siOutline = {
					num: 0,
					gen: 0,
					"/Title": "(Supporting Information [SI-Auto-Attach])",
					"/Parent": existingOutlines,
					"/Prev": existingOutlines["/Last"],
					"/Dest": [firstSiPage, "/XYZ", null, null, null]
				};
				existingOutlines["/Last"]["/Next"] = siOutline;
				existingOutlines["/Last"] = siOutline;
				if (typeof existingOutlines["/Count"] === "number") {
					existingOutlines["/Count"] += 1;
				}
			} else {
				const outlines = { num: 0, gen: 0, "/Type": "/Outlines", "/Count": 2 };
				const mainOutline = {
					num: 0,
					gen: 0,
					"/Title": "(Full Text)",
					"/Parent": outlines,
					"/Dest": [firstMainPage, "/XYZ", null, null, null]
				};
				const siOutline = {
					num: 0,
					gen: 0,
					"/Title": "(Supporting Information [SI-Auto-Attach])",
					"/Parent": outlines,
					"/Prev": mainOutline,
					"/Dest": [firstSiPage, "/XYZ", null, null, null]
				};
				mainOutline["/Next"] = siOutline;
				outlines["/First"] = mainOutline;
				outlines["/Last"] = siOutline;
				baseStruct["/Root"]["/Outlines"] = outlines;
			}
		}
	} catch (_) {}
	const bytes = await basePdf.assemblePdf("Uint8Array");
	return { alreadyMerged: false, bytes };
};
` + target;

		const holder = {};
		const fn = new Function(
			"self",
			"exports",
			"module",
			"define",
			"PDFJSDev",
			"DOMMatrix",
			workerCode.replace(target, injected)
		);
		fn(
			undefined,
			holder,
			undefined,
			undefined,
			{ test: (k) => k === "SKIP_BABEL", eval: () => ({}) },
			class {}
		);
		_pdfMergerEngine = holder.__mergePDFBuffers;
		return _pdfMergerEngine;
	}

	async function reloadOpenReadersForAttachment(attItemID) {
		try {
			for (const reader of (Zotero.Reader?._readers || [])) {
				if (reader && reader.itemID === attItemID && typeof reader.reload === "function") {
					await reader.reload();
				}
			}
		} catch (e) {
			Zotero.debug("SIAutoAttach reader reload error: " + e);
		}
	}

	async function mergeItemMainAndSiPdf(parentItem, { modeOverride = null } = {}) {
		if (!parentItem || !parentItem.isRegularItem?.()) return { status: "missing" };

		// First convert any unconverted Word SI attachments to PDF so they can be merged
		for (const id of parentItem.getAttachments()) {
			const att = Zotero.Items.get(id);
			if (att && isWordAttachment(att)) {
				await convertDocxAttachment(att, true);
			}
		}

		const state = await inspectItemAttachmentState(parentItem);
		if (!state.mainPdfAtt || !state.siPdfAtts.length) {
			return { status: "missing" };
		}

		const mode = modeOverride || String(getPref("mergeMode") || "separate");
		const mainPath = await state.mainPdfAtt.getFilePathAsync();
		if (!mainPath || !(await IOUtils.exists(mainPath))) return { status: "missing" };

		const buffers = [await IOUtils.read(mainPath)];
		const seenSiTitles = new Set();
		const seenSiFingerprints = new Set();
		for (const siAtt of state.siPdfAtts) {
			const siTitle = String(siAtt.getField("title") || "").trim().toLowerCase();
			// Guard against duplicate SI saved simultaneously by Connector and post-save fallback
			if (siTitle === "supporting information pdf" && seenSiTitles.has(siTitle)) {
				continue;
			}
			const siPath = await siAtt.getFilePathAsync();
			if (siPath && await IOUtils.exists(siPath)) {
				const bytes = await IOUtils.read(siPath);
				const fp = `${bytes.byteLength}_${bytes[0]}_${bytes[Math.min(100, bytes.byteLength - 1)]}_${bytes[bytes.byteLength - 1]}`;
				if (seenSiFingerprints.has(fp)) continue;
				seenSiFingerprints.add(fp);
				if (siTitle) seenSiTitles.add(siTitle);
				buffers.push(bytes);
			}
		}
		if (buffers.length < 2) return { status: "missing" };

		const merger = await getPdfMergerEngine();
		const res = await merger(buffers);

		if (mode === "separate") {
			if (res.alreadyMerged) {
				return { status: "already_merged" };
			}
			const jobDir = PathUtils.join(getCacheDir(), `merge_${parentItem.id}_${Date.now()}`);
			await IOUtils.makeDirectory(jobDir, { ignoreExisting: true });
			try {
				const outPdf = PathUtils.join(jobDir, "Full Text + SI PDF.pdf");
				await IOUtils.write(outPdf, res.bytes);
				if (state.mergedPdfAtt) {
					try { await state.mergedPdfAtt.eraseTx(); } catch (_) {}
				}
				await Zotero.Attachments.importFromFile({
					file: outPdf,
					parentItemID: parentItem.id,
					libraryID: parentItem.libraryID,
					title: "Full Text + SI PDF",
					contentType: "application/pdf"
				});
				return { status: "merged" };
			} finally {
				try { await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }); } catch (_) {}
			}
		}

		// mode === "append_keep_si" or "single"
		if (res.alreadyMerged) {
			if (mode === "single") {
				for (const siAtt of state.siPdfAtts) {
					try { await siAtt.eraseTx(); } catch (_) {}
				}
			}
			return { status: "already_merged" };
		}

		await IOUtils.write(mainPath, res.bytes);
		const storageDir = PathUtils.parent(mainPath);
		for (const cacheFile of [".zotero-ft-cache", ".zotero-sdt-cache", ".zotero-ft-info"]) {
			try {
				await IOUtils.remove(PathUtils.join(storageDir, cacheFile), { ignoreAbsent: true });
			} catch (_) {}
		}
		await reloadOpenReadersForAttachment(state.mainPdfAtt.id);
		try {
			await Zotero.Fulltext?.indexItems?.([state.mainPdfAtt.id], { force: true });
		} catch (_) {}
		try {
			await Zotero.Notifier.trigger("modify", "item", [state.mainPdfAtt.id]);
		} catch (_) {}

		if (mode === "single") {
			for (const siAtt of state.siPdfAtts) {
				try { await siAtt.eraseTx(); } catch (_) {}
			}
		}
		return { status: "merged" };
	}

	async function mergeSelectedItemsPdfs(items) {
		const icon = `${_ctx.rootURI}content/icons/favicon.svg`;
		const pw = new Zotero.ProgressWindow({ closeOnClick: true });
		pw.changeHeadline("SI Auto-Attach 拼接正文与支撑文献");
		const prog = new pw.ItemProgress(icon, `正在拼接 ${items.length} 篇文献的正文与 SI PDF...`);
		pw.show();

		let merged = 0;
		let skipped = 0;
		let missing = 0;
		let failed = 0;

		for (let i = 0; i < items.length; i++) {
			const item = items[i];
			try {
				const shortTitle = String(item.getField("title") || "").slice(0, 24);
				prog.setText(`正在拼接 (${i + 1}/${items.length})：${shortTitle}...`);
				const res = await mergeItemMainAndSiPdf(item);
				if (res.status === "merged") merged++;
				else if (res.status === "already_merged") skipped++;
				else missing++;
			} catch (e) {
				Zotero.logError(e);
				failed++;
			}
			await Zotero.Promise.delay(20);
		}

		prog.setProgress(100);
		prog.setText(`完成：已拼接 ${merged} · 已是合并版跳过 ${skipped} · 缺少正文或SI ${missing}${failed ? " · 失败 " + failed : ""}`);
		pw.startCloseTimer(4500);
	}

	function normalizeRemoteFetchEndpoint(rawUrl) {
		const trimmed = String(rawUrl || "").trim();
		if (!trimmed) return "";
		try {
			const u = new URL(trimmed);
			if (!u.pathname || u.pathname === "/") {
				u.pathname = "/api/v1/fetch";
			}
			return u.href;
		} catch (_) {
			return trimmed;
		}
	}

	function buildRemoteAuthHeaders(keyOverride) {
		const raw = keyOverride !== undefined ? keyOverride : getPref("remoteApiKey");
		const apiKey = String(raw || "").trim();
		const headers = {};
		if (apiKey) {
			headers["Authorization"] = /^Bearer\s+/i.test(apiKey) ? apiKey : `Bearer ${apiKey}`;
			headers["X-API-Key"] = apiKey.replace(/^Bearer\s+/i, "");
		}
		return headers;
	}

	function detectPublisherTag(url, doi) {
		const s = (String(url || "") + " " + String(doi || "")).toLowerCase();
		if (s.includes("wiley.com") || s.includes("10.1002/")) return "wiley";
		if (s.includes("pubs.acs.org") || s.includes("10.1021/")) return "acs";
		if (s.includes("rsc.org") || s.includes("10.1039/")) return "rsc";
		if (s.includes("nature.com") || s.includes("10.1038/")) return "nature";
		if (s.includes("springer.com") || s.includes("10.1007/")) return "springer";
		if (s.includes("sciencedirect.com") || s.includes("elsevier.com") || s.includes("10.1016/")) return "elsevier";
		if (s.includes("cell.com")) return "cell";
		if (s.includes("science.org") || s.includes("10.1126/")) return "science";
		return "unknown";
	}

	function decodeBase64ToBytes(b64) {
		const cleaned = String(b64 || "").replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
		const binStr = atob(cleaned);
		const out = new Uint8Array(binStr.length);
		for (let i = 0; i < binStr.length; i++) {
			out[i] = binStr.charCodeAt(i);
		}
		return out;
	}

	async function saveRemoteEntryToAttachment(item, entry, defaultTitle, baseEndpointUrl, { batchCtx = null, onProgress = null } = {}) {
		if (!entry || batchCtx?.cancelled) return false;
		const obj = typeof entry === "string" ? { url: entry } : entry;
		const title = String(obj.title || defaultTitle || "Supporting Information PDF").trim();
		const extHint = String(obj.ext || "").toLowerCase().replace(/^\./, "") || (
			/\.docx(?:$|[?#])/i.test(obj.url || obj.filename || "") ? "docx" :
			/\.doc(?:$|[?#])/i.test(obj.url || obj.filename || "") ? "doc" : "pdf"
		);

		let bytes = null;
		if (obj.base64) {
			try {
				bytes = decodeBase64ToBytes(obj.base64);
			} catch (e) {
				Zotero.logError(e);
			}
		} else if (obj.url) {
			let resolvedUrl = obj.url;
			try {
				resolvedUrl = new URL(obj.url, baseEndpointUrl).href;
			} catch (_) {}

			let sameOriginAsRemote = false;
			try {
				sameOriginAsRemote = new URL(resolvedUrl).origin === new URL(baseEndpointUrl).origin;
			} catch (_) {}

			const extraHeaders = sameOriginAsRemote ? buildRemoteAuthHeaders() : {};
			let cancelFn = null;
			try {
				const xhr = await Zotero.HTTP.request("GET", resolvedUrl, {
					responseType: "arraybuffer",
					timeout: 180000,
					successCodes: false,
					headers: {
						"Accept": "application/pdf,application/octet-stream,*/*;q=0.8",
						...extraHeaders
					},
					cancellerReceiver: (fn) => {
						cancelFn = fn;
						batchCtx?.activeCancellers.add(fn);
					},
					requestObserver: (req) => {
						try {
							req.addEventListener("progress", (ev) => {
								try { onProgress?.(ev.loaded, ev.lengthComputable ? ev.total : 0); } catch (_) {}
							});
						} catch (_) {}
					}
				});
				if (xhr.status >= 200 && xhr.status < 400 && xhr.response) {
					bytes = new Uint8Array(xhr.response);
				}
			} catch (e) {
				Zotero.debug("SIAutoAttach remote file download failed: " + e);
			} finally {
				if (cancelFn) batchCtx?.activeCancellers.delete(cancelFn);
			}
		}

		if (!bytes || bytes.byteLength < 500 || batchCtx?.cancelled) return false;
		const kind = detectBinarySiKind(bytes, extHint);
		if (!kind) return false;

		// Re-check attachment state right before import to prevent racing Connector uploads
		try {
			const freshState = await inspectItemAttachmentState(item);
			if (/^Full Text PDF$/i.test(title) && freshState.hasMainPdf) return true;
			if (/^Supporting Information PDF$/i.test(title) && freshState.hasSi) return true;
		} catch (_) {}

		const jobDir = PathUtils.join(getCacheDir(), `remote_${item.id}_${Date.now()}`);
		await IOUtils.makeDirectory(jobDir, { ignoreExisting: true });
		try {
			if (kind === "pdf") {
				const safeName = title.replace(/[\\/:*?"<>|]/g, "_") + ".pdf";
				const pdfFile = PathUtils.join(jobDir, safeName);
				await IOUtils.write(pdfFile, bytes);
				await Zotero.Attachments.importFromFile({
					file: pdfFile,
					parentItemID: item.id,
					libraryID: item.libraryID,
					title,
					contentType: "application/pdf"
				});
				return true;
			}

			if (kind === "docx" || kind === "doc") {
				const srcFile = PathUtils.join(jobDir, `Supporting Information.${kind}`);
				await IOUtils.write(srcFile, bytes);
				if (getPref("convertDocxToPdf")) {
					const outPdf = PathUtils.join(jobDir, "Supporting Information PDF.pdf");
					try {
						await runPsDocxToPdf(srcFile, outPdf);
						if (await IOUtils.exists(outPdf)) {
							await Zotero.Attachments.importFromFile({
								file: outPdf,
								parentItemID: item.id,
								libraryID: item.libraryID,
								title,
								contentType: "application/pdf"
							});
							return true;
						}
					} catch (e) {
						Zotero.logError(e);
					}
				}
				await Zotero.Attachments.importFromFile({
					file: srcFile,
					parentItemID: item.id,
					libraryID: item.libraryID,
					title
				});
				return true;
			}
			return false;
		} finally {
			try { await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }); } catch (_) {}
		}
	}

	async function fetchViaRemoteServer(item, { needFullText = false, needSi = true, candidateSiUrls = [], batchCtx = null, onProgress = null } = {}) {
		if (batchCtx?.cancelled) return { fullTextAdded: false, siAdded: false };
		if (!getPref("remoteFallbackEnabled")) return { fullTextAdded: false, siAdded: false };

		const endpoint = normalizeRemoteFetchEndpoint(getPref("remoteServerUrl"));
		if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
			return { fullTextAdded: false, siAdded: false };
		}

		const doi = String(item.getField("DOI") || "").trim();
		const url = String(item.getField("url") || "").trim();
		const title = String(item.getField("title") || "").trim();
		const publicationTitle = String(item.getField("publicationTitle") || "").trim();
		const payload = {
			doi,
			url,
			title,
			publicationTitle,
			publisher: detectPublisherTag(url, doi),
			needFullText: !!needFullText,
			needSi: !!needSi,
			candidateSiUrls: Array.isArray(candidateSiUrls) ? candidateSiUrls : []
		};

		let cancelFn = null;
		let resp = null;
		try {
			resp = await Zotero.HTTP.request("POST", endpoint, {
				body: JSON.stringify(payload),
				responseType: "arraybuffer",
				timeout: 180000,
				successCodes: false,
				headers: {
					"Content-Type": "application/json",
					"Accept": "application/json,application/pdf,application/octet-stream,*/*;q=0.8",
					...buildRemoteAuthHeaders()
				},
				cancellerReceiver: (fn) => {
					cancelFn = fn;
					batchCtx?.activeCancellers.add(fn);
				}
			});
		} catch (e) {
			Zotero.debug("SIAutoAttach remote server request failed: " + e);
			return { fullTextAdded: false, siAdded: false };
		} finally {
			if (cancelFn) batchCtx?.activeCancellers.delete(cancelFn);
		}

		if (!resp || resp.status < 200 || resp.status >= 400 || !resp.response || batchCtx?.cancelled) {
			return { fullTextAdded: false, siAdded: false };
		}

		const rawBytes = new Uint8Array(resp.response);
		if (!rawBytes.byteLength) return { fullTextAdded: false, siAdded: false };

		const ct = String(resp.getResponseHeader?.("Content-Type") || "").toLowerCase();
		const directBinKind = (!ct.includes("application/json") && !ct.includes("text/"))
			? detectBinarySiKind(rawBytes, null)
			: null;

		// Case 1: Server returned binary PDF/Word stream directly
		if (directBinKind) {
			const attTypeHeader = String(resp.getResponseHeader?.("X-Attachment-Type") || "").toLowerCase();
			const isFullText = attTypeHeader === "fulltext" || (needFullText && !needSi);
			const defaultTitle = isFullText ? "Full Text PDF" : "Supporting Information PDF";
			const jobDir = PathUtils.join(getCacheDir(), `remote_bin_${item.id}_${Date.now()}`);
			await IOUtils.makeDirectory(jobDir, { ignoreExisting: true });
			try {
				if (directBinKind === "pdf") {
					const pdfFile = PathUtils.join(jobDir, defaultTitle + ".pdf");
					await IOUtils.write(pdfFile, rawBytes);
					await Zotero.Attachments.importFromFile({
						file: pdfFile,
						parentItemID: item.id,
						libraryID: item.libraryID,
						title: defaultTitle,
						contentType: "application/pdf"
					});
					return { fullTextAdded: isFullText, siAdded: !isFullText };
				}
				if (directBinKind === "docx" || directBinKind === "doc") {
					const srcFile = PathUtils.join(jobDir, `Supporting Information.${directBinKind}`);
					await IOUtils.write(srcFile, rawBytes);
					if (getPref("convertDocxToPdf")) {
						const outPdf = PathUtils.join(jobDir, defaultTitle + ".pdf");
						await runPsDocxToPdf(srcFile, outPdf);
						if (await IOUtils.exists(outPdf)) {
							await Zotero.Attachments.importFromFile({
								file: outPdf,
								parentItemID: item.id,
								libraryID: item.libraryID,
								title: defaultTitle,
								contentType: "application/pdf"
							});
							return { fullTextAdded: isFullText, siAdded: !isFullText };
						}
					}
					await Zotero.Attachments.importFromFile({
						file: srcFile,
						parentItemID: item.id,
						libraryID: item.libraryID,
						title: defaultTitle
					});
					return { fullTextAdded: isFullText, siAdded: !isFullText };
				}
			} finally {
				try { await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }); } catch (_) {}
			}
			return { fullTextAdded: false, siAdded: false };
		}

		// Case 2: Server returned JSON payload
		let parsed = null;
		try {
			const jsonText = new TextDecoder("utf-8").decode(rawBytes);
			parsed = JSON.parse(jsonText);
		} catch (e) {
			Zotero.debug("SIAutoAttach remote server invalid JSON: " + e);
			return { fullTextAdded: false, siAdded: false };
		}

		const root = (parsed && typeof parsed.data === "object" && !Array.isArray(parsed.data)) ? parsed.data : parsed;
		if (!root) return { fullTextAdded: false, siAdded: false };

		let fullTextAdded = false;
		let siAdded = false;

		if (needFullText) {
			const ftEntry = root.fullText || root.full_text
				|| (root.fullTextUrl || root.full_text_url || root.pdfUrl ? { url: root.fullTextUrl || root.full_text_url || root.pdfUrl } : null)
				|| (root.fullTextBase64 || root.full_text_base64 ? { base64: root.fullTextBase64 || root.full_text_base64 } : null);
			if (ftEntry) {
				fullTextAdded = await saveRemoteEntryToAttachment(item, ftEntry, "Full Text PDF", endpoint, { batchCtx, onProgress });
			}
		}

		if (needSi) {
			const rawSi = root.si || root.supportingInformation || root.supporting_information
				|| root.siUrls || root.si_urls
				|| (root.siUrl || root.si_url ? [root.siUrl || root.si_url] : null)
				|| (root.siBase64 || root.si_base64 ? [{ base64: root.siBase64 || root.si_base64, ext: root.siExt || "pdf" }] : null);
			const siList = Array.isArray(rawSi) ? rawSi : (rawSi ? [rawSi] : []);
			let idx = 0;
			for (const siEntry of siList) {
				idx++;
				const defaultTitle = idx === 1 ? "Supporting Information PDF" : `Supporting Information PDF (${idx})`;
				const ok = await saveRemoteEntryToAttachment(item, siEntry, defaultTitle, endpoint, { batchCtx, onProgress });
				if (ok) siAdded = true;
			}
		}

		return { fullTextAdded, siAdded };
	}

	async function hasPendingAttachmentDownloads(parentItem) {
		try {
			for (const id of parentItem.getAttachments()) {
				if (_convertingSet.has(id)) return true;
				const att = Zotero.Items.get(id);
				if (!att || att.deleted || !att.isAttachment?.()) continue;
				if (att.isSnapshotAttachment?.()) continue;
				const linkMode = att.attachmentLinkMode;
				if (linkMode === Zotero.Attachments.LINK_MODE_LINKED_URL) continue;
				const fp = await att.getFilePathAsync();
				if (!fp || !(await IOUtils.exists(fp))) return true;
				const stat = await IOUtils.stat(fp);
				if (!stat || stat.size < 500) return true;
			}
		} catch (_) {}
		return false;
	}

	async function schedulePostSaveWork(parentItem) {
		if (!parentItem || !parentItem.isRegularItem?.()) return;
		const pid = parentItem.id;
		if (!pid || _postSaveInflight.has(pid)) return;
		_postSaveInflight.add(pid);

		try {
			let triedRemote = false;
			for (let attempt = 0; attempt < 30; attempt++) {
				await Zotero.Promise.delay(1500);
				if (parentItem.deleted) return;

				if (getPref("convertDocxToPdf")) {
					for (const id of parentItem.getAttachments()) {
						const att = Zotero.Items.get(id);
						if (att) await convertDocxAttachment(att, false);
					}
				}

				const pendingDl = await hasPendingAttachmentDownloads(parentItem);
				let state = await inspectItemAttachmentState(parentItem);

				// As soon as both Main PDF and SI PDF are on disk, merge immediately!
				if (getPref("enabled") && getPref("autoMergePdf") && state.mainPdfAtt && state.siPdfAtts.length && !pendingDl) {
					const mRes = await mergeItemMainAndSiPdf(parentItem);
					if (mRes.status === "merged" || mRes.status === "already_merged") {
						return;
					}
				}

				// Wait ~18s (or ~27s if an attachment is still pending) so Connector finishes its own upload before remote fallback runs
				const readyForFallback = (!pendingDl && attempt >= 12) || attempt >= 18;
				if (readyForFallback && !triedRemote) {
					const wantRemote = !!getPref("enabled") && !!getPref("remoteFallbackEnabled") && !!getPref("remoteAutoTriggerOnSave");
					if (wantRemote && canFetchItem(parentItem)) {
						const needFullText = !state.hasMainPdf && !!getPref("remoteFetchFullText");
						const needSi = !state.hasSi && !!getPref("includeSi");
						if (needFullText || needSi) {
							triedRemote = true;
							await fetchViaRemoteServer(parentItem, {
								needFullText,
								needSi
							});
							state = await inspectItemAttachmentState(parentItem);
							if (getPref("enabled") && getPref("autoMergePdf") && state.mainPdfAtt && state.siPdfAtts.length) {
								await mergeItemMainAndSiPdf(parentItem);
							}
							return;
						}
					}
				}

				// Stop polling once settled after ~21s and remote fallback isn't needed or already ran
				if (attempt >= 14 && !pendingDl) {
					if (state.hasMainPdf && state.hasSi) {
						if (getPref("enabled") && getPref("autoMergePdf") && state.mainPdfAtt && state.siPdfAtts.length) {
							await mergeItemMainAndSiPdf(parentItem);
						}
						return;
					}
					if (!getPref("remoteFallbackEnabled") || triedRemote) {
						return;
					}
				}
			}
		} catch (e) {
			Zotero.logError(e);
		} finally {
			_postSaveInflight.delete(pid);
		}
	}

	async function healRecentUnmergedItems() {
		if (!getPref("enabled") || !getPref("autoMergePdf")) return;
		try {
			const rows = await Zotero.DB.queryAsync(
				"SELECT i.itemID FROM items i JOIN itemTypes it ON i.itemTypeID = it.itemTypeID " +
				"WHERE it.typeName NOT IN ('attachment', 'note', 'annotation') " +
				"AND i.dateAdded >= datetime('now', '-3 days') ORDER BY i.dateAdded DESC LIMIT 30"
			);
			if (!rows || !rows.length) return;
			for (const row of rows) {
				const item = await Zotero.Items.getAsync(row.itemID);
				if (!item || item.deleted || !item.isRegularItem?.()) continue;
				const state = await inspectItemAttachmentState(item);
				if (state.mainPdfAtt && state.siPdfAtts.length) {
					await mergeItemMainAndSiPdf(item);
				}
			}
		} catch (e) {
			Zotero.debug("SIAutoAttach healRecentUnmergedItems error: " + e);
		}
	}

	function cancelActiveBatch() {
		if (!_activeBatch) return false;
		_activeBatch.cancelled = true;
		for (const fn of Array.from(_activeBatch.activeCancellers)) {
			try { fn(); } catch (_) {}
		}
		_activeBatch.activeCancellers.clear();
		return true;
	}

	async function fetchSiForExistingItems(items) {
		if (_activeBatch) {
			cancelActiveBatch();
			return;
		}

		const icon = `${_ctx.rootURI}content/icons/favicon.svg`;
		const pw = new Zotero.ProgressWindow({ closeOnClick: false });
		pw.changeHeadline("SI Auto-Attach 补抓支撑文献");
		const total = items.length;
		const prog = new pw.ItemProgress(icon, `准备处理 ${total} 篇文献...`);
		pw.show();

		const batchCtx = {
			cancelled: false,
			activeCancellers: new Set(),
			viewerPromptedHosts: new Set(),
			viewerClearedHosts: new Set(),
			viewerCancelledHosts: new Set(),
			done: 0,
			added: 0,
			skipped: 0,
			failed: 0,
			activeNote: ""
		};
		_activeBatch = batchCtx;

		const refreshProgress = (note) => {
			if (note !== undefined) batchCtx.activeNote = note;
			const pct = total > 0 ? Math.min(99, Math.round((batchCtx.done / total) * 100)) : 0;
			prog.setProgress(pct);
			const detail = batchCtx.activeNote ? `｜${batchCtx.activeNote}` : "";
			prog.setText(`进度 ${batchCtx.done}/${total}（新增 ${batchCtx.added} · 跳过 ${batchCtx.skipped} · 失败 ${batchCtx.failed}）${detail}`);
		};

		const processOne = async (item) => {
			if (batchCtx.cancelled) return;
			try {
				const attState = await inspectItemAttachmentState(item);
				const remoteEnabled = !!getPref("remoteFallbackEnabled") && Boolean(normalizeRemoteFetchEndpoint(getPref("remoteServerUrl")));
				const needFullText = !attState.hasMainPdf && remoteEnabled && !!getPref("remoteFetchFullText");
				const needSi = !attState.hasSi;

				if (!needSi && !needFullText) {
					if (getPref("autoMergePdf") && attState.mainPdfAtt && attState.siPdfAtts.length) {
						await mergeItemMainAndSiPdf(item);
					}
					batchCtx.skipped++;
					return;
				}

				const itemUrl = String(item.getField("url") || "").trim();
				const doi = String(item.getField("DOI") || "").trim();
				const startUrl = /^https?:\/\//i.test(itemUrl) && !/\.pdf(?:$|\?)/i.test(itemUrl)
					? itemUrl
					: (doi ? `https://doi.org/${encodeURI(doi)}` : "");
				if (!startUrl) {
					batchCtx.failed++;
					return;
				}

				const shortTitle = String(item.getField("title") || "").slice(0, 22);
				refreshProgress(`解析：${shortTitle}...`);
				const onNeedViewer = () => {
					refreshProgress("检测到安全验证，请在弹窗点击通过（自动关闭）");
				};

				let pageUrl = startUrl;
				let candidates = [];
				const snap = needSi ? await readLocalSnapshotHtml(item) : null;
				if (snap) {
					pageUrl = snap.url || startUrl;
					candidates = extractSiCandidatesFromHtml(snap.html, pageUrl);
				}

				// Fast path for Elsevier / Cell Press / Joule / ScienceDirect via public ars.els-cdn.com PII CDN
				if (needSi && !candidates.length && !batchCtx.cancelled) {
					const pii = extractElsevierPii(pageUrl) || extractElsevierPii(itemUrl);
					if (pii) {
						const allowWord = !!getPref("convertDocxToPdf");
						const exts = allowWord ? ["pdf", "docx", "doc"] : ["pdf"];
						for (const ext of exts) {
							const probe = await probeDirectUrl(`https://ars.els-cdn.com/content/image/1-s2.0-${pii}-mmc1.${ext}`, ext, batchCtx);
							if (probe) {
								candidates = [probe];
								break;
							}
						}
					}
				}

				const isWiley = /onlinelibrary\.wiley\.com/i.test(pageUrl) || /^10\.1002\//i.test(doi);

				if (needSi && !candidates.length && isWiley && !batchCtx.cancelled) {
					const supplUrl = extractWileySupplUrl(snap?.html || "", pageUrl, doi);
					if (supplUrl) {
						const subPage = await fetchHtmlForItem(supplUrl, { allowViewer: false, xhr: true, referer: pageUrl, batchCtx });
						if (subPage) {
							candidates = extractSiCandidatesFromHtml(subPage.html, pageUrl);
						}
						if (!candidates.length && !batchCtx.cancelled) {
							const articlePage = await fetchHtmlForItem(pageUrl, { allowViewer: true, onNeedViewer, batchCtx });
							if (articlePage) {
								pageUrl = articlePage.url || pageUrl;
								candidates = extractSiCandidatesFromHtml(articlePage.html, pageUrl);
								if (!candidates.length && !batchCtx.cancelled) {
									const supplUrl2 = extractWileySupplUrl(articlePage.html, pageUrl, doi) || supplUrl;
									const subPage2 = await fetchHtmlForItem(supplUrl2, { allowViewer: false, xhr: true, referer: pageUrl, batchCtx });
									if (subPage2) {
										candidates = extractSiCandidatesFromHtml(subPage2.html, pageUrl);
									}
								}
							}
						}
					}
				}

				if (needSi && !candidates.length && !isWiley && !batchCtx.cancelled) {
					const page = await fetchHtmlForItem(startUrl, { allowViewer: true, onNeedViewer, batchCtx });
					if (page) {
						pageUrl = page.url || startUrl;
						candidates = extractSiCandidatesFromHtml(page.html, pageUrl);
						if (!candidates.length && /onlinelibrary\.wiley\.com/i.test(pageUrl) && !batchCtx.cancelled) {
							const supplUrl = extractWileySupplUrl(page.html, pageUrl, doi);
							if (supplUrl) {
								const subPage = await fetchHtmlForItem(supplUrl, { allowViewer: false, xhr: true, referer: pageUrl, batchCtx });
								if (subPage) {
									candidates = extractSiCandidatesFromHtml(subPage.html, pageUrl);
								}
							}
						}
					}
				}

				// Fallback for Nature / Nature Portfolio articles when www.nature.com HTML timed out
				if (needSi && !candidates.length && !batchCtx.cancelled && (/nature\.com/i.test(pageUrl) || /^10\.1038\//i.test(doi))) {
					const natCdn = buildNatureCdnUrl(doi, pageUrl);
					if (natCdn) {
						const probe = await probeDirectUrl(natCdn, "pdf", batchCtx);
						if (probe) candidates = [probe];
					}
				}

				if (batchCtx.cancelled) return;

				let lastUiUpdate = 0;
				const makeProgressCb = (prefixLabel) => (loaded, totalBytes) => {
					const now = Date.now();
					if (now - lastUiUpdate < 600) return;
					lastUiUpdate = now;
					const mb = (loaded / (1024 * 1024)).toFixed(1);
					if (totalBytes > 0) {
						const totMb = (totalBytes / (1024 * 1024)).toFixed(1);
						const dlPct = Math.min(100, Math.round((loaded / totalBytes) * 100));
						refreshProgress(`${prefixLabel} ${shortTitle} ${dlPct}% (${mb}/${totMb}MB)`);
					} else {
						refreshProgress(`${prefixLabel} ${shortTitle} (${mb}MB)`);
					}
				};

				let siOk = !needSi;
				if (needSi && candidates.length) {
					siOk = await downloadAndAttachSi(item, candidates[0], pageUrl, {
						batchCtx,
						onProgress: makeProgressCb("下载")
					});
				}

				let fullTextOk = !needFullText;
				if (!batchCtx.cancelled && remoteEnabled && (!siOk || !fullTextOk)) {
					refreshProgress(`远程服务兜底下载：${shortTitle}...`);
					const remoteRes = await fetchViaRemoteServer(item, {
						needFullText: !fullTextOk,
						needSi: !siOk,
						candidateSiUrls: candidates.map(c => c.url),
						batchCtx,
						onProgress: makeProgressCb("远程下载")
					});
					if (remoteRes.siAdded) siOk = true;
					if (remoteRes.fullTextAdded) fullTextOk = true;
				}

				const anyAdded = (needSi && siOk) || (needFullText && fullTextOk);
				if (!batchCtx.cancelled && getPref("autoMergePdf")) {
					const afterState = await inspectItemAttachmentState(item);
					if (afterState.mainPdfAtt && afterState.siPdfAtts.length) {
						refreshProgress(`拼接正文与 SI：${shortTitle}...`);
						await mergeItemMainAndSiPdf(item);
					}
				}

				if (!batchCtx.cancelled) {
					if (anyAdded) batchCtx.added++;
					else batchCtx.failed++;
				}
			} catch (e) {
				Zotero.logError(e);
				if (!batchCtx.cancelled) batchCtx.failed++;
			} finally {
				batchCtx.done++;
				refreshProgress();
			}
		};

		try {
			const concurrency = Math.min(3, Math.max(1, items.length));
			let cursor = 0;
			const worker = async () => {
				while (!batchCtx.cancelled) {
					const myIdx = cursor++;
					if (myIdx >= items.length) break;
					await processOne(items[myIdx]);
					await Zotero.Promise.delay(25);
				}
			};
			await Promise.all(Array.from({ length: concurrency }, () => worker()));
		} finally {
			if (_activeBatch === batchCtx) {
				_activeBatch = null;
			}
			prog.setProgress(100);
			if (batchCtx.cancelled) {
				prog.setText(`已取消：新增 ${batchCtx.added} · 跳过 ${batchCtx.skipped} · 未完成 ${total - batchCtx.added - batchCtx.skipped}`);
			} else {
				prog.setText(`完成：新增 ${batchCtx.added} · 已有跳过 ${batchCtx.skipped} · 未找到/超时 ${batchCtx.failed}`);
			}
			pw.startCloseTimer(5000);
		}
	}

	async function convertSelectedWordSi(items) {
		const icon = `${_ctx.rootURI}content/icons/favicon.svg`;
		const pw = new Zotero.ProgressWindow({ closeOnClick: true });
		pw.changeHeadline("SI Auto-Attach Word 转 PDF");
		const prog = new pw.ItemProgress(icon, "正在转换选中条目下的 Word 附件...");
		pw.show();

		let count = 0;
		let errors = [];
		for (const item of (items || [])) {
			if (isWordAttachment(item)) {
				const res = await convertDocxAttachment(item, true);
				if (res && res.ok) count++;
				else if (res && res.error) errors.push(res.error);
			} else if (item.isRegularItem?.()) {
				for (const id of item.getAttachments()) {
					const att = Zotero.Items.get(id);
					if (att && isWordAttachment(att)) {
						const res = await convertDocxAttachment(att, true);
						if (res && res.ok) count++;
						else if (res && res.error) errors.push(res.error);
					}
				}
			}
		}
		prog.setProgress(100);
		if (count > 0) {
			prog.setText(`已成功转换 ${count} 个 Word 附件为 PDF`);
		} else if (errors.length > 0) {
			prog.setText(`转换失败：${errors[0]}`);
		} else {
			prog.setText("未发现可转换的 .docx/.doc 附件");
		}
		pw.startCloseTimer(4500);
	}

	function registerMenus() {
		if (!Zotero.MenuManager?.registerMenu) return;
		Zotero.MenuManager.registerMenu({
			menuID: ITEM_MENU_ID,
			pluginID: _ctx.pluginID,
			target: "main/library/item",
			menus: [
				{
					menuType: "menuitem",
					l10nID: "siautoattach-menuitem-fetch",
					l10nArgs: JSON.stringify({ reason: "" }),
					icon: `${_ctx.rootURI}content/icons/favicon.svg`,
					onShowing: (_event, context) => {
						if (_activeBatch) {
							context.setEnabled(true);
							context.setL10nArgs(JSON.stringify({ reason: "（点击取消当前批量任务）" }));
							return;
						}
						const parents = resolveParents(context.items || []);
						const fetchable = parents.filter(canFetchItem);
						let reason = "";
						if (!parents.length) reason = "（请先选择文献）";
						else if (!fetchable.length) reason = "（缺少 DOI 或 URL）";
						else if (fetchable.length > 1) reason = `（${fetchable.length} 篇）`;
						context.setEnabled(fetchable.length > 0);
						context.setL10nArgs(JSON.stringify({ reason }));
					},
					onCommand: (_event, context) => {
						if (_activeBatch) {
							cancelActiveBatch();
							return;
						}
						const parents = resolveParents(context.items || []).filter(canFetchItem);
						if (parents.length) void fetchSiForExistingItems(parents);
					}
				},
				{
					menuType: "menuitem",
					l10nID: "siautoattach-menuitem-convert",
					l10nArgs: JSON.stringify({ reason: "" }),
					icon: `${_ctx.rootURI}content/icons/favicon.svg`,
					onShowing: (_event, context) => {
						const hasDocx = hasWordAttachment(context.items || []);
						context.setEnabled(hasDocx);
						context.setL10nArgs(JSON.stringify({ reason: hasDocx ? "" : "（无 Word 附件）" }));
					},
					onCommand: (_event, context) => {
						void convertSelectedWordSi(context.items || []);
					}
				},
				{
					menuType: "menuitem",
					l10nID: "siautoattach-menuitem-merge",
					l10nArgs: JSON.stringify({ reason: "" }),
					icon: `${_ctx.rootURI}content/icons/favicon.svg`,
					onShowing: (_event, context) => {
						const parents = resolveParents(context.items || []);
						const mergeable = parents.filter(canMergeItem);
						let reason = "";
						if (!parents.length) reason = "（请先选择文献）";
						else if (!mergeable.length) reason = "（需同时有正文与 SI）";
						else if (mergeable.length > 1) reason = `（${mergeable.length} 篇）`;
						context.setEnabled(mergeable.length > 0);
						context.setL10nArgs(JSON.stringify({ reason }));
					},
					onCommand: (_event, context) => {
						const parents = resolveParents(context.items || []).filter(canMergeItem);
						if (parents.length) void mergeSelectedItemsPdfs(parents);
					}
				}
			]
		});
	}

	function unregisterMenus() {
		try {
			Zotero.MenuManager?.unregisterMenu(ITEM_MENU_ID);
		} catch (e) {}
	}

	async function getReadableSiblingAttachments(reader) {
		const currentItem = reader?._item || (reader?.itemID ? await Zotero.Items.getAsync(reader.itemID) : null);
		const parentItem = currentItem?.parentItem;
		if (!parentItem) return { currentItem, attachments: [] };

		const attIDs = parentItem.getAttachments(false) || [];
		const attachments = [];
		for (const id of attIDs) {
			const att = await Zotero.Items.getAsync(id);
			if (!att || att.deleted) continue;
			const isSupported = !!(
				att.isPDFAttachment?.()
				|| att.isSnapshotAttachment?.()
				|| att.isEPUBAttachment?.()
			);
			if (isSupported && await att.fileExists()) {
				attachments.push(att);
			}
		}
		return { currentItem, attachments };
	}

	async function openAttachmentVersion(att, currentItem, reader, win, replaceCurrent) {
		if (!att || att.id === currentItem?.id) return;
		const mainWin = (win && win.Zotero_Tabs) ? win : Zotero.getMainWindow();
		const tabs = mainWin?.Zotero_Tabs;

		if (replaceCurrent && tabs) {
			const curTabID = reader?.tabID || tabs.selectedID;
			const curIndex = tabs.selectedIndex;
			if (curTabID && curTabID !== "zotero-pane") {
				tabs.close(curTabID);
			}
			await Zotero.Reader.open(att.id);
			if (Number.isInteger(curIndex) && curIndex >= 1 && tabs.selectedID && tabs.selectedID !== "zotero-pane") {
				try { tabs.move(tabs.selectedID, curIndex); } catch (_) {}
			}
			return;
		}

		// Default: open in a new tab immediately after the current tab, keeping the current PDF open.
		// If the target attachment is already open in a tab, Zotero.Reader.open switches to it directly.
		const opts = {};
		if (tabs) {
			const curIndex = tabs.selectedIndex;
			if (Number.isInteger(curIndex) && curIndex >= 1) {
				opts.tabIndex = curIndex + 1;
			}
		}
		await Zotero.Reader.open(att.id, undefined, opts);
	}

	async function showVersionSwitchPopup(btn, reader) {
		const { currentItem, attachments } = await getReadableSiblingAttachments(reader);
		if (!attachments.length) return;

		const numEl = btn.querySelector("#number");
		if (numEl) {
			numEl.textContent = `共 ${attachments.length} 个版本`;
		}

		const win = (reader?._window && !reader._window.closed) ? reader._window : Zotero.getMainWindow();
		const mainDoc = win?.document;
		const popupset = mainDoc?.querySelector("popupset") || mainDoc?.documentElement;
		if (!mainDoc || !popupset) return;

		try {
			mainDoc.getElementById(VERSION_POPUP_ID)?.remove();
		} catch (_) {}

		const popup = mainDoc.createXULElement("menupopup");
		popup.id = VERSION_POPUP_ID;

		for (const att of attachments) {
			const mi = mainDoc.createXULElement("menuitem");
			const isCurrent = currentItem && att.id === currentItem.id;
			const displayTitle = att.getDisplayTitle();
			mi.setAttribute("label", displayTitle);
			mi.setAttribute("type", "checkbox");
			if (isCurrent) {
				mi.setAttribute("checked", "true");
			}
			const readerType = att.attachmentReaderType || (att.isPDFAttachment?.() ? "pdf" : "attachment");
			mi.setAttribute(
				"tooltiptext",
				`${readerType}\n${displayTitle}\n左键：新标签页打开（保留当前 PDF）\nShift + 左键：替换当前标签页`
			);
			mi.addEventListener("command", (cmdEvent) => {
				void openAttachmentVersion(att, currentItem, reader, win, !!cmdEvent.shiftKey);
			});
			popup.appendChild(mi);
		}

		popup.addEventListener("popuphidden", () => {
			_lastVersionPopupHiddenAt = Date.now();
			try { popup.remove(); } catch (_) {}
		}, { once: true });

		popupset.appendChild(popup);
		popup.openPopup(btn, "after_start");
	}

	async function ensureFallbackVersionButton(doc, reader) {
		if (!doc || !reader) return;
		if (!getPref("enabled") || !getPref("openVersionInNewTab")) return;
		if (doc.querySelector("#pdf-version-button")) return;

		const { attachments } = await getReadableSiblingAttachments(reader);
		if (attachments.length < 2) return;
		if (doc.querySelector("#pdf-version-button")) return;

		const customSections = doc.querySelector(".custom-sections");
		if (!customSections) return;

		const section = doc.createElement("div");
		section.className = "section siautoattach-version-section";

		const btn = doc.createElement("button");
		btn.id = "pdf-version-button";
		btn.className = "toolbar-button toolbar-dropdown-button siautoattach-reader-button";
		btn.style.width = "fit-content";
		btn.style.padding = "0 5px";
		btn.tabIndex = -1;
		btn.title = "切换 PDF 版本（默认新标签页打开）";

		const span = doc.createElement("span");
		span.id = "number";
		span.style.marginRight = "3px";
		span.style.whiteSpace = "nowrap";
		span.style.overflow = "hidden";
		span.style.textOverflow = "ellipsis";
		span.textContent = `共 ${attachments.length} 个版本`;

		const svgNS = "http://www.w3.org/2000/svg";
		const svg = doc.createElementNS(svgNS, "svg");
		svg.setAttribute("width", "8");
		svg.setAttribute("height", "8");
		svg.setAttribute("fill", "none");
		const pathEl = doc.createElementNS(svgNS, "path");
		pathEl.setAttribute("fill", "currentColor");
		pathEl.setAttribute("d", "m0 2.707 4 4 4-4L7.293 2 4 5.293.707 2z");
		svg.appendChild(pathEl);

		btn.appendChild(span);
		btn.appendChild(svg);
		section.appendChild(btn);
		customSections.appendChild(section);
	}

	function attachVersionSwitchInterceptor(doc, reader) {
		if (!doc || !reader || _readerDocCleanups.has(doc)) return;

		const onDocClick = (event) => {
			if (!getPref("enabled") || !getPref("openVersionInNewTab")) return;
			const targetEl = event.target && event.target.nodeType === 1 ? event.target : event.target?.parentElement;
			const btn = targetEl?.closest?.("#pdf-version-button");
			if (!btn) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			event.stopPropagation();
			if (Date.now() - _lastVersionPopupHiddenAt < 180) return;
			void showVersionSwitchPopup(btn, reader);
		};

		doc.addEventListener("click", onDocClick, true);

		const win = doc.defaultView;
		const cleanup = () => {
			try { doc.removeEventListener("click", onDocClick, true); } catch (_) {}
			try { win?.removeEventListener("unload", cleanup); } catch (_) {}
			_readerDocCleanups.delete(doc);
		};
		try {
			win?.addEventListener("unload", cleanup, { once: true });
		} catch (_) {}
		_readerDocCleanups.set(doc, cleanup);

		// If no other plugin (e.g. Ethereal Style) added #pdf-version-button, show our own on multi-PDF items
		try {
			win?.setTimeout(() => {
				void ensureFallbackVersionButton(doc, reader);
			}, 250);
		} catch (_) {}
	}

	function onRenderReaderToolbar(event) {
		try {
			const { doc, reader } = event || {};
			if (doc && reader) {
				attachVersionSwitchInterceptor(doc, reader);
			}
		} catch (e) {
			Zotero.logError(e);
		}
	}

	function registerReaderHooks() {
		if (!_readerToolbarListenerRegistered && Zotero.Reader?.registerEventListener) {
			Zotero.Reader.registerEventListener("renderToolbar", onRenderReaderToolbar, _ctx.pluginID);
			_readerToolbarListenerRegistered = true;
		}
		try {
			for (const reader of (Zotero.Reader?._readers || [])) {
				const doc = reader?._iframeWindow?.document;
				if (doc) {
					attachVersionSwitchInterceptor(doc, reader);
				}
			}
		} catch (e) {
			Zotero.logError(e);
		}
	}

	function unregisterReaderHooks() {
		if (_readerToolbarListenerRegistered && Zotero.Reader?.unregisterEventListener) {
			try {
				Zotero.Reader.unregisterEventListener("renderToolbar", onRenderReaderToolbar);
			} catch (_) {}
			_readerToolbarListenerRegistered = false;
		}
		for (const cleanup of Array.from(_readerDocCleanups.values())) {
			try { cleanup(); } catch (_) {}
		}
		_readerDocCleanups.clear();
		for (const win of Zotero.getMainWindows()) {
			try { win.document.getElementById(VERSION_POPUP_ID)?.remove(); } catch (_) {}
		}
	}

	function injectFTL(win) {
		try {
			win?.MozXULElement?.insertFTLIfNeeded("siautoattach-addon.ftl");
		} catch (e) {}
	}

	function registerPrefObservers() {
		const keys = Object.keys(DEFAULTS);
		for (const k of keys) {
			const fullKey = PREF_PREFIX + k;
			const symbol = Zotero.Prefs.registerObserver(fullKey, async () => {
				if (k === "disableSnapshots") {
					syncSnapshotPref();
					return;
				}
				if (k === "openVersionInNewTab" || k === "mergeMode") {
					return;
				}
				if (k === "remoteServerUrl" || k === "remoteApiKey") {
					_remoteFetchCache.clear();
					return;
				}
				if (k === "autoMergePdf" || k === "remoteAutoTriggerOnSave") {
					syncAttachmentObserver();
					if (k === "autoMergePdf" && getPref("autoMergePdf")) {
						void healRecentUnmergedItems();
					}
					return;
				}
				if (k === "remoteFallbackEnabled" || k === "remoteFetchFullText") {
					_remoteFetchCache.clear();
					await syncTranslator(false);
					syncAttachmentObserver();
					await syncConverterServer();
					return;
				}
				await syncTranslator(false);
				syncAttachmentObserver();
				await syncConverterServer();
			});
			_prefObserverKeys.push(symbol);
		}

		const autoSnapSymbol = Zotero.Prefs.registerObserver("automaticSnapshots", (val) => {
			if (_syncingSnapshots) return;
			_syncingSnapshots = true;
			try {
				setPref("disableSnapshots", !val);
			} finally {
				_syncingSnapshots = false;
			}
		});
		_prefObserverKeys.push(autoSnapSymbol);
	}

	function unregisterPrefObservers() {
		for (const sym of _prefObserverKeys) {
			try {
				Zotero.Prefs.unregisterObserver(sym);
			} catch (e) {}
		}
		_prefObserverKeys = [];
	}

	async function updatePrefsStatus(win) {
		const el = win?.document?.getElementById("siautoattach-status-text");
		if (!el) return;
		const port = parseInt(getPref("converterPort"), 10) || 23120;
		let alive = !!(_httpServer && _activeConverterPort === port);
		if (!alive) {
			try {
				const check = await Zotero.HTTP.request("GET", `http://127.0.0.1:${port}/ping`, {
					timeout: 1000,
					successCodes: false
				});
				if (check && check.status === 200) {
					alive = true;
				}
			} catch (_) {}
		}
		const transExists = await IOUtils.exists(getTranslatorPath());
		const totalTranslators = await countTranslatorFiles();
		el.textContent =
			`自定义翻译器：${transExists ? "已启用" : "已停用"}（翻译器库共 ${totalTranslators} 个）｜ ` +
			`Zotero 内置前置转换服务 (127.0.0.1:${port})：${alive ? "运行中（零外部依赖，无需 Node.js）" : "未运行"}`;
	}

	return {
		async onStartup(ctx) {
			_ctx = ctx;
			ensureDefaultPrefs();
			await Promise.all([
				Zotero.initializationPromise,
				Zotero.unlockPromise,
				Zotero.uiReadyPromise
			]);

			registerPublisherPlainUAHosts();
			await extractBundledResources();
			syncSnapshotPref();
			await syncConverterServer();
			await syncTranslator(false);
			syncAttachmentObserver();
			registerPrefObservers();
			registerMenus();
			registerReaderHooks();
			Zotero.Promise.delay(2000).then(() => healRecentUnmergedItems());

			Zotero.PreferencePanes.register({
				pluginID: ctx.pluginID,
				id: "zotero-prefpane-siautoattach",
				src: ctx.rootURI + "content/preferences.xhtml",
				label: "支撑文献抓取",
				image: ctx.rootURI + "content/icons/favicon.svg",
				scripts: [ctx.rootURI + "content/preferences.js"]
			});

			for (const win of Zotero.getMainWindows()) {
				injectFTL(win);
			}
		},

		async onMainWindowLoad(win) {
			injectFTL(win);
		},

		async onMainWindowUnload(_win) {},

		async onShutdown(isAppShutdown) {
			cancelActiveBatch();
			await stopConverterServer();
			if (isAppShutdown) return;

			unregisterPrefObservers();
			unregisterMenus();
			unregisterReaderHooks();
			if (_notifierID) {
				Zotero.Notifier.unregisterObserver(_notifierID);
				_notifierID = null;
			}
		},

		async onUninstall() {
			await stopConverterServer();
			try {
				const tp = getTranslatorPath();
				if (await IOUtils.exists(tp)) {
					await IOUtils.remove(tp, { ignoreAbsent: true });
					await Zotero.Translators.reinit();
				}
			} catch (e) {}
		},

		onPrefsLoad(win) {
			void updatePrefsStatus(win);
		},

		async onPrefsTestRemote(win) {
			const el = win?.document?.getElementById("siautoattach-remote-status-text");
			const inputVal = win?.document?.getElementById("siautoattach-remoteServerUrl")?.value;
			const keyInputVal = win?.document?.getElementById("siautoattach-remoteApiKey")?.value;
			const rawUrl = (inputVal !== undefined ? inputVal : getPref("remoteServerUrl")) || "";
			const endpoint = normalizeRemoteFetchEndpoint(rawUrl);
			if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
				if (el) el.textContent = "❌ 请先填写有效的远程服务接口地址（http:// 或 https://）";
				return;
			}
			if (el) el.textContent = `正在测试连接 ${endpoint} ...`;

			const authHeaders = buildRemoteAuthHeaders(keyInputVal);
			const probeUrls = [];
			try {
				const u = new URL(endpoint);
				probeUrls.push(`${u.origin}/api/v1/health`);
				probeUrls.push(`${u.origin}/health`);
				probeUrls.push(`${u.origin}/ping`);
			} catch (_) {}
			if (!probeUrls.includes(endpoint)) probeUrls.push(endpoint);

			for (const probeUrl of probeUrls) {
				try {
					const resp = await Zotero.HTTP.request("GET", probeUrl, {
						timeout: 6000,
						successCodes: false,
						headers: authHeaders
					});
					if (resp.status === 401 || resp.status === 403) {
						if (el) {
							el.textContent = `❌ 服务可连通，但鉴权失败（${probeUrl} 返回 HTTP ${resp.status}），请填写正确的 API Key / Token。`;
						}
						return;
					}
					if (resp.status >= 200 && resp.status < 300) {
						let data = null;
						try { data = JSON.parse(String(resp.responseText || "")); } catch (_) {}
						if (data && data.authRequired === true && data.authenticated === false) {
							if (el) {
								el.textContent = `⚠️ 服务已连通，但服务端已开启密钥校验且当前未通过鉴权（authRequired=true, authenticated=false），请填写正确的 API Key。`;
							}
							return;
						}
						if (data && data.authRequired === true && data.authenticated === true) {
							if (el) {
								el.textContent = `✅ 远程服务连接成功且密钥校验通过（${probeUrl} 返回 HTTP ${resp.status}），下载接口：${endpoint}`;
							}
							return;
						}
						try {
							const authCheck = await Zotero.HTTP.request("POST", endpoint, {
								body: JSON.stringify({ doi: "", url: "", needFullText: false, needSi: false }),
								timeout: 5000,
								successCodes: false,
								headers: { "Content-Type": "application/json", ...authHeaders }
							});
							if (authCheck.status === 401 || authCheck.status === 403) {
								if (el) {
									el.textContent = `⚠️ 健康接口可达，但下载接口 ${endpoint} 鉴权失败（HTTP ${authCheck.status}），请填写正确的 API Key。`;
								}
								return;
							}
						} catch (_) {}
						if (el) {
							el.textContent = `✅ 远程服务连接成功（${probeUrl} 返回 HTTP ${resp.status}），下载接口：${endpoint}`;
						}
						return;
					}
					if (resp.status >= 300 && resp.status < 500) {
						if (el) {
							el.textContent = `⚠️ 接口地址可访问，但 ${probeUrl} 返回 HTTP ${resp.status}，请确认地址与密钥是否正确。`;
						}
						return;
					}
				} catch (_) {}
			}
			if (el) {
				el.textContent = `⚠️ 暂未连接到远程服务（${endpoint}），请确认服务端已启动且端口可访问。`;
			}
		},

		async onPrefsRefresh(win) {
			await syncTranslator(true);
			await syncConverterServer();
			await updatePrefsStatus(win);
		},

		async onPrefsClearCache(win) {
			const cacheDir = getCacheDir();
			try {
				if (await IOUtils.exists(cacheDir)) {
					await IOUtils.remove(cacheDir, { recursive: true, ignoreAbsent: true });
				}
				await IOUtils.makeDirectory(cacheDir, { ignoreExisting: true });
			} catch (e) {
				Zotero.logError(e);
			}
			await updatePrefsStatus(win);
			const el = win?.document?.getElementById("siautoattach-status-text");
			if (el) el.textContent += " ｜ 缓存已清空";
		}
	};
})();
