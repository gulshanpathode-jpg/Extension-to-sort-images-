// ── Config ──
var API_ENDPOINT = 'http://164.52.205.183/pipeline'; // TODO: Replace

// ── State ──
var currentImages = [];
var currentMeta = null;
var currentSort = 'original';
var isProcessing = false;
var apiResults = null; // Stored API response results array

// ── DOM References ──
var gallery = document.getElementById('imageGallery');
var statusMessage = document.getElementById('statusMessage');
var searchInput = document.getElementById('searchInput');
var imageCount = document.getElementById('imageCount');
var surveyMeta = document.getElementById('surveyMeta');
var metaSurvey = document.getElementById('metaSurvey');
var metaInsured = document.getElementById('metaInsured');
var metaPolicy = document.getElementById('metaPolicy');
var btnRefresh = document.getElementById('btnRefresh');
var btnCopyLabels = document.getElementById('btnCopyLabels');
var btnDisplayDescriptions = document.getElementById('btnDisplayDescriptions');
var btnSortOriginal = document.getElementById('btnSortOriginal');
var btnSortApi = document.getElementById('btnSortApi');
var sortControls = document.getElementById('sortControls');
var footerSection = document.getElementById('footerSection');
var progressSection = document.getElementById('progressSection');
var progressLabel = document.getElementById('progressLabel');
var progressCount = document.getElementById('progressCount');
var progressBar = document.getElementById('progressBar');
var progressDetail = document.getElementById('progressDetail');
var toast = document.getElementById('toast');

// ── Init ──
document.addEventListener('DOMContentLoaded', function () {
  btnRefresh.addEventListener('click', extractImages);
  btnCopyLabels.addEventListener('click', copyAllLabels);
  btnDisplayDescriptions.addEventListener('click', displayDescriptions);

  btnSortOriginal.addEventListener('click', function () {
    if (isProcessing) return;
    applyOriginal();
  });

  btnSortApi.addEventListener('click', function () {
    if (isProcessing || !apiResults) return;
    applyApiSort();
  });

  searchInput.addEventListener('input', filterImages);

  extractImages();
});

// ═══════════════════════════════════════════
// EXTRACT IMAGES
// ═══════════════════════════════════════════
function extractImages() {
  showProgress('Extracting images...', '', 0, 1, 'Connecting to page...');

  chrome.runtime.sendMessage({ action: 'extractImages' }, function (response) {
    hideProgress();

    if (chrome.runtime.lastError) {
      showError('Could not connect. Make sure you\'re on an LC360 survey page.');
      return;
    }

    if (!response) {
      showError('No response from content script. Try refreshing the LC360 page.');
      return;
    }

    if (response.error === 'NOT_ORDER_PHOTOS_PAGE') {
      if (response.meta) updateMeta(response.meta);
      showNotOrderPhotosPage();
      return;
    }

    if (response.error) {
      showError(response.error);
      return;
    }

    if (!response.images || response.images.length === 0) {
      showEmpty();
      return;
    }

    currentImages = response.images;
    currentMeta = response.meta;
    currentSort = 'original';

    if (response.meta) updateMeta(response.meta);
    updateSortButtons('original');
    sortControls.classList.remove('hidden');
    footerSection.classList.remove('hidden');
    statusMessage.classList.add('hidden');
    renderGallery(currentImages);
  });
}

// ═══════════════════════════════════════════
// SORT: APPLY API RESULTS (rename + reorder on page)
// ═══════════════════════════════════════════
function applyApiSort() {
  if (!apiResults) return;

  showProgress('Applying API sort...', '', 0, 1, 'Renaming labels and reordering on page...');

  chrome.runtime.sendMessage({
    action: 'applyApiResults',
    results: apiResults
  }, function (response) {
    hideProgress();

    if (chrome.runtime.lastError || !response) {
      showToast('Failed to apply API sort');
      return;
    }

    if (response.error) {
      showToast('Error: ' + response.error);
      return;
    }

    if (response.images) {
      currentImages = response.images;
      currentSort = 'api';
      updateSortButtons('api');
      renderGallery(currentImages);
      showToast('API sort applied! Labels renamed on page.');
    }
  });
}

// ═══════════════════════════════════════════
// SORT: RESTORE ORIGINAL (labels + order)
// ═══════════════════════════════════════════
function applyOriginal() {
  showProgress('Restoring original...', '', 0, 1, 'Restoring original labels and order...');

  chrome.runtime.sendMessage({ action: 'restoreOriginal' }, function (response) {
    hideProgress();

    if (chrome.runtime.lastError || !response) {
      showToast('Failed to restore original');
      return;
    }

    if (response.error) {
      showToast('Error: ' + response.error);
      return;
    }

    if (response.images) {
      currentImages = response.images;
      currentSort = 'original';
      updateSortButtons('original');
      renderGallery(currentImages);
      showToast('Original order and labels restored.');
    }
  });
}

