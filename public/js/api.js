/* Shared frontend helpers for CampusFix (safe DOM rendering, API fetch, auth guard) */
window.CampusFix = (function () {
  async function api(path, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: {},
      ...options
    };

    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }

    const res = await fetch(path, opts);
    let data = {};
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await res.json();
    }

    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function showToast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function formatStatus(status) {
    return String(status || '').replace(/_/g, ' ');
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function makeBadge(text, className) {
    const span = document.createElement('span');
    span.className = `badge ${className}`;
    span.textContent = text;
    return span;
  }

  function clearEl(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  }

  function el(tag, attrs = {}, text = '') {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') node.className = v;
      else if (k === 'href') node.setAttribute('href', v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    if (text) node.textContent = text;
    return node;
  }

  async function requireAuth(expectedRole = null) {
    try {
      const { user } = await api('/api/auth/me');
      if (expectedRole && user.role !== expectedRole) {
        window.location.href = user.role === 'admin' ? '/admin-dashboard.html' : '/student-dashboard.html';
        return null;
      }
      const userLabel = document.getElementById('navUserName');
      if (userLabel) userLabel.textContent = `${user.full_name} (${user.role})`;
      return user;
    } catch {
      window.location.href = '/login.html';
      return null;
    }
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.href = '/index.html';
    }
  }

  function wireLogoutButton() {
    const btn = document.getElementById('logoutBtn');
    if (btn) btn.addEventListener('click', logout);
  }

  return {
    api,
    showToast,
    formatStatus,
    formatDate,
    makeBadge,
    clearEl,
    el,
    requireAuth,
    logout,
    wireLogoutButton
  };
})();
