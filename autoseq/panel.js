'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
let currentDomain = '';
let elemLibrary = {};   // { domain: [{id, name, selector, tag}] }
let sequences = [];     // [{id, name, steps, repeat, infinite}]
let currentSeqId = null;
let isSelecting = false;
let seqIdCounter = 0;
let stepIdCounter = 0;

// ─── Storage helpers ──────────────────────────────────────────────────────────
async function loadStorage() {
  const r = await chrome.storage.local.get(['elemLibrary', 'sequences']);
  elemLibrary = r.elemLibrary || {};
  sequences = r.sequences || [];
  if (sequences.length > 0) {
    seqIdCounter = Math.max(...sequences.map(s => s.id || 0)) + 1;
  }
}

async function saveStorage() {
  await chrome.storage.local.set({ elemLibrary, sequences });
}

// ─── Domain detection ─────────────────────────────────────────────────────────
async function updateDomain() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0] && tabs[0].url) {
      const url = new URL(tabs[0].url);
      currentDomain = url.hostname;
      document.getElementById('domainLabel').textContent = currentDomain;
    }
  } catch (e) {
    currentDomain = '';
  }
}

function getDomainElems() {
  return elemLibrary[currentDomain] || [];
}

function setDomainElems(elems) {
  elemLibrary[currentDomain] = elems;
}

// ─── Tab switching ────────────────────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

// ─── Element management ───────────────────────────────────────────────────────
function renderElemList() {
  const list = document.getElementById('elemList');
  const elems = getDomainElems();
  if (elems.length === 0) {
    list.innerHTML = '<div class="empty-state">등록된 요소가 없습니다</div>';
    return;
  }
  list.innerHTML = '';
  elems.forEach(elem => {
    const item = document.createElement('div');
    item.className = 'elem-item';
    item.dataset.id = elem.id;

    const rowTop = document.createElement('div');
    rowTop.className = 'elem-item-row';

    const nameEl = document.createElement('span');
    nameEl.className = 'elem-name';
    nameEl.textContent = elem.name;
    nameEl.title = '클릭하여 이름 편집';

    const tagEl = document.createElement('span');
    tagEl.className = 'elem-tag';
    tagEl.textContent = elem.tag || '';

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-danger btn-sm';
    delBtn.textContent = '삭제';

    rowTop.appendChild(nameEl);
    rowTop.appendChild(tagEl);
    rowTop.appendChild(delBtn);

    const selEl = document.createElement('div');
    selEl.className = 'elem-selector';
    selEl.textContent = elem.selector;
    selEl.title = '클릭하여 셀렉터 편집';

    item.appendChild(rowTop);
    item.appendChild(selEl);
    list.appendChild(item);

    // Name inline edit
    nameEl.addEventListener('click', () => {
      const input = document.createElement('input');
      input.className = 'elem-name-input';
      input.value = elem.name;
      rowTop.replaceChild(input, nameEl);
      input.focus();
      input.select();

      const finish = () => {
        const val = input.value.trim();
        if (val) {
          elem.name = val;
          saveStorage();
        }
        rowTop.replaceChild(nameEl, input);
        nameEl.textContent = elem.name;
      };
      input.addEventListener('blur', finish);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        if (e.key === 'Escape') { input.value = elem.name; input.blur(); }
      });
    });

    // Selector inline edit
    selEl.addEventListener('click', () => {
      const input = document.createElement('input');
      input.className = 'elem-selector-input';
      input.value = elem.selector;
      item.replaceChild(input, selEl);
      input.focus();
      input.select();

      const finish = () => {
        const val = input.value.trim();
        if (val) {
          elem.selector = val;
          saveStorage();
        }
        item.replaceChild(selEl, input);
        selEl.textContent = elem.selector;
      };
      input.addEventListener('blur', finish);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        if (e.key === 'Escape') { input.value = elem.selector; input.blur(); }
      });
    });

    // Delete
    delBtn.addEventListener('click', () => {
      const elems = getDomainElems().filter(e => e.id !== elem.id);
      setDomainElems(elems);
      saveStorage();
      renderElemList();
    });
  });
}

