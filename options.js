const DEFAULT_SETTINGS = {
  tabLimit: 15,
  inactiveHours: 24,
  protectedDomains: [],
  autoEnforceLimit: false,
  keepPinnedTabs: true,
  keepAudibleTabs: true
};

const tabLimitInput = document.getElementById("tabLimit");
const inactiveHoursInput = document.getElementById("inactiveHours");
const protectedDomainsInput = document.getElementById("protectedDomains");
const autoEnforceLimitInput = document.getElementById("autoEnforceLimit");
const keepPinnedTabsInput = document.getElementById("keepPinnedTabs");
const keepAudibleTabsInput = document.getElementById("keepAudibleTabs");
const saveBtn = document.getElementById("save");
const saveStatus = document.getElementById("saveStatus");

function normalizeDomains(text) {
  return [...new Set(
    text
      .split(/\n|,/)
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean)
  )];
}

function loadSettings() {
  chrome.storage.sync.get(DEFAULT_SETTINGS, (settings) => {
    tabLimitInput.value = Number(settings.tabLimit) || DEFAULT_SETTINGS.tabLimit;
    inactiveHoursInput.value = Number(settings.inactiveHours) || DEFAULT_SETTINGS.inactiveHours;
    protectedDomainsInput.value = (settings.protectedDomains || []).join("\n");
    autoEnforceLimitInput.checked = Boolean(settings.autoEnforceLimit);
    keepPinnedTabsInput.checked = settings.keepPinnedTabs !== false;
    keepAudibleTabsInput.checked = settings.keepAudibleTabs !== false;
  });
}

saveBtn.addEventListener("click", () => {
  const nextSettings = {
    tabLimit: Math.max(1, Number(tabLimitInput.value) || DEFAULT_SETTINGS.tabLimit),
    inactiveHours: Math.max(1, Number(inactiveHoursInput.value) || DEFAULT_SETTINGS.inactiveHours),
    protectedDomains: normalizeDomains(protectedDomainsInput.value),
    autoEnforceLimit: autoEnforceLimitInput.checked,
    keepPinnedTabs: keepPinnedTabsInput.checked,
    keepAudibleTabs: keepAudibleTabsInput.checked
  };

  chrome.runtime.sendMessage({ action: "saveSettings", settings: nextSettings }, (result) => {
    if (!result || result.saved !== true) {
      saveStatus.textContent = "Could not save settings.";
      return;
    }

    const note =
      result.remainingOverLimit > 0
        ? `Saved. Closed ${result.closedCount} tab(s), ${result.remainingOverLimit} protected tab(s) still over limit.`
        : `Saved. Closed ${result.closedCount} tab(s) to enforce limit.`;

    saveStatus.textContent = note;
    setTimeout(() => {
      saveStatus.textContent = "";
    }, 2600);
  });
});

loadSettings();
