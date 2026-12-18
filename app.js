(function () {
  'use strict';

  const els = {
    inputCode: document.getElementById('inputCode'),
    outputHighlight: document.getElementById('outputHighlight'),
    outputCodeEl: document.getElementById('outputCodeEl'),
    outputRaw: document.getElementById('outputRaw'),
    inputMeta: document.getElementById('inputMeta'),
    optMath: document.getElementById('optMath'),
    optBitwise: document.getElementById('optBitwise'),
    optStrings: document.getElementById('optStrings'),
    optKeys: document.getElementById('optKeys'),
    optRename: document.getElementById('optRename'),
    optIndent: document.getElementById('optIndent'),
    optLive: document.getElementById('optLive'),
    optHighlight: document.getElementById('optHighlight'),
    btnBeautify: document.getElementById('btnBeautify'),
    btnSample: document.getElementById('btnSample'),
    btnClear: document.getElementById('btnClear'),
    btnCopy: document.getElementById('btnCopy'),
    btnDownload: document.getElementById('btnDownload'),
    fileInput: document.getElementById('fileInput'),
    dropZone: document.getElementById('dropZone'),
    statMath: document.getElementById('statMath'),
    statBitwise: document.getElementById('statBitwise'),
    statStrings: document.getElementById('statStrings'),
    statKeys: document.getElementById('statKeys'),
    statVars: document.getElementById('statVars'),
    statLines: document.getElementById('statLines'),
    statTime: document.getElementById('statTime'),
    toast: document.getElementById('toast')
  };

  let lastOutput = '';
  let liveTimer = null;
  let toastTimer = null;

  const SAMPLE_CODE = `local __nE=(getfenv and getfenv(0))or _ENV or _G;if __nE and __nE["\\112\\114\\105\\110\\116"] then __nE["\\112\\114\\105\\110\\116"]("[Aegis V11] Loading...") end;local Ill1lII1Il1=__nE["bit32"];local lll11l111ll=(Ill1lII1Il1 and Ill1lII1Il1["\\98\\97\\110\\100"])or function(a,b) local r,p=0,1 while a>0 and b>0 do if a%2+b%2==2 then r=r+p end a=(a-a%2)/2 b=(b-b%2)/2 p=p*2 end return r end;local llIlllIl111=(Ill1lII1Il1 and Ill1lII1Il1["\\98\\120\\111\\114"])or function(a,b) local r,p=0,1 while a>0 or b>0 do if a%2~=b%2 then r=r+p end a=(a-a%2)/2 b=(b-b%2)/2 p=p*2 end return r end;local l1Il1l1l=(67444-959+331);local lI1l1Il1=(-757+775);local Il1l1I1l=(llIlllIl111(2,2164)+2*lll11l111ll(2,2164)-2164);if ((13*13+13)%2)==0 and llIlllIl111(91,91)==0 then local s=__nE["\\115\\116\\114\\105\\110\\103"]["\\99\\104\\97\\114"](llIlllIl111(1885,1982));__nE["\\112\\114\\105\\110\\116"](s,l1Il1l1l,lI1l1Il1,Il1l1I1l) end;`;

  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
  }

  function escapeHtml(s) {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightLuau(code) {
    // Keep huge outputs snappy by skipping per-token DOM highlighting above 120KB
    if (code.length > 120000) {
      return escapeHtml(code);
    }

    const tokenRegex = /(--\[\[[\s\S]*?\]\]|--[^\n]*)|(\[\[[\s\S]*?\]\]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(and|break|do|else|elseif|end|for|function|goto|if|in|local|not|or|repeat|return|then|until|while)\b|\b(true|false|nil)\b|\b(0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?[\d_]+)?)\b/g;

    let result = '';
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(code)) !== null) {
      if (match.index > lastIndex) {
        result += escapeHtml(code.slice(lastIndex, match.index));
      }
      const full = match[0];
      if (match[1]) result += '<span class="hl-comment">' + escapeHtml(full) + '</span>';
      else if (match[2]) result += '<span class="hl-str">' + escapeHtml(full) + '</span>';
      else if (match[3]) result += '<span class="hl-kw">' + escapeHtml(full) + '</span>';
      else if (match[4]) result += '<span class="hl-bool">' + escapeHtml(full) + '</span>';
      else if (match[5]) result += '<span class="hl-num">' + escapeHtml(full) + '</span>';
      else result += escapeHtml(full);

      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < code.length) {
      result += escapeHtml(code.slice(lastIndex));
    }
    return result;
  }

  function renderOutput(code) {
    lastOutput = code;
    els.outputRaw.value = code;
    if (els.optHighlight.checked) {
      els.outputHighlight.classList.remove('hidden');
      els.outputRaw.classList.add('hidden');
      els.outputCodeEl.innerHTML = highlightLuau(code);
    } else {
      els.outputHighlight.classList.add('hidden');
      els.outputRaw.classList.remove('hidden');
    }
  }

  function getOptions() {
    return {
      foldMath: els.optMath.checked,
      foldBitwise: els.optBitwise.checked,
      decodeStrings: els.optStrings.checked,
      simplifyKeys: els.optKeys.checked,
      renameVars: els.optRename.checked,
      indent: els.optIndent.value
    };
  }

  function runBeautify() {
    const src = els.inputCode.value;
    els.inputMeta.textContent = src.length.toLocaleString('tr-TR') + ' karakter';

    if (!src.trim()) {
      renderOutput('');
      els.statMath.textContent = '0';
      els.statBitwise.textContent = '0';
      els.statStrings.textContent = '0';
      els.statKeys.textContent = '0';
      els.statVars.textContent = '0';
      els.statLines.textContent = '0 → 0';
      els.statTime.textContent = '0 ms';
      return;
    }

    const res = window.LuauBeautifier.beautify(src, getOptions());
    renderOutput(res.code);

    els.statMath.textContent = res.stats.mathFolded;
    els.statBitwise.textContent = res.stats.bitwiseFolded;
    els.statStrings.textContent = res.stats.stringsDecoded;
    els.statKeys.textContent = res.stats.keysSimplified;
    els.statVars.textContent = res.stats.varsRenamed;
    els.statLines.textContent = `${res.stats.inputLines} → ${res.stats.outputLines}`;
    els.statTime.textContent = `${res.stats.elapsedMs} ms`;
  }

  function scheduleLive() {
    els.inputMeta.textContent = els.inputCode.value.length.toLocaleString('tr-TR') + ' karakter';
    if (!els.optLive.checked) return;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(runBeautify, 250);
  }

  // Event Listeners
  els.btnBeautify.addEventListener('click', runBeautify);

  els.btnSample.addEventListener('click', () => {
    els.inputCode.value = SAMPLE_CODE;
    runBeautify();
    showToast('Örnek obfuscated Luau kodu yüklendi');
  });

  els.btnClear.addEventListener('click', () => {
    els.inputCode.value = '';
    runBeautify();
  });

  els.btnCopy.addEventListener('click', async () => {
    if (!lastOutput) return;
    try {
      await navigator.clipboard.writeText(lastOutput);
      showToast('Çıktı panoya kopyalandı');
    } catch {
      els.outputRaw.classList.remove('hidden');
      els.outputRaw.select();
      document.execCommand('copy');
      renderOutput(lastOutput);
      showToast('Çıktı panoya kopyalandı');
    }
  });

  els.btnDownload.addEventListener('click', () => {
    if (!lastOutput) return;
    const blob = new Blob([lastOutput], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'beautified.luau';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('beautified.luau indirildi');
  });

  els.optHighlight.addEventListener('change', () => renderOutput(lastOutput));
  els.inputCode.addEventListener('input', scheduleLive);

  [els.optMath, els.optBitwise, els.optStrings, els.optKeys, els.optRename, els.optIndent].forEach(el => {
    el.addEventListener('change', () => {
      if (els.inputCode.value.trim()) runBeautify();
    });
  });

  // File upload & Drag-and-Drop
  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      els.inputCode.value = String(e.target.result || '');
      runBeautify();
      showToast(`${file.name} yüklendi`);
    };
    reader.readAsText(file);
  }

  els.fileInput.addEventListener('change', (e) => {
    loadFile(e.target.files[0]);
    e.target.value = '';
  });

  els.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropZone.classList.add('drag-over');
  });
  els.dropZone.addEventListener('dragleave', () => {
    els.dropZone.classList.remove('drag-over');
  });
  els.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('drag-over');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      loadFile(e.dataTransfer.files[0]);
    }
  });
})();