document.getElementById('btnAddElem').addEventListener('click', async () => {
  if (isSelecting) {
    isSelecting = false;
    document.getElementById('selectHint').classList.remove('visible');
    document.getElementById('btnAddElem').textContent = '+ 요소 추가 (클릭 선택)';
    await chrome.storage.local.set({ cmd: { type: 'CANCEL_SELECT', ts: Date.now() } });
    return;
  }
  isSelecting = true;
  document.getElementById('selectHint').classList.add('visible');
  document.getElementById('btnAddElem').textContent = '✕ 선택 취소';
  await chrome.storage.local.set({ cmd: { type: 'START_SELECT', ts: Date.now() } });
});

// ─── Sequence list ────────────────────────────────────────────────────────────
function renderSeqList() {
  const list = document.getElementById('seqList');
  if (sequences.length === 0) {
    list.innerHTML = '<div class="empty-state">시퀀스가 없습니다</div>';
    return;
  }
  list.innerHTML = '';
  sequences.forEach(seq => {
    const item = document.createElement('div');
    item.className = 'seq-item' + (seq.id === currentSeqId ? ' active' : '');
    item.dataset.id = seq.id;

    const nameEl = document.createElement('span');
    nameEl.className = 'seq-name';
    nameEl.textContent = seq.name;

    const metaEl = document.createElement('span');
    metaEl.className = 'seq-meta';
    metaEl.textContent = (seq.steps || []).length + '단계' + (seq.infinite ? ' / 무한' : ' / ' + (seq.repeat || 1) + '회');

    item.appendChild(nameEl);
    item.appendChild(metaEl);
    list.appendChild(item);

    item.addEventListener('click', () => {
      currentSeqId = seq.id;
      renderSeqList();
      openSeqEditor(seq);
    });
  });
}

document.getElementById('btnNewSeq').addEventListener('click', () => {
  const seq = { id: seqIdCounter++, name: '새 시퀀스', steps: [], repeat: 1, infinite: false };
  sequences.push(seq);
  saveStorage();
  currentSeqId = seq.id;
  renderSeqList();
  openSeqEditor(seq);
});

// ─── Sequence editor ──────────────────────────────────────────────────────────
function openSeqEditor(seq) {
  document.getElementById('seqEditor').style.display = 'block';
  document.getElementById('seqName').value = seq.name;
  document.getElementById('repeatCount').value = seq.repeat || 1;
  document.getElementById('infiniteCheck').checked = !!seq.infinite;
  renderStepsList(seq);
}

function getCurrentSeq() {
  return sequences.find(s => s.id === currentSeqId);
}

document.getElementById('btnSaveSeq').addEventListener('click', () => {
  const seq = getCurrentSeq();
  if (!seq) return;
  seq.name = document.getElementById('seqName').value.trim() || seq.name;
  seq.repeat = parseInt(document.getElementById('repeatCount').value) || 1;
  seq.infinite = document.getElementById('infiniteCheck').checked;
  saveStorage();
  renderSeqList();
});

document.getElementById('btnDeleteSeq').addEventListener('click', () => {
  if (!confirm('시퀀스를 삭제할까요?')) return;
  sequences = sequences.filter(s => s.id !== currentSeqId);
  currentSeqId = null;
  saveStorage();
  renderSeqList();
  document.getElementById('seqEditor').style.display = 'none';
});

document.getElementById('infiniteCheck').addEventListener('change', function () {
  document.getElementById('repeatCount').disabled = this.checked;
});

// ─── Steps ────────────────────────────────────────────────────────────────────
function renderStepsList(seq) {
  const list = document.getElementById('stepsList');
  list.innerHTML = '';
  (seq.steps || []).forEach((step, idx) => {
    list.appendChild(buildStepCard(seq, step, idx));
  });
}

