const DEFAULT_SETTINGS = {
  tabLimit: 15,
  inactiveHours: 24,
  protectedDomains: [],
  autoEnforceLimit: false,
  keepPinnedTabs: true,
  keepAudibleTabs: true
};

function getDomain(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function normalizeTabUrl(url) {
  try {
    const normalizedUrl = new URL(url);

    normalizedUrl.hash = "";

    for (const key of [...normalizedUrl.searchParams.keys()]) {
      const lowerKey = key.toLowerCase();
      if (
        lowerKey.startsWith("utm_") ||
        lowerKey === "si" ||
        lowerKey === "feature" ||
        lowerKey === "pp" ||
        lowerKey === "ref" ||
        lowerKey === "fbclid" ||
        lowerKey === "gclid"
      ) {
        normalizedUrl.searchParams.delete(key);
      }
    }

    normalizedUrl.hostname = normalizedUrl.hostname.toLowerCase();

    if (normalizedUrl.pathname !== "/") {
      normalizedUrl.pathname = normalizedUrl.pathname.replace(/\/+$/, "");
    }

    normalizedUrl.searchParams.sort();
    return normalizedUrl.toString();
  } catch {
    return "";
  }
}

function normalizeDomains(rawDomains) {
  if (!Array.isArray(rawDomains)) return [];
  return [...new Set(
    rawDomains
      .map((domain) => String(domain).trim().toLowerCase())
      .filter(Boolean)
  )];
}

function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (settings) => {
      resolve({
        ...DEFAULT_SETTINGS,
        ...settings,
        tabLimit: Number(settings.tabLimit) || DEFAULT_SETTINGS.tabLimit,
        inactiveHours: Number(settings.inactiveHours) || DEFAULT_SETTINGS.inactiveHours,
        protectedDomains: normalizeDomains(settings.protectedDomains)
      });
    });
  });
}

function getLockedTabs() {
  return new Promise((resolve) => {
    chrome.storage.local.get({ lockedTabs: [] }, (data) => {
      resolve(Array.isArray(data.lockedTabs) ? data.lockedTabs : []);
    });
  });
}

function getImportantTabs() {
  return new Promise((resolve) => {
    chrome.storage.local.get({ importantTabs: [] }, (data) => {
      resolve(Array.isArray(data.importantTabs) ? data.importantTabs : []);
    });
  });
}

function setLockedTabs(lockedTabs) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ lockedTabs }, resolve);
  });
}

function setImportantTabs(importantTabs) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ importantTabs }, resolve);
  });
}

function queryTabs(queryInfo = {}) {
  return new Promise((resolve) => {
    chrome.tabs.query(queryInfo, resolve);
  });
}

function removeTabs(tabIds) {
  if (!tabIds.length) return Promise.resolve();
  return new Promise((resolve) => {
    chrome.tabs.remove(tabIds, () => resolve());
  });
}

function discardTabs(tabIds) {
  if (!tabIds.length) return Promise.resolve(0);

  return Promise.allSettled(
    tabIds.map((tabId) =>
      new Promise((resolve) => {
        chrome.tabs.discard(tabId, () => resolve());
      })
    )
  ).then((results) => results.filter((result) => result.status === "fulfilled").length);
}

function restoreLastClosedSession() {
  return new Promise((resolve) => {
    chrome.sessions.restore((session) => {
      if (chrome.runtime.lastError) {
        resolve({ restored: false, reason: chrome.runtime.lastError.message });
        return;
      }
      resolve({ restored: Boolean(session) });
    });
  });
}

function getTabScopeQuery(scope = "current", windowId) {
  if (scope === "all") return {};
  if (typeof windowId === "number") return { windowId };
  return { lastFocusedWindow: true };
}

