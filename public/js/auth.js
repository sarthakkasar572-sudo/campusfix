(function () {
  const { api } = window.CampusFix;

  function showError(msg) {
    const box = document.getElementById('authError');
    if (!box) return;
    box.textContent = msg;
    box.classList.remove('hidden');
  }

  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    document.getElementById('fillStudentBtn')?.addEventListener('click', () => {
      document.getElementById('email').value = 'student@campusfix.edu';
      document.getElementById('password').value = 'Student@123';
    });
    document.getElementById('fillAdminBtn')?.addEventListener('click', () => {
      document.getElementById('email').value = 'admin@campusfix.edu';
      document.getElementById('password').value = 'Admin@123';
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      document.getElementById('authError').classList.add('hidden');
      const btn = document.getElementById('loginSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Logging in...';

      try {
        const { user } = await api('/api/auth/login', {
          method: 'POST',
          body: {
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value
          }
        });
        window.location.href = user.role === 'admin' ? '/admin-dashboard.html' : '/student-dashboard.html';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Log In';
      }
    });
  }

  const registerForm = document.getElementById('registerForm');
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      document.getElementById('authError').classList.add('hidden');
      const btn = document.getElementById('registerSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Creating account...';

      try {
        await api('/api/auth/register', {
          method: 'POST',
          body: {
            full_name: document.getElementById('fullName').value.trim(),
            email: document.getElementById('email').value.trim(),
            student_id_or_roll: document.getElementById('studentId').value.trim(),
            phone: document.getElementById('phone').value.trim(),
            password: document.getElementById('password').value
          }
        });
        window.location.href = '/student-dashboard.html';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Sign Up & Continue';
      }
    });
  }
})();