function buildStepCard(seq, step, idx) {
  const card = document.createElement('div');
  card.className = 'step-card';

  // Header row: step number, delay, action selector, remove
  const header = document.createElement('div');
  header.className = 'step-card-header';

  const numBadge = document.createElement('span');
  numBadge.className = 'step-num';
  numBadge.textContent = idx + 1;

  const delayLabel = document.createElement('span');
  delayLabel.className = 'step-delay-label';
  delayLabel.textContent = '대기(초)';

  const delayInput = document.createElement('input');
  delayInput.type = 'number';
  delayInput.value = step.delay || 0;
  delayInput.min = 0;
  delayInput.step = 0.1;
  delayInput.style.width = '54px';
  delayInput.addEventListener('change', () => { step.delay = parseFloat(delayInput.value) || 0; });

  const actionSelect = document.createElement('select');
  [
    { v: 'click', t: '클릭' },
    { v: 'input', t: '텍스트입력' },
    { v: 'select', t: '드롭다운' },
    { v: 'enter', t: 'Enter' },
    { v: 'coord_click', t: '좌표클릭' }
  ].forEach(o => {
    const opt = new Option(o.t, o.v);
    actionSelect.appendChild(opt);
  });
  actionSelect.value = step.action || 'click';

  const removeBtn = document.createElement('button');
  removeBtn.className = 'step-remove';
  removeBtn.textContent = '✕';
  removeBtn.addEventListener('click', () => {
    seq.steps.splice(idx, 1);
    saveStorage();
    renderStepsList(seq);
  });

  header.appendChild(numBadge);
  header.appendChild(delayLabel);
  header.appendChild(delayInput);
  header.appendChild(actionSelect);
  header.appendChild(removeBtn);
  card.appendChild(header);

  // Dynamic body
  const body = document.createElement('div');
  card.appendChild(body);

  function renderBody() {
    body.innerHTML = '';
    const action = actionSelect.value;
    step.action = action;

    if (action === 'coord_click') {
      const coordRow = document.createElement('div');
      coordRow.className = 'step-row';

      const xLabel = document.createElement('label');
      xLabel.textContent = 'X';
      const xInput = document.createElement('input');
      xInput.type = 'number';
      xInput.value = step.x || 0;
      xInput.style.width = '70px';
      xInput.addEventListener('change', () => { step.x = parseInt(xInput.value) || 0; });

      const yLabel = document.createElement('label');
      yLabel.textContent = 'Y';
      const yInput = document.createElement('input');
      yInput.type = 'number';
      yInput.value = step.y || 0;
      yInput.style.width = '70px';
      yInput.addEventListener('change', () => { step.y = parseInt(yInput.value) || 0; });

      coordRow.appendChild(xLabel);
      coordRow.appendChild(xInput);
      coordRow.appendChild(yLabel);
      coordRow.appendChild(yInput);
      body.appendChild(coordRow);
    } else {
      // Element selector row
      const elemRow = document.createElement('div');
      elemRow.className = 'step-row';

      const elemLabel = document.createElement('label');
      elemLabel.textContent = '요소';

      const elemSelect = document.createElement('select');
      const emptyOpt = new Option('(없음)', '');
      elemSelect.appendChild(emptyOpt);
      getDomainElems().forEach(el => {
        const opt = new Option(el.name, el.selector);
        elemSelect.appendChild(opt);
      });
      // Custom option for direct input
      const customOpt = new Option('직접입력', '__custom__');
      elemSelect.appendChild(customOpt);

      if (step.selector) {
        const match = getDomainElems().find(e => e.selector === step.selector);
        elemSelect.value = match ? step.selector : '__custom__';
      }

      const customInput = document.createElement('input');
      customInput.type = 'text';
      customInput.placeholder = '셀렉터 직접입력';
      customInput.style.display = 'none';
      customInput.value = step.selector || '';
      customInput.addEventListener('change', () => { step.selector = customInput.value.trim(); });

      elemSelect.addEventListener('change', () => {
        if (elemSelect.value === '__custom__') {
          customInput.style.display = '';
          step.selector = customInput.value.trim();
        } else {
          customInput.style.display = 'none';
          step.selector = elemSelect.value;
        }
      });

      if (elemSelect.value === '__custom__') {
        customInput.style.display = '';
      }

      elemRow.appendChild(elemLabel);
      elemRow.appendChild(elemSelect);
      body.appendChild(elemRow);
      if (elemSelect.value === '__custom__') {
        const customRow = document.createElement('div');
        customRow.className = 'step-row';
        const pl = document.createElement('label');
        pl.textContent = '';
        customRow.appendChild(pl);
        customRow.appendChild(customInput);
        body.appendChild(customRow);
      } else {
        body.appendChild(customInput); // hidden, still in DOM
      }

      // Value row (for input and select actions)
      if (action === 'input') {
        const listModeRow = document.createElement('div');
        listModeRow.className = 'step-list-mode';
        const listLabel = document.createElement('label');
        const listCheck = document.createElement('input');
        listCheck.type = 'checkbox';
        listCheck.checked = !!step.listMode;
        listLabel.appendChild(listCheck);
        listLabel.appendChild(document.createTextNode(' 목록 모드 (줄 단위로 순서대로 입력)'));
        listModeRow.appendChild(listLabel);
        body.appendChild(listModeRow);

        const valRow = document.createElement('div');
        valRow.className = 'step-row';
        const valLabel = document.createElement('label');
        valLabel.textContent = '값';
        const valArea = document.createElement('textarea');
        valArea.rows = 3;
        valArea.value = step.value || '';
        valArea.placeholder = step.listMode ? '항목 1\n항목 2\n항목 3' : '입력할 텍스트';
        valArea.addEventListener('input', () => { step.value = valArea.value; });
        valRow.appendChild(valLabel);
        valRow.appendChild(valArea);
        body.appendChild(valRow);

        listCheck.addEventListener('change', () => {
          step.listMode = listCheck.checked;
          valArea.placeholder = listCheck.checked ? '항목 1\n항목 2\n항목 3' : '입력할 텍스트';
        });

      } else if (action === 'select') {
        const valRow = document.createElement('div');
        valRow.className = 'step-row';
        const valLabel = document.createElement('label');
        valLabel.textContent = '옵션';
        const valInput = document.createElement('input');
        valInput.type = 'text';
        valInput.value = step.value || '';
        valInput.placeholder = '옵션 텍스트';
        valInput.addEventListener('change', () => { step.value = valInput.value; });
        valRow.appendChild(valLabel);
        valRow.appendChild(valInput);
        body.appendChild(valRow);
      }
    }

    // Target URL row (for click and select)
    if (action === 'click' || action === 'select') {
      const urlRow = document.createElement('div');
      urlRow.className = 'step-row';
      const urlLabel = document.createElement('label');
      urlLabel.textContent = '이어받기URL';
      urlLabel.title = '페이지 이동 후 이어받을 URL 일부 (비워두면 자동)';
      const urlInput = document.createElement('input');
      urlInput.type = 'text';
      urlInput.value = step.targetUrl || '';
      urlInput.placeholder = '예: /checkout';
      urlInput.addEventListener('change', () => { step.targetUrl = urlInput.value.trim(); });
      urlRow.appendChild(urlLabel);
      urlRow.appendChild(urlInput);
      body.appendChild(urlRow);
    }

    // Condition row
    const condRow = document.createElement('div');
    condRow.className = 'cond-row';

    const condSelect = document.createElement('select');
    [
      { v: 'none', t: '조건 없음' },
      { v: 'exists', t: '요소 있으면' },
      { v: 'not_exists', t: '요소 없으면' },
      { v: 'contains', t: '텍스트 포함' },
      { v: 'not_contains', t: '텍스트 없으면' }
    ].forEach(o => {
      const opt = new Option(o.t, o.v);
      condSelect.appendChild(opt);
    });
    condSelect.value = step.condition || 'none';

    const condExtra = document.createElement('div');
    condExtra.className = 'cond-extra';

    function renderCondExtra() {
      condExtra.innerHTML = '';
      const cond = condSelect.value;
      if (cond === 'none') return;

      const condSelInput = document.createElement('input');
      condSelInput.type = 'text';
      condSelInput.value = step.conditionSelector || '';
      condSelInput.placeholder = '조건 셀렉터 (비우면 동작 요소 사용)';
      condSelInput.addEventListener('change', () => { step.conditionSelector = condSelInput.value.trim(); });
      condExtra.appendChild(condSelInput);

      if (cond === 'contains' || cond === 'not_contains') {
        const condTextInput = document.createElement('input');
        condTextInput.type = 'text';
        condTextInput.value = step.conditionText || '';
        condTextInput.placeholder = '확인할 텍스트';
        condTextInput.addEventListener('change', () => { step.conditionText = condTextInput.value; });
        condExtra.appendChild(condTextInput);
      }
    }

    condSelect.addEventListener('change', () => {
      step.condition = condSelect.value;
      renderCondExtra();
    });

    renderCondExtra();
    condRow.appendChild(condSelect);
    condRow.appendChild(condExtra);
    body.appendChild(condRow);
  }

  actionSelect.addEventListener('change', () => {
    step.action = actionSelect.value;
    renderBody();
    saveStorage();
  });

  renderBody();
  return card;
}

