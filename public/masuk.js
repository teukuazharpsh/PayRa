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

  const kodeBoxes = Array.from(document.querySelectorAll('.kode-box'));
  kodeBoxes.forEach(function (box, idx) {
    box.addEventListener('input', function () {
      const cleaned = box.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
      box.value = cleaned;
      if (cleaned.length === 3 && idx < kodeBoxes.length - 1) {
        kodeBoxes[idx + 1].focus();
      }
    });

    box.addEventListener('keydown', function (e) {
      if (e.key === 'Backspace' && box.value.length === 0 && idx > 0) {
        kodeBoxes[idx - 1].focus();
      }
    });

    box.addEventListener('paste', function (e) {
      const pasted = (e.clipboardData || window.clipboardData).getData('text');
      const cleaned = pasted.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleaned.length >= 6) {
        e.preventDefault();
        kodeBoxes[0].value = cleaned.slice(0, 3);
        kodeBoxes[1].value = cleaned.slice(3, 6);
        kodeBoxes[2].value = cleaned.slice(6, 9);
        kodeBoxes[2].focus();
      }
    });
  });
})();
