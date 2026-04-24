// Content script — runs on *.losscontrol360.com/pages/cases/*
// Handles: extraction, blob fetch, API result application, original restore

// Store original state on first extraction
var originalOrder = [];    // Array of photoIds in original DOM order
var originalLabels = {};   // Map of photoId -> original label text

chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
  try {
    switch (message.action) {
      case 'extractImages':
        handleExtract(sendResponse);
        break;
      case 'fetchImageBlob':
        handleFetchBlob(message.imageUrl, sendResponse);
        return true;
      case 'applyApiResults':
        handleApplyApiResults(message.results, sendResponse);
        break;
      case 'restoreOriginal':
        handleRestoreOriginal(sendResponse);
        break;
      default:
        sendResponse({ error: 'Unknown action: ' + message.action });
    }
  } catch (err) {
    sendResponse({ error: 'Content script error: ' + err.message });
  }
  return true;
});

// ═══════════════════════════════════════════
// EXTRACT IMAGES
// ═══════════════════════════════════════════
function handleExtract(sendResponse) {
  var baseUrl = window.location.origin;
  var meta = extractMetadata();

  var sortable = document.querySelector('#sortable');
  if (!sortable || sortable.querySelectorAll('li').length === 0) {
    sendResponse({ error: 'NOT_ORDER_PHOTOS_PAGE', meta: meta });
    return;
  }

  var images = extractFromSortableGrid(baseUrl);

  // Save original order and labels on first extraction
  if (originalOrder.length === 0) {
    originalOrder = images.map(function(img) { return img.photoId; });
    images.forEach(function(img) {
      originalLabels[img.photoId] = img.label;
    });
  }

  sendResponse({ meta: meta, images: images });
}