document.getElementById('btnAddStep').addEventListener('click', () => {
  const seq = getCurrentSeq();
  if (!seq) return;
  seq.steps.push({ id: stepIdCounter++, action: 'click', delay: 0, selector: '', value: '', listMode: false, condition: 'none' });
  saveStorage();
  renderStepsList(seq);
});

// ─── Run / Stop ───────────────────────────────────────────────────────────────
document.getElementById('btnRun').addEventListener('click', async () => {
  const seq = getCurrentSeq();
  if (!seq || seq.steps.length === 0) return;

  // Save current form state
  seq.name = document.getElementById('seqName').value.trim() || seq.name;
  seq.repeat = parseInt(document.getElementById('repeatCount').value) || 1;
  seq.infinite = document.getElementById('infiniteCheck').checked;
  saveStorage();

  const statusEl = document.getElementById('runStatus');
  statusEl.className = 'run-status';
  statusEl.textContent = '';
  document.getElementById('runProgress').textContent = '준비 중...';

  await chrome.storage.local.remove(['runDone', 'runError', 'runProgress']);

  // Build allRounds with list mode expansion
  const rounds = seq.infinite ? 99999 : (seq.repeat || 1);
  const listSteps = seq.steps.filter(s => s.listMode && s.value);
  let repeatCount = rounds;

  if (listSteps.length > 0) {
    const maxItems = Math.max(...listSteps.map(s => s.value.trim().split('\n').filter(l => l.trim()).length));
    repeatCount = Math.min(rounds, maxItems);
  }

  const allRounds = [];
  for (let r = 0; r < repeatCount; r++) {
    seq.steps.forEach(step => {
      const s = Object.assign({}, step);
      if (s.listMode && s.value) {
        const lines = s.value.trim().split('\n').filter(l => l.trim());
        s.value = lines[r % lines.length] || '';
      }
      allRounds.push(s);
    });
  }

  await chrome.storage.local.set({ cmd: { type: 'RUN_SEQUENCE', steps: allRounds, ts: Date.now() } });
});

