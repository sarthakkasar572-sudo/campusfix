(async function () {
  const { api, requireAuth, wireLogoutButton, clearEl, el, makeBadge, formatStatus, formatDate, showToast } =
    window.CampusFix;

  wireLogoutButton();
  const user = await requireAuth('student');
  if (!user) return;

  async function loadTickets() {
    const params = new URLSearchParams();
    const status = document.getElementById('statusFilter').value;
    const q = document.getElementById('searchInput').value.trim();
    if (status) params.set('status', status);
    if (q) params.set('q', q);

    try {
      const data = await api(`/api/complaints/my?${params.toString()}`);
      document.getElementById('kpiTotal').textContent = data.summary.total;
      document.getElementById('kpiReview').textContent = data.summary.under_review + data.summary.submitted;
      document.getElementById('kpiProgress').textContent = data.summary.in_progress;
      document.getElementById('kpiResolved').textContent = data.summary.resolved;

      const container = document.getElementById('ticketsContainer');
      clearEl(container);

      if (!data.complaints.length) {
        const empty = el('div', { className: 'empty-state' });
        empty.appendChild(el('h3', {}, 'No complaints found'));
        empty.appendChild(el('p', {}, 'Submit your first campus issue to start tracking it here.'));
        empty.appendChild(el('a', { href: '/submit-complaint.html', className: 'btn btn-primary btn-sm' }, 'Report a Problem'));
        container.appendChild(empty);
        return;
      }

      for (const t of data.complaints) {
        const card = el('article', { className: 'ticket-card' });

        const left = el('div');
        const topRow = el('div', { className: 'ticket-badges' });
        topRow.appendChild(el('span', { className: 'ticket-code' }, t.ticket_code));
        topRow.appendChild(makeBadge(formatStatus(t.status), `status-${t.status}`));
        topRow.appendChild(makeBadge(t.priority, `priority-${t.priority}`));
        if (t.is_anonymous) {
          topRow.appendChild(makeBadge('Anonymous', 'anon-badge'));
        }
        left.appendChild(topRow);

        const titleEl = el('h3');
        titleEl.appendChild(el('a', { href: `/complaint-detail.html?id=${t.id}` }, t.title));
        left.appendChild(titleEl);

        const meta = el('div', { className: 'ticket-meta' });
        meta.appendChild(el('span', {}, `${t.department_name} • ${t.category_name}`));
        meta.appendChild(
          el('span', {}, `${t.location_building}${t.location_room ? ' — ' + t.location_room : ''}`)
        );
        meta.appendChild(el('span', {}, `Updated ${formatDate(t.updated_at)}`));
        if (t.attachment_count > 0) meta.appendChild(el('span', {}, `${t.attachment_count} photo`));
        left.appendChild(meta);

        const right = el('div');
        right.appendChild(el('a', { href: `/complaint-detail.html?id=${t.id}`, className: 'btn btn-secondary btn-sm' }, 'View Details'));

        card.appendChild(left);
        card.appendChild(right);
        container.appendChild(card);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function loadNotifications() {
    try {
      const data = await api('/api/notifications');
      document.getElementById('unreadCount').textContent = data.unread_count;
      const list = document.getElementById('notifList');
      clearEl(list);

      if (!data.notifications.length) {
        list.appendChild(el('p', { className: 'form-hint' }, 'No notifications yet.'));
        return;
      }

      for (const n of data.notifications) {
        const item = el('div', { className: `notif-item ${n.is_read ? '' : 'unread'}` });
        const body = el('div');
        body.appendChild(el('strong', {}, n.title));
        body.appendChild(el('div', { className: 'form-hint' }, n.message));
        body.appendChild(el('div', { className: 'form-hint' }, formatDate(n.created_at)));
        item.appendChild(body);

        if (n.complaint_id) {
          item.appendChild(
            el(
              'a',
              {
                href: `/complaint-detail.html?id=${n.complaint_id}`,
                className: 'btn btn-ghost btn-sm',
                onclick: async () => {
                  if (!n.is_read) {
                    try {
                      await api(`/api/notifications/${n.id}/read`, { method: 'PATCH' });
                    } catch {
                      // non-blocking
                    }
                  }
                }
              },
              'Open'
            )
          );
        }
        list.appendChild(item);
      }
    } catch {
      // non-blocking
    }
  }

  document.getElementById('applyFilterBtn').addEventListener('click', loadTickets);
  document.getElementById('statusFilter').addEventListener('change', loadTickets);
  document.getElementById('searchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadTickets();
  });

  async function quickTrack() {
    const code = document.getElementById('quickTrackCode').value.trim().toUpperCase();
    if (!code) return;
    try {
      const data = await api(`/api/complaints/track/${encodeURIComponent(code)}`);
      window.location.href = `/complaint-detail.html?id=${data.complaint.id}`;
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
  document.getElementById('quickTrackBtn')?.addEventListener('click', quickTrack);
  document.getElementById('quickTrackCode')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') quickTrack();
  });

  document.getElementById('toggleNotifBtn').addEventListener('click', () => {
    document.getElementById('notifPanel').classList.toggle('hidden');
  });

  document.getElementById('markAllReadBtn').addEventListener('click', async () => {
    try {
      await api('/api/notifications/read-all', { method: 'PATCH' });
      showToast('All notifications marked read.', 'success');
      loadNotifications();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  await Promise.all([loadTickets(), loadNotifications()]);
})();
