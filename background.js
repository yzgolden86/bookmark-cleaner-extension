const DEFAULT_SETTINGS = {
  autoRemoveSameFolderDuplicates: true,
  requestTimeoutMs: 7000,
  concurrentChecks: 10
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set(DEFAULT_SETTINGS);
});

const openCleanerTab = async () => {
  const url = chrome.runtime.getURL("dashboard/index.html");
  await chrome.tabs.create({ url });
};

chrome.action.onClicked.addListener(() => {
  openCleanerTab();
});
