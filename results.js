chrome.runtime.onMessage.addListener(function(message) {
      if (message.action === 'displayResults') {
        renderResults(message.data);
      }
    });

    function renderResults(data) {
      document.getElementById('loadingState').style.display = 'none';
      document.getElementById('resultsContainer').style.display = 'block';

      document.getElementById('rSurvey').textContent = data.meta.surveyNumber || '—';
      document.getElementById('rInsured').textContent = data.meta.insuredName || '—';
      document.getElementById('rPolicy').textContent = data.meta.policyNumber || '—';

      var results = data.results || [];
      var thumbnails = data.thumbnails || {};

      var totalCount = results.length;
      var correctCount = results.filter(function(r) { return r.isCorrect; }).length;
      var incorrectCount = totalCount - correctCount;

      document.getElementById('statTotal').textContent = totalCount + ' Total';
      document.getElementById('statCorrect').textContent = correctCount + ' Correct';
      document.getElementById('statIncorrect').textContent = incorrectCount + ' Changed';

      var grid = document.getElementById('resultsGrid');
      grid.innerHTML = '';

      results.forEach(function(result, index) {
        var thumbUrl = thumbnails[result.photoId] || '';
        var fullUrl = thumbnails[result.photoId + '_full'] || thumbUrl;

        var card = document.createElement('div');
        card.className = 'result-card';

        var badgeClass = result.isCorrect ? 'correct' : 'incorrect';
        var badgeIcon = result.isCorrect ? '\u2713' : '\u2717';
        var badgeText = result.isCorrect ? 'Correct' : 'Changed';

        card.innerHTML =
          '<div class="card-image" title="Click to open full resolution">' +
            '<div class="order-badge">#' + (index + 1) + '</div>' +
            '<img src="' + escapeHtml(thumbUrl) + '" alt="' + escapeHtml(result.originalLabel) + '" loading="lazy" />' +
          '</div>' +
          '<div class="card-body">' +
            '<div class="label-row">' +
              '<span class="label-tag">Original</span>' +
              '<span class="label-value">' + escapeHtml(result.originalLabel || '') + '</span>' +
            '</div>' +
            '<div class="label-row">' +
              '<span class="label-tag">Verified</span>' +
              '<span class="label-value">' + escapeHtml(result.verifiedLabel || '') + '</span>' +
            '</div>' +
            '<div class="label-changed-row">' +
              '<span class="label-tag">Label</span>' +
              '<span class="badge ' + badgeClass + '">' + badgeIcon + ' ' + badgeText + '</span>' +
            '</div>' +
            '<div class="description-box">' +
              '<div class="desc-label">Description</div>' +
              '<div class="desc-text">' + escapeHtml(result.modelDescription || 'No description available.') + '</div>' +
            '</div>' +
            '<div class="photo-id-text">' + escapeHtml(result.photoId || '') + '</div>' +
          '</div>';

        var imgArea = card.querySelector('.card-image');
        imgArea.addEventListener('click', function() {
          if (fullUrl) window.open(fullUrl, '_blank');
        });

        grid.appendChild(card);
      });
    }

    function escapeHtml(str) {
      var div = document.createElement('div');
      div.textContent = str;
      return div.innerHTML;
    }