function isProtectedTab(tab, lockedTabs, importantTabs, settings) {
  if (!tab || tab.id == null) return true;
  if (lockedTabs.includes(tab.id)) return true;
  if (importantTabs.includes(tab.id)) return true;
  if (settings.keepPinnedTabs && tab.pinned) return true;
  if (settings.keepAudibleTabs && tab.audible) return true;

  const domain = getDomain(tab.url);
  if (!domain) return false;

  return settings.protectedDomains.some(
    (protectedDomain) =>
      domain === protectedDomain || domain.endsWith(`.${protectedDomain}`)
  );
}

async function cleanProtectedTabLists() {
  const [tabs, lockedTabs, importantTabs] = await Promise.all([
    queryTabs({}),
    getLockedTabs(),
    getImportantTabs()
  ]);
  const existingIds = new Set(tabs.map((tab) => tab.id));
  const cleanedLocked = lockedTabs.filter((id) => existingIds.has(id));
  const cleanedImportant = importantTabs.filter((id) => existingIds.has(id));
  if (cleanedLocked.length !== lockedTabs.length) {
    await setLockedTabs(cleanedLocked);
  }
  if (cleanedImportant.length !== importantTabs.length) {
    await setImportantTabs(cleanedImportant);
  }
}

async function closeAllTabs(scope = "current") {
  const [settings, lockedTabs, importantTabs, currentWindowTabs, allTabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs({ lastFocusedWindow: true }),
    queryTabs({})
  ]);

  const targetTabs = scope === "all" ? allTabs : currentWindowTabs;
  const closableIds = targetTabs
    .filter((tab) => !isProtectedTab(tab, lockedTabs, importantTabs, settings))
    .map((tab) => tab.id);

  await removeTabs(closableIds);
  return { closedCount: closableIds.length };
}

async function closeDuplicateTabs(scope = "current") {
  const [settings, lockedTabs, importantTabs, targetTabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs(getTabScopeQuery(scope))
  ]);

  const duplicateGroups = getDuplicateGroups(targetTabs);
  const closableIds = duplicateGroups.flatMap((tabs) =>
    getDuplicateTabsToClose(tabs, lockedTabs, importantTabs, settings).map((tab) => tab.id)
  );

  await removeTabs(closableIds);
  return { closedCount: closableIds.length };
}

async function closeInactiveTabs(hours, scope = "current") {
  const [settings, lockedTabs, importantTabs, tabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs(getTabScopeQuery(scope))
  ]);

  const inactiveHours = Number(hours) || settings.inactiveHours;
  const threshold = Date.now() - inactiveHours * 60 * 60 * 1000;

  const closableIds = tabs
    .filter((tab) => {
      if (tab.active) return false;
      if ((tab.lastAccessed || 0) > threshold) return false;
      return !isProtectedTab(tab, lockedTabs, importantTabs, settings);
    })
    .map((tab) => tab.id);

  await removeTabs(closableIds);
  return { closedCount: closableIds.length, inactiveHours };
}

async function enforceTabLimit(windowId, options = {}) {
  const query = typeof windowId === "number" ? { windowId } : { lastFocusedWindow: true };
  const [settings, lockedTabs, importantTabs, tabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs(query)
  ]);

  if (!settings.autoEnforceLimit && !options.force) return { closedCount: 0 };

  const limit = Math.max(1, Number(settings.tabLimit) || DEFAULT_SETTINGS.tabLimit);
  const overLimit = tabs.length - limit;
  if (overLimit <= 0) return { closedCount: 0 };

  const closable = tabs
    .filter((tab) => !tab.active && !isProtectedTab(tab, lockedTabs, importantTabs, settings))
    .sort((a, b) => (a.lastAccessed || 0) - (b.lastAccessed || 0));

  const closableIds = closable.slice(0, overLimit).map((tab) => tab.id);
  if (closableIds.length < overLimit) {
    const selected = new Set(closableIds);
    const fallback = tabs
      .filter((tab) => !tab.active && !selected.has(tab.id))
      .sort((a, b) => (a.lastAccessed || 0) - (b.lastAccessed || 0))
      .slice(0, overLimit - closableIds.length)
      .map((tab) => tab.id);
    closableIds.push(...fallback);
  }

  await removeTabs(closableIds);
  return {
    closedCount: closableIds.length,
    remainingOverLimit: Math.max(0, overLimit - closableIds.length)
  };
}

