const status = document.getElementById("status");
const toggleLockBtn = document.getElementById("toggleLock");
const closeTabsBtn = document.getElementById("closeTabs");
const closeDuplicatesBtn = document.getElementById("closeDuplicates");
const closeInactiveBtn = document.getElementById("closeInactive");
const discardInactiveBtn = document.getElementById("discardInactive");
const restoreClosedBtn = document.getElementById("restoreClosed");
const inactiveHoursInput = document.getElementById("inactiveHours");

let activeTabId = null;

function sendMessage(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, resolve);
  });
}

function setStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

async function refreshPopupState() {
  const state = await sendMessage({ action: "getPopupState" });
  activeTabId = state.activeTabId;

  inactiveHoursInput.value = state.settings.inactiveHours;
  toggleLockBtn.textContent = state.isActiveTabLocked ? "Unlock Current Tab" : "Lock Current Tab";

  if (activeTabId == null) {
    setStatus("No active tab found", true);
    return;
  }

  setStatus(state.isActiveTabLocked ? "Current tab is locked" : "Current tab is unlocked");
}

toggleLockBtn.addEventListener("click", async () => {
  if (activeTabId == null) {
    setStatus("No active tab found", true);
    return;
  }

  const result = await sendMessage({ action: "toggleLock", tabId: activeTabId });
  toggleLockBtn.textContent = result.isLocked ? "Unlock Current Tab" : "Lock Current Tab";
  setStatus(result.isLocked ? "Tab locked" : "Tab unlocked");
});

closeTabsBtn.addEventListener("click", async () => {
  const result = await sendMessage({ action: "closeTabs", scope: "current" });
  setStatus(`Closed ${result.closedCount} tab(s)`);
  refreshPopupState();
});

closeDuplicatesBtn.addEventListener("click", async () => {
  const result = await sendMessage({ action: "closeDuplicates", scope: "current" });
  setStatus(`Closed ${result.closedCount} duplicate tab(s)`);
});

closeInactiveBtn.addEventListener("click", async () => {
  const hours = Number(inactiveHoursInput.value) || 24;
  const result = await sendMessage({ action: "closeInactive", scope: "current", hours });
  setStatus(`Closed ${result.closedCount} inactive tab(s)`);
});

discardInactiveBtn.addEventListener("click", async () => {
  const hours = Number(inactiveHoursInput.value) || 24;
  const result = await sendMessage({ action: "discardInactive", scope: "current", hours });
  setStatus(`Freed RAM from ${result.discardedCount} tab(s)`);
});

restoreClosedBtn.addEventListener("click", async () => {
  const result = await sendMessage({ action: "restoreClosed" });
  if (result.restored) {
    setStatus("Restored last closed tab/session");
  } else {
    setStatus(result.reason || "Nothing to restore", true);
  }
});

refreshPopupState();