function updateSortButtons(activeSort) {
  // Original button
  btnSortOriginal.classList.toggle('active', activeSort === 'original');

  // API Sort button — active or enabled/disabled
  btnSortApi.classList.toggle('active', activeSort === 'api');

  if (apiResults) {
    btnSortApi.disabled = false;
    btnSortApi.classList.remove('disabled');
  } else {
    btnSortApi.disabled = true;
    btnSortApi.classList.add('disabled');
  }
}

// ═══════════════════════════════════════════
// DISPLAY IMAGE DESCRIPTIONS
// Fetch blobs → POST to API → store results → open results tab → enable API Sort
// ═══════════════════════════════════════════
async function displayDescriptions() {
  if (isProcessing || currentImages.length === 0) return;

  isProcessing = true;
  btnDisplayDescriptions.disabled = true;

  var total = currentImages.length;
  var imageBlobs = [];

  // Step 1: Fetch all image blobs
  showProgress('Fetching images...', '0 / ' + total, 0, total, 'Downloading full-resolution images...');

  for (var i = 0; i < total; i++) {
    var img = currentImages[i];

    updateProgress(
      'Fetching images...',
      (i + 1) + ' / ' + total,
      i + 1,
      total,
      'Downloading: ' + img.label
    );

    try {
      var blobData = await fetchImageBlob(img.fullResUrl);
      imageBlobs.push({
        photoId: img.photoId,
        label: img.label,
        blob: blobData.blob,
        filename: img.photoId + '.jpg'
      });
    } catch (err) {
      console.error('Failed to fetch image:', img.label, err);
      imageBlobs.push({
        photoId: img.photoId,
        label: img.label,
        blob: null,
        filename: img.photoId + '.jpg',
        error: err.message
      });
    }
  }

  // Step 2: Build FormData
  updateProgress('Preparing upload...', '', total, total, 'Building request payload...');

  var formData = new FormData();

  var metadata = imageBlobs.map(function (item, index) {
    return {
      photoId: item.photoId,
      label: item.label,
      order: index
    };
  });

  // formData.append('data', JSON.stringify(metadata)); 
  var surveyNumber = (currentMeta && currentMeta.surveyNumber) ? currentMeta.surveyNumber : '';
  formData.append('survey_number', surveyNumber);
  formData.append('data', JSON.stringify(metadata));

  imageBlobs.forEach(function (item) {
    if (item.blob) {
      formData.append('files', item.blob, item.filename);
    }
  });

  // Step 3: POST to API
  updateProgress('Sending to API...', '', total, total, 'Uploading images and metadata...');

  try {
    var response = await fetch(API_ENDPOINT, {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      throw new Error('API returned HTTP ' + response.status);
    }

    var apiResult = await response.json();

    // Step 4: Store API results — this enables the "API Sort" button
    apiResults = apiResult.results || [];

    // Enable API Sort button
    btnSortApi.disabled = false;
    btnSortApi.classList.remove('disabled');

    updateProgress('Processing results...', '', total, total, 'Opening results page...');

    // Step 5: Build results data and open in new tab
    var resultsData = {
      meta: {
        surveyNumber: currentMeta ? currentMeta.surveyNumber : '',
        insuredName: currentMeta ? currentMeta.insuredName : '',
        policyNumber: currentMeta ? currentMeta.policyNumber : ''
      },
      results: apiResults,
      thumbnails: {}
    };

    currentImages.forEach(function (img) {
      resultsData.thumbnails[img.photoId] = img.thumbnailUrl;
      resultsData.thumbnails[img.photoId + '_full'] = img.fullResUrl;
    });

    chrome.runtime.sendMessage({
      action: 'openResultsTab',
      data: resultsData
    });

    hideProgress();
    showToast('Results ready! API Sort is now available.');

  } catch (err) {
    hideProgress();
    showToast('API error: ' + err.message);
    console.error('API call failed:', err);
  }

  isProcessing = false;
  btnDisplayDescriptions.disabled = false;
}

function fetchImageBlob(imageUrl) {
  return new Promise(function (resolve, reject) {
    chrome.runtime.sendMessage(
      { action: 'fetchImageBlob', imageUrl: imageUrl },
      function (response) {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response || response.error) {
          reject(new Error(response ? response.error : 'No response'));
          return;
        }

        var byteString = atob(response.dataUrl.split(',')[1]);
        var mimeType = response.type || 'image/jpeg';
        var ab = new ArrayBuffer(byteString.length);
        var ia = new Uint8Array(ab);
        for (var j = 0; j < byteString.length; j++) {
          ia[j] = byteString.charCodeAt(j);
        }
        var blob = new Blob([ab], { type: mimeType });

        resolve({ blob: blob, type: mimeType, size: response.size });
      }
    );
  });
}

// ═══════════════════════════════════════════
// PROGRESS BAR
// ═══════════════════════════════════════════
function showProgress(label, count, current, total, detail) {
  progressSection.classList.remove('hidden');
  updateProgress(label, count, current, total, detail);
}

