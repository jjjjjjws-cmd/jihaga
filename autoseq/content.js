if (window.__autoSeqInjected) {
  // already injected, skip
} else {
  window.__autoSeqInjected = true;

  // ─── Debug logging ────────────────────────────────────────────────────────
  async function logInfo(msg) {
    const r = await chrome.storage.local.get(['debugLog']);
    const log = r.debugLog || [];
    log.push({ level: 'INFO', msg, ts: Date.now() });
    if (log.length > 20) log.splice(0, log.length - 20);
    chrome.storage.local.set({ debugLog: log });
  }

  async function logError(msg) {
    const r = await chrome.storage.local.get(['debugLog']);
    const log = r.debugLog || [];
    log.push({ level: 'ERROR', msg, ts: Date.now() });
    if (log.length > 20) log.splice(0, log.length - 20);
    chrome.storage.local.set({ debugLog: log });
  }

  logInfo('content.js injected: ' + location.href);

  // ─── Element selector helper ───────────────────────────────────────────────
  function getSelector(el) {
    if (el.id) return '#' + CSS.escape(el.id);

    if (el.name) return '[name="' + el.name + '"]';

    const onclickAttr = el.getAttribute('onclick');
    if (onclickAttr) {
      const match = onclickAttr.match(/(\w+)\s*\(/);
      if (match) {
        const sel = '[onclick*="' + match[1] + '"]';
        try {
          if (document.querySelectorAll(sel).length === 1) return sel;
        } catch (e) { /* ignore */ }
      }
    }

    if (el.className && typeof el.className === 'string') {
      const classes = el.className.trim().split(/\s+/).filter(c => {
        return c && !/\d{4,}/.test(c);
      });
      if (classes.length > 0) {
        const sel = classes.map(c => '.' + CSS.escape(c)).join('');
        try {
          if (document.querySelectorAll(sel).length === 1) return sel;
        } catch (e) { /* ignore */ }
      }
    }

    // nth-of-type fallback
    const parts = [];
    let node = el;
    while (node && node !== document.body) {
      const parent = node.parentElement;
      if (!parent) break;
      const tag = node.tagName.toLowerCase();
      const siblings = Array.from(parent.children).filter(c => c.tagName.toLowerCase() === tag);
      const idx = siblings.indexOf(node) + 1;
      parts.unshift(tag + ':nth-of-type(' + idx + ')');
      node = parent;
    }
    return parts.join(' > ');
  }

  // ─── Select mode state ────────────────────────────────────────────────────
  let selectMode = false;
  let hoveredEl = null;

  const INLINE_TAGS = new Set(['span', 'i', 'em', 'strong', 'b', 'small', 'a', 'label', 'abbr', 'cite', 'code', 'kbd', 'mark', 'q', 's', 'samp', 'sub', 'sup', 'time', 'u', 'var']);

  function getClickableEl(el) {
    let cur = el;
    while (cur && INLINE_TAGS.has(cur.tagName.toLowerCase())) {
      cur = cur.parentElement;
    }
    return cur || el;
  }

  function onMouseOver(e) {
    if (!selectMode) return;
    if (hoveredEl) hoveredEl.style.outline = '';
    hoveredEl = getClickableEl(e.target);
    hoveredEl.style.outline = '2px solid #f59e0b';
  }

  function onMouseOut(e) {
    if (!selectMode) return;
    const t = getClickableEl(e.target);
    t.style.outline = '';
  }

  function onClick(e) {
    if (!selectMode) return;
    e.preventDefault();
    e.stopPropagation();
    const el = getClickableEl(e.target);
    el.style.outline = '';
    const selector = getSelector(el);
    const tag = el.tagName.toLowerCase();
    chrome.storage.local.set({
      pendingSelector: { selector, tag },
      cmd: { type: 'CANCEL_SELECT', ts: Date.now() }
    });
    removeSelectListeners();
    selectMode = false;
  }

  function removeSelectListeners() {
    document.removeEventListener('mouseover', onMouseOver, true);
    document.removeEventListener('mouseout', onMouseOut, true);
    document.removeEventListener('click', onClick, true);
    if (hoveredEl) {
      hoveredEl.style.outline = '';
      hoveredEl = null;
    }
  }

  // ─── Sequence runner ───────────────────────────────────────────────────────
  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function checkStop() {
    const r = await chrome.storage.local.get(['cmd']);
    return r.cmd && r.cmd.type === 'STOP';
  }

  async function runSequence(steps, startIdx) {
    selectMode = false;
    removeSelectListeners();

    await chrome.storage.local.set({ runProgress: { current: startIdx, total: steps.length } });

    for (let i = startIdx; i < steps.length; i++) {
      const step = steps[i];

      if (await checkStop()) {
        await chrome.storage.local.remove(['cmd', 'pendingSteps']);
        await logInfo('Sequence stopped by user at step ' + i);
        return;
      }

      const delayMs = (parseFloat(step.delay) || 0) * 1000;
      if (delayMs > 0) await sleep(delayMs);

      if (await checkStop()) {
        await chrome.storage.local.remove(['cmd', 'pendingSteps']);
        return;
      }

      await chrome.storage.local.set({ runProgress: { current: i + 1, total: steps.length } });

      const action = step.action;

      if (action === 'coord_click') {
        try {
          const target = document.elementFromPoint(step.x || 0, step.y || 0);
          if (target) target.click();
          await logInfo('coord_click at ' + step.x + ',' + step.y);
        } catch (e) {
          await logError('coord_click error: ' + e.message);
        }
        continue;
      }

      if (!step.selector) {
        await logInfo('Step ' + i + ' skipped: no selector');
        continue;
      }

      let el;
      try {
        el = document.querySelector(step.selector);
      } catch (e) {
        await logError('querySelector error for "' + step.selector + '": ' + e.message);
        continue;
      }

      if (!el) {
        await logInfo('Element not found: ' + step.selector + ', saving pendingSteps from step ' + i);
        const pendingSteps = {
          steps,
          startIdx: i,
          ts: Date.now(),
          targetUrl: step.targetUrl || null
        };
        await chrome.storage.local.set({ pendingSteps });
        return;
      }

      // condition check
      if (step.condition && step.condition !== 'none') {
        let condEl = null;
        const condSel = step.conditionSelector || step.selector;
        try {
          condEl = document.querySelector(condSel);
        } catch (e) { /* ignore */ }

        let condMet = false;
        if (step.condition === 'exists') {
          condMet = !!condEl;
        } else if (step.condition === 'not_exists') {
          condMet = !condEl;
        } else if (step.condition === 'contains') {
          condMet = condEl ? condEl.textContent.includes(step.conditionText || '') : false;
        } else if (step.condition === 'not_contains') {
          condMet = condEl ? !condEl.textContent.includes(step.conditionText || '') : true;
        }

        if (!condMet) {
          await logInfo('Step ' + i + ' condition not met (' + step.condition + '), skipping');
          continue;
        }
      }

      if (action === 'click') {
        const hasNext = i + 1 < steps.length;
        if (hasNext) {
          const pendingSteps = {
            steps,
            startIdx: i + 1,
            ts: Date.now(),
            targetUrl: step.targetUrl || null
          };
          await chrome.storage.local.set({ pendingSteps });
        }
        const prevHref = location.href;
        el.click();
        await logInfo('Clicked: ' + step.selector);
        await sleep(500);
        if (location.href !== prevHref) {
          await logInfo('URL changed after click, waiting for next page');
          return;
        }
        if (hasNext) {
          await chrome.storage.local.remove(['pendingSteps']);
        }

      } else if (action === 'input') {
        el.focus();
        el.value = step.value || '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await logInfo('Input set on: ' + step.selector);

      } else if (action === 'select') {
        const hasNext = i + 1 < steps.length;
        if (hasNext) {
          const pendingSteps = {
            steps,
            startIdx: i + 1,
            ts: Date.now(),
            targetUrl: step.targetUrl || null
          };
          await chrome.storage.local.set({ pendingSteps });
        }
        const opts = Array.from(el.options || []);
        const target = opts.find(o => o.text.trim() === (step.value || '').trim());
        if (target) {
          el.value = target.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          await logInfo('Select changed: ' + step.selector + ' -> ' + step.value);
        } else {
          await logError('Select option not found: ' + step.value);
          if (hasNext) await chrome.storage.local.remove(['pendingSteps']);
          continue;
        }
        const prevHref = location.href;
        await sleep(500);
        if (location.href !== prevHref) {
          await logInfo('URL changed after select');
          return;
        }
        if (hasNext) {
          await chrome.storage.local.remove(['pendingSteps']);
        }

      } else if (action === 'enter') {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', keyCode: 13, bubbles: true }));
        await logInfo('Enter dispatched on: ' + step.selector);
      }
    }

    await chrome.storage.local.remove(['pendingSteps']);
    await chrome.storage.local.set({ runDone: true, runProgress: null });
    await logInfo('Sequence completed');
  }

  // ─── Pending steps recovery on page load ─────────────────────────────────
  (async function recoverPending() {
    const r = await chrome.storage.local.get(['pendingSteps']);
    const p = r.pendingSteps;
    if (!p) return;

    const age = Date.now() - (p.ts || 0);
    if (age > 8000) {
      await logInfo('pendingSteps too old (' + age + 'ms), ignoring');
      await chrome.storage.local.remove(['pendingSteps']);
      return;
    }

    if (p.targetUrl && !location.href.includes(p.targetUrl)) {
      await logInfo('pendingSteps targetUrl mismatch: expected ' + p.targetUrl + ' got ' + location.href);
      return;
    }

    await logInfo('Recovering pendingSteps at step ' + p.startIdx + ', url: ' + location.href);
    await chrome.storage.local.remove(['pendingSteps', 'cmd']);
    setTimeout(() => runSequence(p.steps, p.startIdx), 800);
  })();

  // ─── Command polling ───────────────────────────────────────────────────────
  const pollInterval = setInterval(async () => {
    if (!chrome.runtime?.id) {
      clearInterval(pollInterval);
      return;
    }

    const r = await chrome.storage.local.get(['cmd']);
    const cmd = r.cmd;
    if (!cmd) return;

    await chrome.storage.local.remove(['cmd']);

    if (cmd.type === 'START_SELECT') {
      selectMode = true;
      document.addEventListener('mouseover', onMouseOver, true);
      document.addEventListener('mouseout', onMouseOut, true);
      document.addEventListener('click', onClick, true);
      await logInfo('Select mode started');

    } else if (cmd.type === 'CANCEL_SELECT') {
      selectMode = false;
      removeSelectListeners();
      await logInfo('Select mode cancelled');

    } else if (cmd.type === 'RUN_SEQUENCE') {
      await chrome.storage.local.remove(['runDone', 'runError', 'runProgress']);
      await runSequence(cmd.steps || [], 0);

    } else if (cmd.type === 'STOP') {
      selectMode = false;
      removeSelectListeners();
      await logInfo('Stop command received');
    }
  }, 200);
}
