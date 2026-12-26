(async function () {
  const { api, requireAuth, wireLogoutButton, clearEl, el, makeBadge, formatStatus, showToast } = window.CampusFix;

  wireLogoutButton();
  const user = await requireAuth('admin');
  if (!user) return;

  async function loadDepartments() {
    const data = await api('/api/departments');
    const sel = document.getElementById('admDeptFilter');
    for (const d of data.departments || []) {
      sel.appendChild(el('option', { value: String(d.id) }, d.name));
    }
  }

  function renderBars(containerId, items, colorClassFn) {
    const container = document.getElementById(containerId);
    clearEl(container);
    const max = Math.max(1, ...items.map((i) => i.count));
    for (const item of items) {
      const row = el('div', { className: 'bar-row' });
      row.appendChild(el('span', {}, item.label));
      const track = el('div', { className: 'bar-track' });
      const pct = Math.round((item.count / max) * 100);
      const fill = el('div', { className: `bar-fill ${colorClassFn ? colorClassFn(item) : ''}` });
      fill.style.width = `${item.count > 0 ? Math.max(6, pct) : 0}%`;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el('strong', { style: 'text-align:right;' }, String(item.count)));
      container.appendChild(row);
    }
  }

  async function loadAnalytics() {
    const data = await api('/api/admin/analytics/summary');
    document.getElementById('admTotal').textContent = data.total_complaints;
    const openCount =
      (data.by_status.submitted || 0) +
      (data.by_status.under_review || 0) +
      (data.by_status.in_progress || 0);
    document.getElementById('admOpen').textContent = openCount;
    document.getElementById('admResolved').textContent = data.by_status.resolved || 0;
    document.getElementById('admRating').textContent =
      data.feedback_avg !== null ? `${data.feedback_avg} / 5` : '—';

    renderBars(
      'deptChart',
      (data.by_department || []).map((d) => ({ label: d.name, count: d.count }))
    );

    renderBars(
      'priorityChart',
      [
        { key: 'urgent', label: 'Urgent', count: data.by_priority.urgent || 0 },
        { key: 'high', label: 'High', count: data.by_priority.high || 0 },
        { key: 'medium', label: 'Medium', count: data.by_priority.medium || 0 },
        { key: 'low', label: 'Low', count: data.by_priority.low || 0 }
      ],
      (item) => `priority-${item.key}`
    );
  }

  async function loadComplaints() {
    const params = new URLSearchParams();
    const q = document.getElementById('admSearch').value.trim();
    const status = document.getElementById('admStatusFilter').value;
    const priority = document.getElementById('admPriorityFilter').value;
    const dept = document.getElementById('admDeptFilter').value;
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (dept) params.set('department_id', dept);

    const data = await api(`/api/admin/complaints?${params.toString()}`);
    const tbody = document.getElementById('admTableBody');
    clearEl(tbody);

    if (!data.complaints.length) {
      const tr = el('tr');
      const td = el('td', { colspan: '7', className: 'form-hint', style: 'text-align:center; padding:28px;' }, 'No matching complaints found.');
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    for (const c of data.complaints) {
      const tr = el('tr');

      const tdCode = el('td');
      tdCode.appendChild(el('span', { className: 'ticket-code' }, c.ticket_code));
      tr.appendChild(tdCode);

      const tdIssue = el('td');
      const titleLink = el('a', { href: `/complaint-detail.html?id=${c.id}`, style: 'font-weight:600; color:var(--ink);' }, c.title);
      tdIssue.appendChild(titleLink);
      tdIssue.appendChild(el('div', { className: 'form-hint' }, `${c.location_building}${c.location_room ? ' • ' + c.location_room : ''}`));
      if (c.attachment_count) {
        tdIssue.appendChild(makeBadge(`${c.attachment_count} Photo`, 'photo-tag'));
      }
      tr.appendChild(tdIssue);

      tr.appendChild(el('td', {}, c.department_name));

      const tdRep = el('td');
      tdRep.appendChild(el('span', {}, c.student_name));
      if (c.is_anonymous) {
        tdRep.appendChild(document.createElement('br'));
        tdRep.appendChild(makeBadge('Hidden', 'anon-badge'));
      }
      tr.appendChild(tdRep);

      const tdPri = el('td');
      tdPri.appendChild(makeBadge(c.priority, `priority-${c.priority}`));
      tr.appendChild(tdPri);

      const tdStat = el('td');
      tdStat.appendChild(makeBadge(formatStatus(c.status), `status-${c.status}`));
      tr.appendChild(tdStat);

      const tdAct = el('td');
      tdAct.appendChild(el('a', { href: `/complaint-detail.html?id=${c.id}`, className: 'btn btn-secondary btn-sm' }, 'Manage'));
      tr.appendChild(tdAct);

      tbody.appendChild(tr);
    }
  }

  async function refreshAll() {
    try {
      await Promise.all([loadAnalytics(), loadComplaints()]);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.getElementById('admApplyBtn').addEventListener('click', loadComplaints);
  document.getElementById('refreshAdminBtn').addEventListener('click', refreshAll);
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    const params = new URLSearchParams();
    const status = document.getElementById('admStatusFilter').value;
    const priority = document.getElementById('admPriorityFilter').value;
    const dept = document.getElementById('admDeptFilter').value;
    if (status) params.set('status', status);
    if (priority) params.set('priority', priority);
    if (dept) params.set('department_id', dept);
    window.location.href = `/api/admin/complaints/export/csv?${params.toString()}`;
  });
  document.getElementById('admStatusFilter').addEventListener('change', loadComplaints);
  document.getElementById('admPriorityFilter').addEventListener('change', loadComplaints);
  document.getElementById('admDeptFilter').addEventListener('change', loadComplaints);
  document.getElementById('admSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadComplaints();
  });

  await loadDepartments();
  await refreshAll();
})();
