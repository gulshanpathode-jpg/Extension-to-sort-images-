chrome.runtime.onInstalled.addListener(function() {
  chrome.action.disable();

  chrome.declarativeContent.onPageChanged.removeRules(undefined, function() {
    chrome.declarativeContent.onPageChanged.addRules([{
      conditions: [
        new chrome.declarativeContent.PageStateMatcher({
          pageUrl: { hostSuffix: 'losscontrol360.com', pathPrefix: '/pages/cases/' }
        })
      ],
      actions: [new chrome.declarativeContent.ShowAction()]
    }]);
  });
});

chrome.action.onClicked.addListener(async function(tab) {
  if (tab.url && tab.url.includes('losscontrol360.com')) {
    await chrome.sidePanel.open({ tabId: tab.id });
  }
});

chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
  // Messages that go to content script
  var contentActions = [
    'extractImages',
    'fetchImageBlob',
    'applyApiResults',
    'restoreOriginal'
  ];

  if (contentActions.indexOf(message.action) !== -1) {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, message, function(response) {
          if (chrome.runtime.lastError) {
            sendResponse({ error: 'Could not connect to LC360 page. Make sure you are on a survey page and refresh if needed.' });
          } else {
            sendResponse(response);
          }
        });
      } else {
        sendResponse({ error: 'No active tab found.' });
      }
    });
    return true;
  }

  // Open results page in a new tab
  if (message.action === 'openResultsTab') {
    chrome.tabs.create({ url: 'results.html' }, function(tab) {
      chrome.tabs.onUpdated.addListener(function listener(tabId, changeInfo) {
        if (tabId === tab.id && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          chrome.tabs.sendMessage(tab.id, {
            action: 'displayResults',
            data: message.data
          });
        }
      });
      sendResponse({ success: true });
    });
    return true;
  }
});