document.getElementById('btnStop').addEventListener('click', async () => {
  await chrome.storage.local.set({ cmd: { type: 'STOP', ts: Date.now() } });
  document.getElementById('runProgress').textContent = '중지됨';
});

// ─── Log tab ──────────────────────────────────────────────────────────────────
function renderLogs(logs) {
  const list = document.getElementById('logList');
  if (!logs || logs.length === 0) {
    list.innerHTML = '<div class="empty-state" style="color:#475569">로그 없음</div>';
    return;
  }
  list.innerHTML = '';
  [...logs].reverse().forEach(entry => {
    const row = document.createElement('div');
    row.className = 'log-entry';

    const ts = document.createElement('span');
    ts.className = 'log-ts';
    const d = new Date(entry.ts);
    ts.textContent = d.toLocaleTimeString();

    const level = document.createElement('span');
    level.className = 'log-level-' + (entry.level || 'info').toLowerCase();
    level.textContent = '[' + (entry.level || 'INFO') + ']';

    const msg = document.createElement('span');
    msg.className = 'log-msg';
    msg.textContent = entry.msg;

    row.appendChild(ts);
    row.appendChild(level);
    row.appendChild(msg);
    list.appendChild(row);
  });
}

document.getElementById('btnClearLog').addEventListener('click', async () => {
  await chrome.storage.local.remove(['debugLog']);
  renderLogs([]);
});

