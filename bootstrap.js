var chromeHandle;

function install(data, reason) {}

async function startup({ id, version, resourceURI, rootURI }, reason) {
  try {
    var aomStartup = Components.classes[
      "@mozilla.org/addons/addon-manager-startup;1"
    ].getService(Components.interfaces.amIAddonManagerStartup);
    var manifestURI = Services.io.newURI(rootURI + "manifest.json");
    chromeHandle = aomStartup.registerChrome(manifestURI, [
      ["content", "siautoattach", rootURI + "content/"]
    ]);

    const ctx = {
      pluginID: id,
      version: version,
      rootURI: rootURI
    };
    Services.scriptloader.loadSubScript(
      `${rootURI}content/scripts/main.js`,
      globalThis
    );
    await Zotero.SIAutoAttach.onStartup(ctx);
  } catch (e) {
    Zotero.logError(e);
    try {
      await IOUtils.writeUTF8(
        PathUtils.join(Zotero.DataDirectory.dir, "si-auto-attach-boot.log"),
        String(e) + "\n" + (e && e.stack ? e.stack : "")
      );
    } catch (_) {}
  }
}

async function onMainWindowLoad({ window }, reason) {
  await Zotero.SIAutoAttach?.onMainWindowLoad(window);
}

async function onMainWindowUnload({ window }, reason) {
  await Zotero.SIAutoAttach?.onMainWindowUnload(window);
}

async function shutdown({ id, version, resourceURI, rootURI }, reason) {
  await Zotero.SIAutoAttach?.onShutdown(reason === APP_SHUTDOWN);

  if (reason === APP_SHUTDOWN) {
    return;
  }

  if (chromeHandle) {
    chromeHandle.destruct();
    chromeHandle = null;
  }
}

async function uninstall(data, reason) {
  await Zotero.SIAutoAttach?.onUninstall();
}