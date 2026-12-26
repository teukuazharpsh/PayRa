(function () {
  const tabs = document.querySelectorAll('.tab-btn');
  const formUser = document.getElementById('form-user');
  const formAdmin = document.getElementById('form-admin');

  tabs.forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      const target = btn.getAttribute('data-tab');
      tabs.forEach(function (t) {
        t.classList.toggle('active', t.getAttribute('data-tab') === target);
      });
      formUser.classList.toggle('hidden', target !== 'user');
      formAdmin.classList.toggle('hidden', target !== 'admin');
    });
  });
})();
