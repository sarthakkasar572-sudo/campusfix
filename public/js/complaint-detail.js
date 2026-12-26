(async function () {
  const { api, requireAuth, wireLogoutButton, clearEl, el, makeBadge, formatStatus, formatDate, showToast } =
    window.CampusFix;

  wireLogoutButton();
  const user = await requireAuth();
  if (!user) return;

  const backLink = document.getElementById('backDashboardLink');
  if (backLink) {
    backLink.href = user.role === 'admin' ? '/admin-dashboard.html' : '/student-dashboard.html';
  }

  const params = new URLSearchParams(window.location.search);
  const complaintId = params.get('id');
  if (!complaintId) {
    const errBox = document.getElementById('detailError');
    errBox.textContent = 'Missing complaint ID.';
    errBox.classList.remove('hidden');
    return;
  }

  let selectedRating = 0;

  function updateStars(value) {
    selectedRating = value;
    document.querySelectorAll('#starPicker .star-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.value) <= value);
    });
  }

  document.querySelectorAll('#starPicker .star-btn').forEach((btn) => {
    btn.addEventListener('click', () => updateStars(Number(btn.dataset.value)));
  });

  function addMetaRow(container, label, value) {
    const row = el('div', { style: 'display:flex; justify-content:space-between; gap:10px; border-bottom:1px solid #f1f5f9; padding-bottom:6px;' });
    row.appendChild(el('span', { style: 'color:var(--ink-subtle);' }, label));
    row.appendChild(el('strong', { style: 'text-align:right;' }, value));
    container.appendChild(row);
  }

  function renderStepper(status) {
    const stepper = document.getElementById('statusStepper');
    if (!stepper) return;
    clearEl(stepper);

    if (status === 'rejected') {
      stepper.className = 'stepper-rejected';
      stepper.textContent = 'This complaint was reviewed and closed as Rejected. See timeline notes for details.';
      return;
    }

    stepper.className = 'stepper';
    const stages = [
      { key: 'submitted', label: 'Submitted' },
      { key: 'under_review', label: 'Under Review' },
      { key: 'in_progress', label: 'In Progress' },
      { key: 'resolved', label: 'Resolved' }
    ];
    const currentIdx = stages.findIndex((s) => s.key === status);

    stages.forEach((stage, idx) => {
      let cls = 'step-node';
      let marker = String(idx + 1);
      if (status === 'resolved') {
        cls += ' resolved-done';
        marker = '✓';
      } else if (idx < currentIdx) {
        cls += ' done';
        marker = '✓';
      } else if (idx === currentIdx) {
        cls += ' active';
      }
      const node = el('div', { className: cls });
      node.appendChild(el('span', { className: 'step-circle' }, marker));
      node.appendChild(el('span', { className: 'step-label' }, stage.label));
      stepper.appendChild(node);
    });
  }

  async function loadDetail() {
    try {
      const data = await api(`/api/complaints/${complaintId}`);
      const c = data.complaint;

      document.getElementById('detailError').classList.add('hidden');
      document.getElementById('detailContent').classList.remove('hidden');

      document.getElementById('ticketCode').textContent = c.ticket_code;
      document.getElementById('ticketTitle').textContent = c.title;
      document.getElementById('ticketSub').textContent = `${c.department_name} • ${c.category_name} • Reported ${formatDate(c.created_at)}`;
      document.getElementById('ticketDescription').textContent = c.description;
      renderStepper(c.status);

      const badges = document.getElementById('headerBadges');
      clearEl(badges);
      badges.appendChild(makeBadge(formatStatus(c.status), `status-${c.status}`));
      badges.appendChild(makeBadge(c.priority, `priority-${c.priority}`));
      if (c.is_anonymous) badges.appendChild(makeBadge('Anonymous', 'anon-badge'));

      // Allow owner to withdraw only if still submitted; admin can delete
      const headerActions = document.getElementById('headerActions');
      clearEl(headerActions);
      if (user.role === 'admin' || c.status === 'submitted') {
        const delBtn = el('button', { type: 'button', className: 'btn btn-danger btn-sm' }, user.role === 'admin' ? 'Delete Ticket' : 'Withdraw Complaint');
        delBtn.addEventListener('click', async () => {
          if (!confirm('Are you sure you want to remove this complaint?')) return;
          try {
            await api(`/api/complaints/${c.id}`, { method: 'DELETE' });
            showToast('Complaint removed.', 'success');
            window.location.href = user.role === 'admin' ? '/admin-dashboard.html' : '/student-dashboard.html';
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
        headerActions.appendChild(delBtn);
      }

      // Attachments
      const attWrap = document.getElementById('attachmentsWrap');
      const attList = document.getElementById('attachmentsList');
      clearEl(attList);
      if (data.attachments && data.attachments.length) {
        for (const att of data.attachments) {
          const img = el('img', { src: att.url, alt: att.original_name, className: 'attachment-img' });
          attList.appendChild(img);
          attList.appendChild(el('div', { className: 'form-hint' }, `${att.original_name} (${Math.round(att.file_size_bytes / 1024)} KB)`));
        }
        attWrap.classList.remove('hidden');
      } else {
        attWrap.classList.add('hidden');
      }

      // Meta summary
      const meta = document.getElementById('ticketMetaList');
      clearEl(meta);
      addMetaRow(meta, 'Reporter', c.student_name);
      addMetaRow(meta, 'Roll / ID', c.student_roll || '—');
      addMetaRow(meta, 'Location', `${c.location_building}${c.location_room ? ', ' + c.location_room : ''}`);
      addMetaRow(meta, 'Department', c.department_name);
      addMetaRow(meta, 'Category', c.category_name);
      addMetaRow(meta, 'Assigned To', c.assigned_admin_name || 'Unassigned');
      addMetaRow(meta, 'Last Updated', formatDate(c.updated_at));
      if (c.resolved_at) addMetaRow(meta, 'Resolved At', formatDate(c.resolved_at));

      // Admin controls & AI insights
      if (user.role === 'admin') {
        document.getElementById('adminControlsCard').classList.remove('hidden');
        document.getElementById('internalToggleWrap').classList.remove('hidden');
        document.getElementById('adminStatus').value = c.status;
        document.getElementById('adminPriority').value = c.priority;

        if (data.ai_insight) {
          const aiCard = document.getElementById('aiInsightCard');
          const aiBody = document.getElementById('aiInsightBody');
          clearEl(aiBody);
          aiBody.appendChild(el('strong', {}, `${data.ai_insight.predicted_category} • ${String(data.ai_insight.predicted_priority).toUpperCase()}`));
          aiBody.appendChild(el('div', { className: 'form-hint' }, `Confidence: ${Math.round((data.ai_insight.confidence_score || 0) * 100)}% • Engine: ${data.ai_insight.model_version}`));
          aiBody.appendChild(el('div', { className: 'form-hint', style: 'margin-top:4px;' }, data.ai_insight.summary_text));
          if (data.ai_insight.duplicate_of_ticket) {
            aiBody.appendChild(el('div', { className: 'form-hint', style: 'color:#b45309; font-weight:700;' }, `Possible duplicate of ${data.ai_insight.duplicate_of_ticket}`));
          }
          aiCard.classList.remove('hidden');
        }
      }

      // Comments
      const commentsList = document.getElementById('commentsList');
      clearEl(commentsList);
      if (!data.comments.length) {
        commentsList.appendChild(el('p', { className: 'form-hint' }, 'No messages yet.'));
      } else {
        for (const cm of data.comments) {
          const cls = `comment-item ${cm.is_internal ? 'is-internal' : cm.author_role === 'admin' ? 'is-admin' : ''}`;
          const item = el('div', { className: cls });
          const head = el('div', { className: 'comment-head' });
          const who = el('strong', {}, cm.author_name + (cm.is_internal ? ' (Internal Note)' : cm.author_role === 'admin' ? ' • Staff' : ''));
          head.appendChild(who);
          head.appendChild(el('span', {}, formatDate(cm.created_at)));
          item.appendChild(head);
          item.appendChild(el('div', { style: 'white-space:pre-wrap;' }, cm.message));
          commentsList.appendChild(item);
        }
      }

      // Timeline
      const timeline = document.getElementById('timelineList');
      clearEl(timeline);
      for (const upd of data.updates) {
        const item = el('div', { className: `timeline-item ${upd.new_status === 'resolved' ? 'is-resolved' : ''}` });
        item.appendChild(el('span', { className: 'timeline-dot' }));
        const head = el('div', { className: 'timeline-head' });
        head.appendChild(makeBadge(formatStatus(upd.new_status), `status-${upd.new_status}`));
        item.appendChild(head);
        item.appendChild(el('p', { className: 'timeline-note' }, upd.note || 'Status updated.'));
        item.appendChild(el('div', { className: 'timeline-meta' }, `${upd.updated_by_name} • ${formatDate(upd.created_at)}`));
        timeline.appendChild(item);
      }

      // Feedback (show when resolved)
      const fbSection = document.getElementById('feedbackSection');
      const fbExisting = document.getElementById('feedbackExisting');
      const fbForm = document.getElementById('feedbackForm');
      if (data.feedback) {
        fbSection.classList.remove('hidden');
        fbForm.classList.add('hidden');
        fbExisting.classList.remove('hidden');
        clearEl(fbExisting);
        fbExisting.appendChild(el('strong', {}, `Student Rating: ${'★'.repeat(data.feedback.rating)}${'☆'.repeat(5 - data.feedback.rating)} (${data.feedback.rating}/5)`));
        if (data.feedback.comment) {
          fbExisting.appendChild(el('p', { style: 'margin:6px 0 0;' }, data.feedback.comment));
        }
      } else if (c.status === 'resolved' && user.role === 'student') {
        fbSection.classList.remove('hidden');
        fbExisting.classList.add('hidden');
        fbForm.classList.remove('hidden');
      } else {
        fbSection.classList.add('hidden');
      }
    } catch (err) {
      const errBox = document.getElementById('detailError');
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  }

  document.getElementById('commentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = document.getElementById('commentMessage').value.trim();
    if (!message) return;
    try {
      await api(`/api/complaints/${complaintId}/comments`, {
        method: 'POST',
        body: {
          message,
          is_internal: user.role === 'admin' && document.getElementById('isInternal').checked
        }
      });
      document.getElementById('commentMessage').value = '';
      showToast('Comment posted.', 'success');
      await loadDetail();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('adminStatusForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/admin/complaints/${complaintId}/assign`, {
        method: 'PATCH',
        body: { priority: document.getElementById('adminPriority').value }
      });
      await api(`/api/admin/complaints/${complaintId}/status`, {
        method: 'PATCH',
        body: {
          status: document.getElementById('adminStatus').value,
          note: document.getElementById('adminNote').value.trim()
        }
      });
      document.getElementById('adminNote').value = '';
      showToast('Complaint updated and student notified.', 'success');
      await loadDetail();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('feedbackForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (selectedRating < 1) {
      showToast('Please select a star rating (1 to 5).', 'error');
      return;
    }
    try {
      await api(`/api/complaints/${complaintId}/feedback`, {
        method: 'POST',
        body: {
          rating: selectedRating,
          comment: document.getElementById('feedbackComment').value.trim()
        }
      });
      showToast('Thank you for your feedback!', 'success');
      await loadDetail();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  await loadDetail();
})();
