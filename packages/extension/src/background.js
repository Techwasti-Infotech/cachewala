chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'CACHEWALA_OPEN_EXPLORER') {
    chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
    sendResponse({ ok: true });
    return true;
  }
  return false;
});