// ─── Polling ──────────────────────────────────────────────────────────────────
let lastPendingSel = null;
let lastRunProgress = null;
let lastRunDone = null;
let lastLogTs = 0;

setInterval(async () => {
  const r = await chrome.storage.local.get(['pendingSelector', 'runProgress', 'runDone', 'runError', 'debugLog']);

  // Pending selector from content.js
  if (r.pendingSelector && r.pendingSelector !== lastPendingSel) {
    lastPendingSel = r.pendingSelector;
    await chrome.storage.local.remove(['pendingSelector']);
    isSelecting = false;
    document.getElementById('selectHint').classList.remove('visible');
    document.getElementById('btnAddElem').textContent = '+ 요소 추가 (클릭 선택)';

    const { selector, tag } = r.pendingSelector;
    const elems = getDomainElems();
    const id = Date.now();
    const name = tag + '_' + (elems.length + 1);
    elems.push({ id, name, selector, tag });
    setDomainElems(elems);
    await saveStorage();
    renderElemList();
  }

  // Run progress
  if (r.runProgress && JSON.stringify(r.runProgress) !== JSON.stringify(lastRunProgress)) {
    lastRunProgress = r.runProgress;
    document.getElementById('runProgress').textContent = r.runProgress.current + ' / ' + r.runProgress.total;
  }

  // Run done
  if (r.runDone && !lastRunDone) {
    lastRunDone = true;
    const statusEl = document.getElementById('runStatus');
    statusEl.className = 'run-status success';
    statusEl.textContent = '시퀀스 완료!';
    document.getElementById('runProgress').textContent = '';
    await chrome.storage.local.remove(['runDone']);
    setTimeout(() => { statusEl.className = 'run-status'; lastRunDone = null; }, 3000);
  }

  if (!r.runDone) lastRunDone = null;

  // Run error
  if (r.runError) {
    const statusEl = document.getElementById('runStatus');
    statusEl.className = 'run-status error';
    statusEl.textContent = '오류: ' + r.runError;
    await chrome.storage.local.remove(['runError']);
  }

  // Debug log
  if (r.debugLog) {
    const latest = r.debugLog[r.debugLog.length - 1];
    if (latest && latest.ts !== lastLogTs) {
      lastLogTs = latest.ts;
      renderLogs(r.debugLog);
    }
  }
}, 300);

// ─── Init ─────────────────────────────────────────────────────────────────────
(async () => {
  await loadStorage();
  await updateDomain();
  renderElemList();
  renderSeqList();
})();

// Refresh domain when tab changes
chrome.tabs.onActivated.addListener(async () => {
  await updateDomain();
  renderElemList();
});