function updateProgress(label, count, current, total, detail) {
  progressLabel.textContent = label;
  progressCount.textContent = count;
  var pct = total > 0 ? Math.round((current / total) * 100) : 0;
  progressBar.style.width = pct + '%';
  progressDetail.textContent = detail;
}

function hideProgress() {
  progressSection.classList.add('hidden');
  progressBar.style.width = '0%';
}

// ═══════════════════════════════════════════
// RENDER GALLERY
// ═══════════════════════════════════════════
function updateMeta(meta) {
  currentMeta = meta;
  metaSurvey.textContent = meta.surveyNumber || '—';
  metaInsured.textContent = meta.insuredName || '—';
  metaPolicy.textContent = meta.policyNumber || '—';
  surveyMeta.classList.remove('hidden');
}

function renderGallery(images) {
  gallery.innerHTML = '';
  imageCount.textContent = images.length;

  images.forEach(function (img, idx) {
    var card = document.createElement('div');
    card.className = 'image-card';
    card.setAttribute('data-label', img.label.toLowerCase());
    card.setAttribute('title', 'Click to open full resolution: ' + img.label);

    card.innerHTML =
      '<span class="card-index">' + (idx + 1) + '</span>' +
      '<div class="card-thumb">' +
      '<img src="' + img.thumbnailUrl + '" alt="' + escapeHtml(img.label) + '" loading="lazy" />' +
      '</div>' +
      '<div class="card-info">' +
      '<div class="card-label">' + escapeHtml(img.label) + '</div>' +
      '<div class="card-id">' + img.photoId.substring(0, 18) + '...</div>' +
      '</div>' +
      '<div class="card-actions">' +
      '<button class="card-action-btn" data-action="open" title="Open full resolution">' +
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>' +
      '<polyline points="15 3 21 3 21 9"/>' +
      '<line x1="10" y1="14" x2="21" y2="3"/>' +
      '</svg>' +
      '</button>' +
      '<button class="card-action-btn" data-action="copy" title="Copy label">' +
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
      '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>' +
      '<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>' +
      '</svg>' +
      '</button>' +
      '</div>';

    card.addEventListener('click', function (e) {
      if (e.target.closest('.card-action-btn')) return;
      window.open(img.fullResUrl, '_blank');
    });

    card.querySelectorAll('.card-action-btn').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (btn.dataset.action === 'open') {
          window.open(img.fullResUrl, '_blank');
        } else if (btn.dataset.action === 'copy') {
          copyToClipboard(img.label);
        }
      });
    });

    gallery.appendChild(card);
  });
}

function filterImages() {
  var query = searchInput.value.toLowerCase().trim();

  if (!query) {
    renderGallery(currentImages);
    return;
  }

  var filtered = currentImages.filter(function (img) {
    return img.label.toLowerCase().includes(query);
  });

  if (filtered.length === 0) {
    gallery.innerHTML = '<div class="no-filter-results">No images match your filter.</div>';
    imageCount.textContent = '0';
  } else {
    renderGallery(filtered);
  }
}

function copyAllLabels() {
  if (currentImages.length === 0) {
    showToast('No images to copy');
    return;
  }

  var labelText = currentImages
    .map(function (img, i) { return (i + 1) + '. ' + img.label; })
    .join('\n');

  copyToClipboard(labelText, 'All labels copied!');
}

// ═══════════════════════════════════════════
// UI STATES
// ═══════════════════════════════════════════
function showNotOrderPhotosPage() {
  gallery.innerHTML = '';
  sortControls.classList.add('hidden');
  footerSection.classList.add('hidden');
  statusMessage.innerHTML = '\u26A0\uFE0F Please navigate to the <strong>Order Photos</strong> page to extract images.';
  statusMessage.className = 'status-message warning';
  statusMessage.classList.remove('hidden');
  imageCount.textContent = '0';
}

function showError(msg) {
  gallery.innerHTML = '';
  sortControls.classList.add('hidden');
  footerSection.classList.add('hidden');
  statusMessage.innerHTML = msg;
  statusMessage.className = 'status-message error';
  statusMessage.classList.remove('hidden');
  imageCount.textContent = '0';
}

function showEmpty() {
  sortControls.classList.add('hidden');
  footerSection.classList.add('hidden');
  gallery.innerHTML =
    '<div class="empty-state">' +
    '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
    '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>' +
    '<circle cx="8.5" cy="8.5" r="1.5"/>' +
    '<polyline points="21 15 16 10 5 21"/>' +
    '</svg>' +
    '<span>No images found on this page.</span>' +
    '<span style="font-size: 11px;">Navigate to a survey with photos and try again.</span>' +
    '</div>';
  statusMessage.classList.add('hidden');
  imageCount.textContent = '0';
}

// ═══════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════
function copyToClipboard(text, toastMsg) {
  navigator.clipboard.writeText(text).then(function () {
    showToast(toastMsg || 'Copied!');
  }).catch(function () {
    showToast('Copy failed');
  });
}

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(function () { toast.classList.add('hidden'); }, 2000);
}

function escapeHtml(str) {
  var div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