function extractMetadata() {
  var meta = {
    surveyNumber: '',
    insuredName: '',
    policyNumber: '',
    pageTitle: document.title || ''
  };

  var surveyMatch = document.title.match(/#(\d+)/);
  if (surveyMatch) meta.surveyNumber = surveyMatch[1];

  var detailItems = document.querySelectorAll('.caseinfo-detail-item');
  detailItems.forEach(function(item) {
    var label = item.querySelector('span');
    if (!label) return;
    var labelText = label.textContent.trim().toLowerCase();

    // Get only text nodes outside the <span>
    var value = '';
    item.childNodes.forEach(function(node) {
      if (node !== label && node.nodeType === Node.TEXT_NODE) {
        value += node.textContent;
      }
    });
    value = value.replace(/\u00a0/g, '').trim();

    if (labelText.includes('insured')) meta.insuredName = value;
    else if (labelText.includes('policy')) meta.policyNumber = value;
    else if (labelText.includes('survey')) meta.surveyNumber = value || meta.surveyNumber;
  });

  return meta;
}

function extractFromSortableGrid(baseUrl) {
  var items = document.querySelectorAll('#sortable > li');
  var images = [];

  items.forEach(function(li) {
    var img = li.querySelector('img[alt="Case Photo"]');
    var labelInput = li.querySelector('input[type="text"][id*="txtOtherDesc"]');
    var photoIdInput = li.querySelector('input[type="hidden"][id*="hfPhotoID"]');

    if (!img) return;

    var thumbnailSrc = img.getAttribute('src') || '';
    var label = labelInput ? labelInput.value.trim() : '(No label)';
    var photoId = photoIdInput ? photoIdInput.value : '';

    var fullResSrc = thumbnailSrc.replace(/-175\.jpg/, '.jpg');
    var thumbnailUrl = thumbnailSrc.startsWith('http') ? thumbnailSrc : baseUrl + thumbnailSrc;
    var fullResUrl = fullResSrc.startsWith('http') ? fullResSrc : baseUrl + fullResSrc;

    images.push({
      label: label,
      photoId: photoId,
      thumbnailUrl: thumbnailUrl,
      fullResUrl: fullResUrl
    });
  });

  return images;
}

// ═══════════════════════════════════════════
// APPLY API RESULTS
// Renames labels on page + reorders DOM to match API response order
// ═══════════════════════════════════════════
function handleApplyApiResults(results, sendResponse) {
  var sortable = document.querySelector('#sortable');
  if (!sortable) {
    sendResponse({ error: 'Cannot find #sortable element on this page.' });
    return;
  }

  var items = Array.from(sortable.querySelectorAll('li'));
  if (items.length === 0) {
    sendResponse({ error: 'No images found on page.' });
    return;
  }

  // Save originals if not yet saved
  if (originalOrder.length === 0) {
    originalOrder = items.map(function(li) { return getPhotoId(li); });
    items.forEach(function(li) {
      originalLabels[getPhotoId(li)] = getLabel(li);
    });
  }

  // Build a map of photoId -> result for quick lookup
  var resultMap = {};
  results.forEach(function(r) {
    resultMap[r.photoId] = r;
  });

  // Step 1: Rename labels on the page (update <input> values)
  items.forEach(function(li) {
    var photoId = getPhotoId(li);
    var result = resultMap[photoId];
    if (result && result.verifiedLabel) {
      var labelInput = li.querySelector('input[type="text"][id*="txtOtherDesc"]');
      if (labelInput) {
        labelInput.value = result.verifiedLabel;
      }
    }
  });

  // Step 2: Reorder DOM to match API response array order
  // Build ordered list: API results first (in order), then any images not in API response
  var apiOrderIds = results.map(function(r) { return r.photoId; });

  var orderedItems = [];

  // First: items that are in the API response, in API order
  apiOrderIds.forEach(function(photoId) {
    var li = items.find(function(item) { return getPhotoId(item) === photoId; });
    if (li) orderedItems.push(li);
  });

  // Then: any remaining items not in API response (keep their relative order)
  items.forEach(function(li) {
    var photoId = getPhotoId(li);
    if (apiOrderIds.indexOf(photoId) === -1) {
      orderedItems.push(li);
    }
  });

  // Apply new order to DOM
  orderedItems.forEach(function(li) { sortable.appendChild(li); });

  // Re-extract and return updated data
  var baseUrl = window.location.origin;
  var images = extractFromSortableGrid(baseUrl);
  sendResponse({ success: true, images: images });
}

// ═══════════════════════════════════════════
// RESTORE ORIGINAL ORDER + LABELS
// ═══════════════════════════════════════════
function handleRestoreOriginal(sendResponse) {
  var sortable = document.querySelector('#sortable');
  if (!sortable) {
    sendResponse({ error: 'Cannot find #sortable element on this page.' });
    return;
  }

  var items = Array.from(sortable.querySelectorAll('li'));
  if (items.length === 0) {
    sendResponse({ error: 'No images found on page.' });
    return;
  }

  // Step 1: Restore original labels
  items.forEach(function(li) {
    var photoId = getPhotoId(li);
    if (originalLabels[photoId]) {
      var labelInput = li.querySelector('input[type="text"][id*="txtOtherDesc"]');
      if (labelInput) {
        labelInput.value = originalLabels[photoId];
      }
    }
  });

  // Step 2: Restore original order
  if (originalOrder.length > 0) {
    var sorted = items.slice().sort(function(a, b) {
      return originalOrder.indexOf(getPhotoId(a)) - originalOrder.indexOf(getPhotoId(b));
    });
    sorted.forEach(function(li) { sortable.appendChild(li); });
  }

  // Re-extract and return
  var baseUrl = window.location.origin;
  var images = extractFromSortableGrid(baseUrl);
  sendResponse({ success: true, images: images });
}

// ═══════════════════════════════════════════
// FETCH IMAGE AS BLOB
// ═══════════════════════════════════════════
function handleFetchBlob(imageUrl, sendResponse) {
  fetch(imageUrl, { credentials: 'include' })
    .then(function(response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.blob();
    })
    .then(function(blob) {
      var reader = new FileReader();
      reader.onloadend = function() {
        sendResponse({
          dataUrl: reader.result,
          type: blob.type,
          size: blob.size
        });
      };
      reader.onerror = function() {
        sendResponse({ error: 'FileReader error for ' + imageUrl });
      };
      reader.readAsDataURL(blob);
    })
    .catch(function(err) {
      sendResponse({ error: 'Fetch failed: ' + err.message });
    });

  return true;
}

// ═══════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════
function getLabel(li) {
  var input = li.querySelector('input[type="text"][id*="txtOtherDesc"]');
  return input ? input.value.trim() : '';
}

function getPhotoId(li) {
  var hid = li.querySelector('input[type="hidden"][id*="hfPhotoID"]');
  return hid ? hid.value : li.id;
}
