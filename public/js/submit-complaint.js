(async function () {
  const { api, requireAuth, wireLogoutButton, clearEl, el, showToast } = window.CampusFix;

  wireLogoutButton();
  const user = await requireAuth();
  if (!user) return;

  let categories = [];

  try {
    const data = await api('/api/categories');
    categories = data.categories || [];
    const sel = document.getElementById('category');
    clearEl(sel);
    sel.appendChild(el('option', { value: '' }, 'Select a category...'));
    for (const c of categories) {
      sel.appendChild(el('option', { value: String(c.id) }, `${c.name} (${c.department_name})`));
    }
  } catch (err) {
    showToast('Could not load categories: ' + err.message, 'error');
  }

  // Update default priority when user chooses a category
  document.getElementById('category').addEventListener('change', (e) => {
    const cat = categories.find((c) => String(c.id) === e.target.value);
    if (cat) {
      document.getElementById('priority').value = cat.default_priority;
    }
  });

  // Live character counters
  const titleInput = document.getElementById('title');
  const descInput = document.getElementById('description');
  titleInput.addEventListener('input', () => {
    document.getElementById('titleCount').textContent = `${titleInput.value.length} / 140`;
  });
  descInput.addEventListener('input', () => {
    document.getElementById('descCount').textContent = `${descInput.value.length} / 2500`;
  });

  // Safe image preview + drag-and-drop highlight
  const dropzone = document.getElementById('photoDropzone');
  const dropzoneTitle = document.getElementById('dropzoneTitle');
  const photoEl = document.getElementById('photo');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, () => dropzone.classList.remove('is-dragover'));
    });
  }

  photoEl.addEventListener('change', (e) => {
    const preview = document.getElementById('photoPreview');
    const file = e.target.files && e.target.files[0];
    if (!file) {
      preview.classList.add('hidden');
      preview.removeAttribute('src');
      if (dropzoneTitle) dropzoneTitle.textContent = 'Click to choose a photo or drag & drop here';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Photo must be 5 MB or smaller.', 'error');
      e.target.value = '';
      preview.classList.add('hidden');
      return;
    }
    if (dropzoneTitle) dropzoneTitle.textContent = `Selected: ${file.name} (${Math.round(file.size / 1024)} KB)`;
    const url = URL.createObjectURL(file);
    preview.src = url;
    preview.classList.remove('hidden');
  });

  // Smart Suggest button (calls Python AI if configured, otherwise rule-based preview)
  document.getElementById('aiSuggestBtn').addEventListener('click', async () => {
    const title = document.getElementById('title').value.trim();
    const description = document.getElementById('description').value.trim();
    const locationBuilding = document.getElementById('building').value.trim();
    const resultBox = document.getElementById('aiSuggestResult');

    if (title.length < 3 && description.length < 5) {
      showToast('Type a short title or description first.', 'error');
      return;
    }

    const btn = document.getElementById('aiSuggestBtn');
    btn.disabled = true;
    btn.textContent = 'Analyzing...';

    try {
      const { suggestion } = await api('/api/ai/suggest', {
        method: 'POST',
        body: { title, description, location_building: locationBuilding }
      });

      if (suggestion.category_id) {
        document.getElementById('category').value = String(suggestion.category_id);
      }
      if (suggestion.predicted_priority) {
        document.getElementById('priority').value = suggestion.predicted_priority;
      }

      clearEl(resultBox);
      resultBox.appendChild(
        el('strong', {}, `Suggested: ${suggestion.predicted_category} • ${suggestion.predicted_priority.toUpperCase()} priority `)
      );
      resultBox.appendChild(el('span', {}, `(${Math.round(suggestion.confidence_score * 100)}% confidence)`));
      resultBox.appendChild(el('div', { className: 'form-hint' }, suggestion.summary_text));
      if (suggestion.duplicate_of_ticket) {
        resultBox.appendChild(
          el('div', { className: 'form-hint', style: 'color:#b45309; font-weight:600;' }, `Possible similar open ticket: ${suggestion.duplicate_of_ticket}`)
        );
      }
      resultBox.classList.remove('hidden');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Smart Suggest (AI Preview)';
    }
  });

  // Submit complaint form (multipart/form-data to support optional photo)
  document.getElementById('complaintForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('formError');
    errBox.classList.add('hidden');

    const btn = document.getElementById('submitComplaintBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';

    try {
      const fd = new FormData();
      fd.append('title', document.getElementById('title').value.trim());
      fd.append('description', document.getElementById('description').value.trim());
      fd.append('category_id', document.getElementById('category').value);
      fd.append('priority', document.getElementById('priority').value);
      fd.append('location_building', document.getElementById('building').value.trim());
      fd.append('location_room', document.getElementById('room').value.trim());
      fd.append('is_anonymous', document.getElementById('isAnonymous').checked ? 'true' : 'false');

      const photoInput = document.getElementById('photo');
      if (photoInput.files && photoInput.files[0]) {
        fd.append('photo', photoInput.files[0]);
      }

      const data = await api('/api/complaints', { method: 'POST', body: fd });
      showToast(`Ticket ${data.complaint.ticket_code} submitted!`, 'success');
      window.location.href = `/complaint-detail.html?id=${data.complaint.id}`;
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = 'Submit Complaint';
    }
  });
})();
