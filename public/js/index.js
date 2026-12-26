(async function () {
  const { api, clearEl, el } = window.CampusFix;

  // Load safe aggregate stats on landing page
  try {
    const stats = await api('/api/stats/public');
    document.getElementById('statTotal').textContent = stats.total_complaints;
    document.getElementById('statResolved').textContent = stats.resolved_complaints;
    document.getElementById('statActive').textContent = stats.active_complaints;
    document.getElementById('statDepts').textContent = stats.departments_count;
    document.getElementById('statRating').textContent =
      stats.average_rating !== null ? `${stats.average_rating} / 5` : 'New';
  } catch {
    // Keep placeholders quietly if API isn't loaded
  }

  // Load campus department directory cards
  try {
    const deptGrid = document.getElementById('landingDeptGrid');
    const data = await api('/api/departments');
    if (deptGrid && data.departments && data.departments.length) {
      clearEl(deptGrid);
      for (const d of data.departments) {
        const card = el('div', { className: 'dept-card' });
        card.appendChild(el('strong', {}, d.name));
        card.appendChild(el('span', {}, d.description || d.contact_email));
        deptGrid.appendChild(card);
      }
    }
  } catch {
    // Non-blocking
  }

  // If already logged in, offer quick dashboard shortcut
  try {
    const { user } = await api('/api/auth/me');
    const nav = document.getElementById('landingNav');
    if (nav && user) {
      const target = user.role === 'admin' ? '/admin-dashboard.html' : '/student-dashboard.html';
      clearEl(nav);
      nav.appendChild(
        el(
          'a',
          { href: target, className: 'btn btn-primary' },
          user.role === 'admin' ? 'Open Admin Dashboard' : 'Open My Dashboard'
        )
      );
    }
  } catch {
    // Not logged in — normal landing nav stays
  }
})();
