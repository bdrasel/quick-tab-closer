const status = document.getElementById("status");
const toggleImportantBtn = document.getElementById("toggleImportant");
const toggleLockBtn = document.getElementById("toggleLock");
const closeTabsBtn = document.getElementById("closeTabs");
const closeOthersBtn = document.getElementById("closeOthers");
const closeLeftBtn = document.getElementById("closeLeft");
const closeRightBtn = document.getElementById("closeRight");
const closeSameSiteBtn = document.getElementById("closeSameSite");
const closeDuplicatesBtn = document.getElementById("closeDuplicates");
const closeInactiveBtn = document.getElementById("closeInactive");
const discardInactiveBtn = document.getElementById("discardInactive");
const restoreClosedBtn = document.getElementById("restoreClosed");
const inactiveHoursInput = document.getElementById("inactiveHours");
const totalTabsCount = document.getElementById("totalTabsCount");
const closableTabsCount = document.getElementById("closableTabsCount");
const duplicatesCount = document.getElementById("duplicatesCount");
const sameSiteCount = document.getElementById("sameSiteCount");

let activeTabId = null;
let activeTabDomain = "";
let refreshTimeoutId = null;

function sendMessage(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!response) {
        reject(new Error("No response from background script"));
        return;
      }

      if (response.error) {
        reject(new Error(response.error));
        return;
      }

      resolve(response);
    });
  });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function setButtonCount(button, baseLabel, count) {
  button.textContent = count > 0 ? `${baseLabel} (${count})` : baseLabel;
  button.disabled = count === 0;
}

async function runAction(callback) {
  try {
    await callback();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Action failed", true);
  }
}

function scheduleRefresh(delay = 120) {
  if (refreshTimeoutId) {
    clearTimeout(refreshTimeoutId);
  }

  refreshTimeoutId = setTimeout(() => {
    refreshTimeoutId = null;
    refreshPopupState();
  }, delay);
}

async function refreshPopupState() {
  try {
    const state = await sendMessage({ action: "getPopupState" });
    activeTabId = state.activeTabId;
    activeTabDomain = state.activeTabDomain || "";

    inactiveHoursInput.value = state.settings.inactiveHours;
    toggleImportantBtn.textContent = state.isActiveTabImportant ? "Unmark Important" : "Mark as Important";
    toggleLockBtn.textContent = state.isActiveTabLocked ? "Unlock Current Tab" : "Lock Current Tab";
    totalTabsCount.textContent = state.stats.totalTabs;
    closableTabsCount.textContent = state.stats.closableTabs;
    duplicatesCount.textContent = state.stats.duplicateTabs;
    sameSiteCount.textContent = state.stats.sameSiteTabs;

    setButtonCount(closeOthersBtn, "Close Others", state.stats.otherTabs);
    setButtonCount(closeLeftBtn, "Close Left", state.stats.leftTabs);
    setButtonCount(closeRightBtn, "Close Right", state.stats.rightTabs);
    setButtonCount(
      closeSameSiteBtn,
      activeTabDomain ? `Close ${activeTabDomain}` : "Close Same Site",
      state.stats.sameSiteTabs
    );
    setButtonCount(closeDuplicatesBtn, "Close Duplicate Tabs", state.stats.duplicateTabs);
    setButtonCount(closeTabsBtn, "Close All Here", state.stats.closableTabs);

    if (activeTabId == null) {
      setStatus("No active tab found", true);
      return;
    }

    if (state.isActiveTabImportant) {
      setStatus("Current tab is marked Important");
    } else if (state.isActiveTabLocked) {
      setStatus("Current tab is locked");
    } else {
      setStatus("Current tab is normal");
    }
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Could not load popup", true);
  }
}

toggleImportantBtn.addEventListener("click", () => {
  runAction(async () => {
    if (activeTabId == null) {
      setStatus("No active tab found", true);
      return;
    }

    const result = await sendMessage({ action: "toggleImportant", tabId: activeTabId });
    toggleImportantBtn.textContent = result.isImportant ? "Unmark Important" : "Mark as Important";
    setStatus(result.isImportant ? "Tab marked Important" : "Important removed");
    scheduleRefresh();
  });
});

toggleLockBtn.addEventListener("click", () => {
  runAction(async () => {
    if (activeTabId == null) {
      setStatus("No active tab found", true);
      return;
    }

    const result = await sendMessage({ action: "toggleLock", tabId: activeTabId });
    toggleLockBtn.textContent = result.isLocked ? "Unlock Current Tab" : "Lock Current Tab";
    setStatus(result.isLocked ? "Tab locked" : "Tab unlocked");
    scheduleRefresh();
  });
});

closeTabsBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "closeTabs", scope: "current" });
    setStatus(`Closed ${result.closedCount} tab(s)`);
    refreshPopupState();
  });
});

closeOthersBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "closeTabsByDirection", direction: "others" });
    setStatus(`Closed ${result.closedCount} other tab(s)`);
    refreshPopupState();
  });
});

closeLeftBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "closeTabsByDirection", direction: "left" });
    setStatus(`Closed ${result.closedCount} tab(s) on the left`);
    refreshPopupState();
  });
});

closeRightBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "closeTabsByDirection", direction: "right" });
    setStatus(`Closed ${result.closedCount} tab(s) on the right`);
    refreshPopupState();
  });
});

closeSameSiteBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "closeSameSite", scope: "current" });
    const target = result.domain || "same site";
    setStatus(`Closed ${result.closedCount} tab(s) from ${target}`);
    refreshPopupState();
  });
});

closeDuplicatesBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "closeDuplicates", scope: "current" });
    setStatus(`Closed ${result.closedCount} duplicate tab(s)`);
    refreshPopupState();
  });
});

closeInactiveBtn.addEventListener("click", () => {
  runAction(async () => {
    const hours = Number(inactiveHoursInput.value) || 24;
    const result = await sendMessage({ action: "closeInactive", scope: "current", hours });
    setStatus(`Closed ${result.closedCount} inactive tab(s)`);
    refreshPopupState();
  });
});

discardInactiveBtn.addEventListener("click", () => {
  runAction(async () => {
    const hours = Number(inactiveHoursInput.value) || 24;
    const result = await sendMessage({ action: "discardInactive", scope: "current", hours });
    setStatus(`Freed RAM from ${result.discardedCount} tab(s)`);
    refreshPopupState();
  });
});

restoreClosedBtn.addEventListener("click", () => {
  runAction(async () => {
    const result = await sendMessage({ action: "restoreClosed" });
    if (result.restored) {
      setStatus("Restored last closed tab/session");
    } else {
      setStatus(result.reason || "Nothing to restore", true);
    }
    refreshPopupState();
  });
});

refreshPopupState();

chrome.tabs.onCreated.addListener(() => {
  scheduleRefresh();
});

chrome.tabs.onRemoved.addListener(() => {
  scheduleRefresh();
});

chrome.tabs.onUpdated.addListener(() => {
  scheduleRefresh();
});

chrome.tabs.onActivated.addListener(() => {
  scheduleRefresh();
});

chrome.windows.onFocusChanged.addListener(() => {
  scheduleRefresh();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    scheduleRefresh(0);
  }
});