async function enforceTabLimitAllWindows() {
  const windows = await new Promise((resolve) => chrome.windows.getAll({}, resolve));
  const results = await Promise.all(windows.map((windowInfo) => enforceTabLimit(windowInfo.id)));

  return {
    closedCount: results.reduce((sum, result) => sum + (result.closedCount || 0), 0),
    remainingOverLimit: results.reduce((sum, result) => sum + (result.remainingOverLimit || 0), 0)
  };
}

async function discardInactiveTabs(hours, scope = "current") {
  const [settings, lockedTabs, importantTabs, tabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs(getTabScopeQuery(scope))
  ]);

  const inactiveHours = Math.max(1, Number(hours) || settings.inactiveHours);
  const threshold = Date.now() - inactiveHours * 60 * 60 * 1000;

  const discardIds = tabs
    .filter((tab) => {
      if (tab.active) return false;
      if (tab.discarded) return false;
      if ((tab.lastAccessed || 0) > threshold) return false;
      return !isProtectedTab(tab, lockedTabs, importantTabs, settings);
    })
    .map((tab) => tab.id);

  const discardedCount = await discardTabs(discardIds);
  return { discardedCount, inactiveHours };
}

async function saveSettings(nextSettings = {}) {
  const safeSettings = {
    tabLimit: Math.max(1, Number(nextSettings.tabLimit) || DEFAULT_SETTINGS.tabLimit),
    inactiveHours: Math.max(1, Number(nextSettings.inactiveHours) || DEFAULT_SETTINGS.inactiveHours),
    protectedDomains: normalizeDomains(nextSettings.protectedDomains),
    autoEnforceLimit: Boolean(nextSettings.autoEnforceLimit),
    keepPinnedTabs: nextSettings.keepPinnedTabs !== false,
    keepAudibleTabs: nextSettings.keepAudibleTabs !== false
  };

  await new Promise((resolve) => chrome.storage.sync.set(safeSettings, resolve));
  const enforceResult = await enforceTabLimitAllWindows();
  return { saved: true, ...enforceResult };
}

async function toggleLockTab(tabId) {
  const [lockedTabs, tabs] = await Promise.all([getLockedTabs(), queryTabs({})]);
  const existingIds = new Set(tabs.map((tab) => tab.id));

  let next = lockedTabs.filter((id) => existingIds.has(id));
  if (next.includes(tabId)) {
    next = next.filter((id) => id !== tabId);
  } else {
    next.push(tabId);
  }

  await setLockedTabs(next);
  return { isLocked: next.includes(tabId), lockedTabs: next };
}

async function toggleImportantTab(tabId) {
  const [importantTabs, tabs] = await Promise.all([getImportantTabs(), queryTabs({})]);
  const existingIds = new Set(tabs.map((tab) => tab.id));

  let next = importantTabs.filter((id) => existingIds.has(id));
  if (next.includes(tabId)) {
    next = next.filter((id) => id !== tabId);
  } else {
    next.push(tabId);
  }

  await setImportantTabs(next);
  return { isImportant: next.includes(tabId), importantTabs: next };
}

async function getPopupState() {
  const [settings, lockedTabs, importantTabs, currentTab, currentWindowTabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs({ active: true, lastFocusedWindow: true }),
    queryTabs({ lastFocusedWindow: true })
  ]);

  const activeTab = currentTab[0];
  const stats = getTabStats(currentWindowTabs, activeTab, lockedTabs, importantTabs, settings);
  return {
    settings,
    activeTabId: activeTab?.id ?? null,
    isActiveTabLocked: activeTab ? lockedTabs.includes(activeTab.id) : false,
    isActiveTabImportant: activeTab ? importantTabs.includes(activeTab.id) : false,
    activeTabDomain: getDomain(activeTab?.url || ""),
    stats
  };
}

