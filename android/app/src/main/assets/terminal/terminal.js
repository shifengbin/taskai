(function () {
  'use strict';
  var container = document.getElementById('terminal');
  var term = new Terminal({
    cursorBlink: true,
    scrollback: 5000,
    lineHeight: 1.35,
    fontSize: 14,
    fontFamily: 'monospace',
    theme: {
      background: '#0b1020',
      foreground: '#e2e8f0'
    }
  });
  var fitAddon = new FitAddon.FitAddon();
  term.loadAddon(fitAddon);
  term.open(container);

  var lastCols = 0;
  var lastRows = 0;
  var lastScrolledUp = false;

  function notifyScrollState() {
    var buffer = term.buffer && term.buffer.active;
    var scrolledUp = Boolean(buffer && buffer.viewportY < buffer.baseY);
    if (scrolledUp === lastScrolledUp) {
      return;
    }
    lastScrolledUp = scrolledUp;
    if (window.TaskAITerminal && window.TaskAITerminal.onScrollState) {
      window.TaskAITerminal.onScrollState(scrolledUp);
    }
  }

  term.onScroll(function () {
    notifyScrollState();
  });

  function ensureSize() {
    var width = window.innerWidth || document.documentElement.clientWidth || 0;
    var height = window.innerHeight || document.documentElement.clientHeight || 0;
    if (width > 0 && height > 0) {
      container.style.width = width + 'px';
      container.style.height = height + 'px';
      if (document.body) {
        document.body.style.width = width + 'px';
        document.body.style.height = height + 'px';
      }
    }
  }

  function notifyResize() {
    ensureSize();
    try {
      fitAddon.fit();
    } catch (error) {
      // 页面尚未完成布局时忽略尺寸计算失败。
    }
    if (term.cols !== lastCols || term.rows !== lastRows) {
      lastCols = term.cols;
      lastRows = term.rows;
      if (window.TaskAITerminal && window.TaskAITerminal.onResize) {
        window.TaskAITerminal.onResize(term.cols, term.rows);
      }
    }
  }

  term.onData(function (data) {
    if (window.TaskAITerminal && window.TaskAITerminal.onInput) {
      window.TaskAITerminal.onInput(data);
    }
  });

  term.onSelectionChange(function () {
    var selection = term.getSelection();
    if (selection && window.TaskAITerminal && window.TaskAITerminal.onCopy) {
      window.TaskAITerminal.onCopy(selection);
    }
  });

  window.addEventListener('resize', notifyResize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', notifyResize);
  }
  if (window.ResizeObserver) {
    new ResizeObserver(notifyResize).observe(container);
  }

  function safeFontFamily(family) {
    if (typeof family !== 'string') {
      return 'monospace';
    }
    var trimmed = family.trim();
    if (!trimmed) {
      return 'monospace';
    }
    var generic = {monospace: true, serif: true, 'sans-serif': true, 'system-ui': true, cursive: true, fantasy: true};
    var parts = trimmed.split(',').map(function (part) {
      var item = part.trim();
      if (!item) {
        return '';
      }
      if (generic[item] || (/^['"].*['"]$/.test(item))) {
        return item;
      }
      return '"' + item.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    }).filter(function (item) {
      return item.length > 0;
    });
    if (parts.indexOf('monospace') === -1) {
      parts.push('monospace');
    }
    return parts.join(', ');
  }

  window.taskaiTerminal = {
    write: function (data) {
      if (typeof data === 'string' && data.length > 0) {
        term.write(data);
      }
    },
    reset: function () {
      term.reset();
      notifyScrollState();
    },
    setTheme: function (theme) {
      if (theme && typeof theme === 'object') {
        term.options.theme = theme;
      }
    },
    setFont: function (size, family) {
      if (typeof size === 'number' && size > 0) {
        term.options.fontSize = size;
      }
      if (typeof family === 'string' && family.trim().length > 0) {
        term.options.fontFamily = safeFontFamily(family);
      } else {
        term.options.fontFamily = 'monospace';
      }
      notifyResize();
    },
    focus: function () {
      term.focus();
    },
    scrollToBottom: function () {
      term.scrollToBottom();
      notifyScrollState();
    }
  };

  function announceReady() {
    notifyResize();
    if (window.TaskAITerminal && window.TaskAITerminal.onReady) {
      window.TaskAITerminal.onReady(term.cols, term.rows);
    }
  }

  notifyResize();
  setTimeout(announceReady, 60);
})();
