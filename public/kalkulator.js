(function () {
  const displayEl = document.getElementById('calc-display');
  const exprEl = document.getElementById('calc-expr');
  const gridEl = document.getElementById('calc-grid');
  const btnToModal = document.getElementById('calc-to-modal');
  const btnToTagihan = document.getElementById('calc-to-tagihan');
  const inputModal = document.getElementById('harga_modal');
  const inputTagihan = document.getElementById('total_tagihan');

  if (!displayEl || !gridEl) return;

  let current = '0';
  let prev = null;
  let op = null;
  let resetNext = false;

  const OP_SYMBOL = { '+': '+', '-': '-', '*': '×', '/': '÷' };

  function formatDisplay(val) {
    return String(val);
  }

  function updateScreen() {
    displayEl.textContent = formatDisplay(current);
    if (exprEl) {
      exprEl.textContent = prev !== null && op ? `${prev} ${OP_SYMBOL[op]}` : '\u00A0';
    }
  }

  function hitung(a, b, operator) {
    const x = Number(a);
    const y = Number(b);
    if (operator === '+') return x + y;
    if (operator === '-') return x - y;
    if (operator === '*') return x * y;
    if (operator === '/') return y === 0 ? 'Error' : x / y;
    return y;
  }

  function inputDigit(d) {
    if (current === 'Error') current = '0';
    if (resetNext) {
      current = d === '.' ? '0.' : d;
      resetNext = false;
    } else if (d === '.') {
      if (!current.includes('.')) current += '.';
    } else {
      current = current === '0' ? d : current + d;
    }
    updateScreen();
  }

  function inputOp(nextOp) {
    if (current === 'Error') {
      clearAll();
      return;
    }
    if (prev !== null && op && !resetNext) {
      const hasil = hitung(prev, current, op);
      if (hasil === 'Error') {
        current = 'Error';
        prev = null;
        op = null;
        resetNext = true;
        updateScreen();
        return;
      }
      const rounded = Math.round(hasil * 1e8) / 1e8;
      current = String(rounded);
      prev = rounded;
    } else {
      prev = Number(current);
    }
    op = nextOp;
    resetNext = true;
    updateScreen();
  }

  function equals() {
    if (prev === null || !op) return;
    const hasil = hitung(prev, current, op);
    if (hasil === 'Error') {
      current = 'Error';
    } else {
      current = String(Math.round(hasil * 1e8) / 1e8);
    }
    prev = null;
    op = null;
    resetNext = true;
    updateScreen();
  }

  function clearAll() {
    current = '0';
    prev = null;
    op = null;
    resetNext = false;
    updateScreen();
  }

  function backspace() {
    if (resetNext || current === 'Error') {
      current = '0';
      resetNext = false;
    } else {
      current = current.length > 1 ? current.slice(0, -1) : '0';
    }
    updateScreen();
  }

  gridEl.addEventListener('click', function (e) {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const val = btn.getAttribute('data-value');

    if (action === 'digit') inputDigit(val);
    else if (action === 'op') inputOp(val);
    else if (action === 'equals') equals();
    else if (action === 'clear') clearAll();
    else if (action === 'back') backspace();
  });

  function copyResultTo(targetInput) {
    if (!targetInput || current === 'Error') return;
    const num = Math.round(Number(current));
    if (Number.isFinite(num) && num >= 0) {
      targetInput.value = String(num);
      targetInput.focus();
    }
  }

  if (btnToModal) {
    btnToModal.addEventListener('click', function () {
      copyResultTo(inputModal);
    });
  }

  if (btnToTagihan) {
    btnToTagihan.addEventListener('click', function () {
      copyResultTo(inputTagihan);
    });
  }

  updateScreen();
})();