function getClosableTabIds(tabs, lockedTabs, importantTabs, settings) {
  return tabs
    .filter((tab) => !isProtectedTab(tab, lockedTabs, importantTabs, settings))
    .map((tab) => tab.id);
}

function getDuplicateGroups(tabs) {
  const groupedTabs = new Map();

  for (const tab of tabs) {
    const key = normalizeTabUrl(tab.url);
    if (!key) continue;

    const existing = groupedTabs.get(key) || [];
    existing.push(tab);
    groupedTabs.set(key, existing);
  }

  return [...groupedTabs.values()].filter((group) => group.length > 1);
}

function sortDuplicatePreference(tabs, lockedTabs, importantTabs, settings) {
  return [...tabs].sort((a, b) => {
    const aProtected = isProtectedTab(a, lockedTabs, importantTabs, settings);
    const bProtected = isProtectedTab(b, lockedTabs, importantTabs, settings);
    if (aProtected !== bProtected) return aProtected ? -1 : 1;
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
}

function getDuplicateTabsToClose(tabs, lockedTabs, importantTabs, settings) {
  const sortedTabs = sortDuplicatePreference(tabs, lockedTabs, importantTabs, settings);
  const [, ...remainingTabs] = sortedTabs;
  return remainingTabs.filter((tab) => !isProtectedTab(tab, lockedTabs, importantTabs, settings));
}

function getTabStats(tabs, activeTab, lockedTabs, importantTabs, settings) {
  const activeIndex = activeTab?.index ?? -1;
  const activeDomain = getDomain(activeTab?.url || "");

  const closableTabs = tabs.filter((tab) => !isProtectedTab(tab, lockedTabs, importantTabs, settings));
  const duplicateCount = getDuplicateGroups(tabs).reduce(
    (sum, duplicateTabs) =>
      sum + getDuplicateTabsToClose(duplicateTabs, lockedTabs, importantTabs, settings).length,
    0
  );

  return {
    totalTabs: tabs.length,
    closableTabs: closableTabs.length,
    duplicateTabs: duplicateCount,
    leftTabs: activeIndex >= 0
      ? closableTabs.filter((tab) => tab.index < activeIndex).length
      : 0,
    rightTabs: activeIndex >= 0
      ? closableTabs.filter((tab) => tab.index > activeIndex).length
      : 0,
    otherTabs: activeTab
      ? closableTabs.filter((tab) => tab.id !== activeTab.id).length
      : closableTabs.length,
    sameSiteTabs: activeDomain
      ? closableTabs.filter((tab) => tab.id !== activeTab?.id && getDomain(tab.url) === activeDomain).length
      : 0
  };
}

async function closeTabsByDirection(direction) {
  const [settings, lockedTabs, importantTabs, activeTabs, tabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs({ active: true, lastFocusedWindow: true }),
    queryTabs({ lastFocusedWindow: true })
  ]);

  const activeTab = activeTabs[0];
  if (!activeTab) return { closedCount: 0 };

  let targetTabs = [];
  if (direction === "left") {
    targetTabs = tabs.filter((tab) => tab.index < activeTab.index);
  } else if (direction === "right") {
    targetTabs = tabs.filter((tab) => tab.index > activeTab.index);
  } else if (direction === "others") {
    targetTabs = tabs.filter((tab) => tab.id !== activeTab.id);
  } else {
    return { closedCount: 0 };
  }

  const closableIds = getClosableTabIds(targetTabs, lockedTabs, importantTabs, settings);
  await removeTabs(closableIds);
  return { closedCount: closableIds.length, direction };
}

async function closeTabsFromSameSite(scope = "current") {
  const scopeQuery = getTabScopeQuery(scope);
  const [settings, lockedTabs, importantTabs, activeTabs, tabs] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs({ active: true, lastFocusedWindow: true }),
    queryTabs(scopeQuery)
  ]);

  const activeTab = activeTabs[0];
  const activeDomain = getDomain(activeTab?.url || "");
  if (!activeTab || !activeDomain) {
    return { closedCount: 0, domain: activeDomain };
  }

  const targetTabs = tabs.filter(
    (tab) => tab.id !== activeTab.id && getDomain(tab.url) === activeDomain
  );
  const closableIds = getClosableTabIds(targetTabs, lockedTabs, importantTabs, settings);

  await removeTabs(closableIds);
  return { closedCount: closableIds.length, domain: activeDomain };
}

chrome.runtime.onInstalled.addListener(async () => {
  const currentSync = await new Promise((resolve) => chrome.storage.sync.get(null, resolve));
  const currentLocal = await new Promise((resolve) => chrome.storage.local.get(null, resolve));

  const nextSync = { ...DEFAULT_SETTINGS, ...currentSync };
  nextSync.protectedDomains = normalizeDomains(nextSync.protectedDomains);

  chrome.storage.sync.set(nextSync);
  chrome.storage.local.set({
    ...currentLocal,
    lockedTabs: Array.isArray(currentLocal.lockedTabs) ? currentLocal.lockedTabs : [],
    importantTabs: Array.isArray(currentLocal.importantTabs) ? currentLocal.importantTabs : []
  });

  await cleanProtectedTabLists();
  await enforceTabLimitAllWindows();
});

chrome.runtime.onStartup.addListener(() => {
  enforceTabLimitAllWindows();
});

chrome.tabs.onRemoved.addListener(() => {
  cleanProtectedTabLists();
});

chrome.tabs.onCreated.addListener((tab) => {
  // Hard overflow protection: if tab count exceeds limit, auto-close older tabs immediately.
  enforceTabLimit(tab.windowId, { force: true });
});

chrome.tabs.onAttached.addListener((_tabId, attachInfo) => {
  enforceTabLimit(attachInfo.newWindowId, { force: true });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.action) {
        case "getPopupState":
          sendResponse(await getPopupState());
          break;
        case "toggleLock":
          sendResponse(await toggleLockTab(msg.tabId));
          break;
        case "toggleImportant":
          sendResponse(await toggleImportantTab(msg.tabId));
          break;
        case "closeTabs":
          sendResponse(await closeAllTabs(msg.scope || "current"));
          break;
        case "closeDuplicates":
          sendResponse(await closeDuplicateTabs(msg.scope || "current"));
          break;
        case "closeInactive":
          sendResponse(await closeInactiveTabs(msg.hours, msg.scope || "current"));
          break;
        case "closeTabsByDirection":
          sendResponse(await closeTabsByDirection(msg.direction));
          break;
        case "closeSameSite":
          sendResponse(await closeTabsFromSameSite(msg.scope || "current"));
          break;
        case "discardInactive":
          sendResponse(await discardInactiveTabs(msg.hours, msg.scope || "current"));
          break;
        case "restoreClosed":
          sendResponse(await restoreLastClosedSession());
          break;
        case "enforceTabLimit":
          sendResponse(
            msg.scope === "all"
              ? await enforceTabLimitAllWindows()
              : await enforceTabLimit(msg.windowId)
          );
          break;
        case "saveSettings":
          sendResponse(await saveSettings(msg.settings));
          break;
        default:
          sendResponse({ error: "Unknown action" });
      }
    } catch (error) {
      sendResponse({
        error: error instanceof Error ? error.message : "Unknown background error"
      });
    }
  })();

  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "close_tab") return;

  const [settings, lockedTabs, importantTabs, activeTab] = await Promise.all([
    getSettings(),
    getLockedTabs(),
    getImportantTabs(),
    queryTabs({ active: true, lastFocusedWindow: true })
  ]);

  const tab = activeTab[0];
  if (!tab || isProtectedTab(tab, lockedTabs, importantTabs, settings)) return;
  chrome.tabs.remove(tab.id);
});
