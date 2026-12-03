/**
 * popup.js — 磁力链接解码器交互逻辑
 *
 * 负责：输入监听、结果渲染、复制、历史记录（桌面应用本地存储）。
 * 所有解析均在本地完成，不发起任何网络请求。
 */
(function () {
  'use strict';

  var MagnetLib = window.MagnetLib;
  var HISTORY_KEY = 'magnetDecodeHistory';
  var AUTO_DECODE_KEY = 'magnetDecodeAuto';
  var HISTORY_LIMIT = 30;

  /* ============================================================
     元素引用
     ============================================================ */
  var el = {
    input: document.getElementById('magnet-input'),
    btnDecode: document.getElementById('btn-decode'),
    btnPaste: document.getElementById('btn-paste'),
    btnClearInput: document.getElementById('btn-clear-input'),
    btnClearAll: document.getElementById('btn-clear-all'),
    autoDecode: document.getElementById('auto-decode'),
    statusLine: document.getElementById('status-line'),

    emptyState: document.getElementById('empty-state'),
    resultRoot: document.getElementById('result-root'),

    versionBadge: document.getElementById('version-badge'),
    basicFields: document.getElementById('basic-fields'),

    trackerCount: document.getElementById('tracker-count'),
    trackerList: document.getElementById('tracker-list'),
    trackerEmpty: document.getElementById('tracker-empty'),

    sourcesBody: document.getElementById('sources-body'),
    sourcesEmpty: document.getElementById('sources-empty'),

    btnToggleParams: document.getElementById('btn-toggle-params'),
    paramsBody: document.getElementById('params-body'),

    historyCount: document.getElementById('history-count'),
    historyList: document.getElementById('history-list'),
    historyEmpty: document.getElementById('history-empty'),
    btnClearHistory: document.getElementById('btn-clear-history'),

    toast: document.getElementById('toast')
  };

  var state = {
    current: null,
    history: [],
    autoDecode: true,
    paramsExpanded: false,
    debounceTimer: null,
    toastTimer: null
  };

  /* ============================================================
     工具函数
     ============================================================ */

  /** 创建元素并可选设置属性/文本 */
  function make(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'className') node.className = attrs[key];
        else if (key === 'dataset') {
          Object.keys(attrs.dataset).forEach(function (k) { node.dataset[k] = attrs.dataset[k]; });
        } else node.setAttribute(key, attrs[key]);
      });
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /** 清空节点 */
  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  /** 显示底部轻提示 */
  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('is-visible');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      el.toast.classList.remove('is-visible');
    }, 1600);
  }

  /** 复制文本到剪贴板 */
  function copyText(text) {
    if (!text) return Promise.resolve(false);

    return window.desktopClipboard.writeText(text).then(
      function () { return true; }, function () { return false; }
    );
  }

  /** 复制按钮点击：复制并短暂显示「已复制」 */
  function handleCopy(button, text) {
    copyText(text).then(function (ok) {
      if (!ok) {
        toast('复制失败，请手动选择文本复制');
        return;
      }
      var original = button.textContent;
      button.textContent = '已复制';
      button.classList.add('is-done');
      setTimeout(function () {
        button.textContent = original;
        button.classList.remove('is-done');
      }, 1200);
    });
  }

  /** 生成一个复制按钮 */
  function copyButton(text, label) {
    var btn = make('button', { type: 'button', className: 'copy-btn', title: '复制' }, label || '复制');
    btn.addEventListener('click', function (event) {
      event.stopPropagation();
      handleCopy(btn, text);
    });
    return btn;
  }

  /** 设置状态行 */
  function setStatus(type, message) {
    if (!message) {
      el.statusLine.className = 'status-line';
      el.statusLine.textContent = '';
      return;
    }
    el.statusLine.className = 'status-line is-visible is-' + type;
    el.statusLine.textContent = message;
  }

  /** 根据协议返回对应的 tag 样式类 */
  function protocolTagClass(protocol) {
    switch (protocol) {
      case 'http': return 'tag tag-http';
      case 'https': return 'tag tag-https';
      case 'udp': return 'tag tag-udp';
      case 'wss': case 'ws': return 'tag tag-wss';
      default: return 'tag tag-other';
    }
  }

  /** 版本徽章文本与样式 */
  function versionInfo(version) {
    if (version === 'hybrid (v1 + v2)') return { text: 'Hybrid · v1 + v2', cls: 'tag tag-hybrid' };
    if (version === 'v2') return { text: 'BitTorrent v2', cls: 'tag tag-v2' };
    return { text: 'BitTorrent v1', cls: 'tag tag-v1' };
  }

  /* ============================================================
     桌面应用的本地历史与偏好
     ============================================================ */
  function storageGet(keys) {
    var result = {};
    keys.forEach(function (key) {
      try { result[key] = JSON.parse(localStorage.getItem(key)); }
      catch (error) { result[key] = null; }
    });
    return result;
  }

  function storageSet(values) {
    try {
      Object.keys(values).forEach(function (key) {
        localStorage.setItem(key, JSON.stringify(values[key]));
      });
      return true;
    } catch (error) {
      toast('无法写入本地存储，请检查可用磁盘空间。');
      return false;
    }
  }

  /* ============================================================
     渲染：基本信息
     ============================================================ */
  function renderBasic(data) {
    clear(el.basicFields);

    // 版本徽章
    var vInfo = versionInfo(data.version);
    el.versionBadge.textContent = '';
    el.versionBadge.appendChild(make('span', { className: vInfo.cls }, vInfo.text));

    /**
     * 添加一行字段
     * @param {string} label 字段名
     * @param {Node|string} value 值
     * @param {string} [copyValue] 若提供则显示复制按钮
     * @param {string} [extraClass] 值容器的额外类
     */
    function addRow(label, value, copyValue, extraClass) {
      var row = make('div', { className: 'field-row' });
      row.appendChild(make('dt', { className: 'field-label' }, label));

      var dd = make('dd', { className: 'field-value' });
      if (copyValue) {
        var group = make('div', { className: 'value-group' });
        var textWrap = make('div', { className: 'field-value-text' + (extraClass ? ' ' + extraClass : '') });
        if (typeof value === 'string') textWrap.textContent = value;
        else textWrap.appendChild(value);
        group.appendChild(textWrap);
        group.appendChild(copyButton(copyValue));
        dd.appendChild(group);
      } else {
        if (typeof value === 'string') dd.textContent = value;
        else dd.appendChild(value);
      }

      row.appendChild(dd);
      el.basicFields.appendChild(row);
    }

    // 文件名
    if (data.name) {
      var nameNode = make('span', { className: 'big-name' }, data.name);
      addRow('文件名', nameNode, data.name);
    } else {
      addRow('文件名', make('span', { style: 'color:#8b95ab;' }, '（链接未提供 dn 参数）'));
    }

    // info hash
    if (data.infoHash) {
      addRow('Info Hash', make('span', { className: 'mono' }, data.infoHash), data.infoHash);
      addRow('Hash (大写)', make('span', { className: 'mono' }, data.infoHashUpper), data.infoHashUpper);
      if (data.base32) {
        addRow('Base32 形式', make('span', { className: 'mono' }, data.base32), data.base32);
      }
    }

    // v2 hash
    if (data.v2Multihash) {
      var v2Text = data.v2Multihash;
      addRow('v2 Multihash', make('span', { className: 'mono' }, v2Text), v2Text);
    }

    // 大小
    if (data.exactLengthText) {
      addRow('文件大小', data.exactLengthText, String(data.exactLength));
    } else {
      addRow('文件大小', make('span', { style: 'color:#8b95ab;' }, '（链接未提供 xl 参数）'));
    }

    // 完整磁力链接：默认折叠为一行，避免长链接撑爆面板
    (function addUriRow() {
      var row = make('div', { className: 'field-row' });
      row.appendChild(make('dt', { className: 'field-label' }, '完整链接'));

      var dd = make('dd', { className: 'field-value' });
      var group = make('div', { className: 'value-group' });

      var textWrap = make('div', { className: 'field-value-text' });
      var uriSpan = make('span', { className: 'mono uri-collapsed' }, data.uri);
      uriSpan.title = data.uri;
      textWrap.appendChild(uriSpan);
      group.appendChild(textWrap);

      var expandBtn = make('button', {
        type: 'button',
        className: 'copy-btn',
        title: '展开 / 收起完整链接'
      }, '展开');
      expandBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        var collapsed = uriSpan.classList.toggle('uri-collapsed');
        expandBtn.textContent = collapsed ? '展开' : '收起';
      });
      group.appendChild(expandBtn);

      group.appendChild(copyButton(data.uri));
      dd.appendChild(group);
      row.appendChild(dd);
      el.basicFields.appendChild(row);
    })();
  }

  /* ============================================================
     渲染：追踪器
     ============================================================ */
  function renderTrackers(data) {
    clear(el.trackerList);

    var list = data.trackers || [];
    el.trackerCount.textContent = String(list.length);
    el.trackerEmpty.hidden = list.length > 0;

    list.forEach(function (item, index) {
      var li = make('li', { className: 'tracker-item' });
      li.appendChild(make('span', { className: 'tracker-index' }, index + 1));
      li.appendChild(make('span', { className: protocolTagClass(item.protocol) }, item.protocol.toUpperCase()));
      li.appendChild(make('span', { className: 'tracker-url' }, item.url));
      li.appendChild(copyButton(item.url));
      el.trackerList.appendChild(li);
    });
  }

  /* ============================================================
     渲染：网页种子与其他源
     ============================================================ */
  function renderSources(data) {
    clear(el.sourcesBody);

    var groups = [
      { key: 'ws', title: '网页种子 (ws)', items: data.webSeeds || [] },
      { key: 'xs', title: '精确源 (xs)', items: data.exactSources || [] },
      { key: 'as', title: '可接受源 (as)', items: data.acceptableSources || [] }
    ].filter(function (g) { return g.items.length > 0; });

    el.sourcesEmpty.hidden = groups.length > 0;

    groups.forEach(function (group) {
      var wrap = make('div', { className: 'source-group' });
      var title = make('h3', { className: 'source-group-title' });
      title.appendChild(document.createTextNode(group.title));
      title.appendChild(make('span', { className: 'count-pill' }, group.items.length));
      wrap.appendChild(title);

      var ul = make('ul', { className: 'source-list' });
      group.items.forEach(function (url) {
        var li = make('li', { className: 'source-item' });
        var protocol = MagnetLib.trackerProtocol(url);
        li.appendChild(make('span', { className: protocolTagClass(protocol) }, protocol.toUpperCase()));
        li.appendChild(make('span', { className: 'source-url' }, url));
        li.appendChild(copyButton(url));
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
      el.sourcesBody.appendChild(wrap);
    });
  }

  /* ============================================================
     渲染：全部参数
     ============================================================ */
  function renderParams(data) {
    clear(el.paramsBody);

    var params = data.rawParams || {};
    var keys = Object.keys(params).sort();

    if (keys.length === 0) {
      el.paramsBody.appendChild(make('p', { className: 'panel-empty' }, '没有可显示的参数。'));
      return;
    }

    keys.forEach(function (key) {
      var values = params[key] || [];
      var row = make('div', { className: 'param-row' });
      row.appendChild(make('span', { className: 'param-key' }, key));

      var valuesWrap = make('div', { className: 'param-values' });
      if (values.length === 1) {
        valuesWrap.textContent = values[0];
      } else {
        values.forEach(function (value) {
          valuesWrap.appendChild(make('span', { className: 'param-multi' }, value));
        });
      }
      row.appendChild(valuesWrap);
      el.paramsBody.appendChild(row);
    });
  }

  /* ============================================================
     渲染：整体
     ============================================================ */
  function renderResult(data) {
    state.current = data;

    el.emptyState.hidden = true;
    el.resultRoot.hidden = false;

    renderBasic(data);
    renderTrackers(data);
    renderSources(data);
    renderParams(data);

    // 每次新解析默认收起全部参数
    state.paramsExpanded = false;
    el.paramsBody.hidden = true;
    el.btnToggleParams.textContent = '展开';
  }

  function resetResult() {
    state.current = null;
    el.resultRoot.hidden = true;
    el.emptyState.hidden = false;
    el.input.classList.remove('is-invalid');
    setStatus('', '');
    clear(el.basicFields);
    clear(el.trackerList);
    clear(el.sourcesBody);
    clear(el.paramsBody);
  }

  /* ============================================================
     解析主流程
     ============================================================ */
  function decode(options) {
    var opts = options || {};
    var raw = el.input.value;

    if (!raw.trim()) {
      resetResult();
      return;
    }

    var result = MagnetLib.parseMagnet(raw);

    if (!result.ok) {
      el.input.classList.add('is-invalid');
      el.resultRoot.hidden = true;
      el.emptyState.hidden = false;
      setStatus('error', result.error);
      return;
    }

    el.input.classList.remove('is-invalid');
    renderResult(result.data);

    if (result.data.repaired) {
      setStatus('warn', '已自动补全为完整磁力链接格式。');
    } else {
      setStatus('ok', '解析成功 · 共 ' + result.data.trackers.length + ' 个追踪器');
    }

    if (opts.recordHistory !== false) {
      addHistory(result.data);
    }
  }

  /** 防抖解码（输入时） */
  function scheduleDecode() {
    clearTimeout(state.debounceTimer);
    if (!state.autoDecode || !el.input.value.trim()) {
      resetResult();
      return;
    }
    state.debounceTimer = setTimeout(function () {
      decode();
    }, 260);
  }

  /* ============================================================
     历史记录
     ============================================================ */
  function addHistory(data) {
    var key = data.infoHash || data.v2Multihash || data.uri;

    // 去重：同一 hash 只保留最新一条
    state.history = state.history.filter(function (item) {
      return (item.infoHash || item.v2Multihash || item.uri) !== key;
    });

    state.history.unshift({
      uri: data.uri,
      infoHash: data.infoHash,
      v2Multihash: data.v2Multihash,
      base32: data.base32,
      name: data.name,
      exactLengthText: data.exactLengthText,
      trackerCount: data.trackers.length,
      version: data.version,
      time: Date.now()
    });

    if (state.history.length > HISTORY_LIMIT) {
      state.history = state.history.slice(0, HISTORY_LIMIT);
    }

    renderHistory();
    storageSet(makeHistoryPayload());
  }

  function makeHistoryPayload() {
    var payload = {};
    payload[HISTORY_KEY] = state.history;
    return payload;
  }

  function formatTime(ts) {
    var date = new Date(ts);
    var now = new Date();
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    var sameDay = date.toDateString() === now.toDateString();
    if (sameDay) return pad(date.getHours()) + ':' + pad(date.getMinutes());
    return (date.getMonth() + 1) + '月' + date.getDate() + '日';
  }

  function renderHistory() {
    clear(el.historyList);

    el.historyCount.textContent = String(state.history.length);
    el.historyEmpty.hidden = state.history.length > 0;

    state.history.forEach(function (item) {
      var li = make('li', { className: 'history-item' });

      var main = make('div', { className: 'history-main' });
      var displayName = item.name || ('未命名 · ' + (item.infoHash || item.v2Multihash || '').slice(0, 12) + '…');
      main.appendChild(make('div', { className: 'history-name' }, displayName));

      var meta = make('div', { className: 'history-meta' });
      var vInfo = versionInfo(item.version);
      meta.appendChild(make('span', { className: vInfo.cls }, item.version === 'v2' ? 'v2' : item.version === 'hybrid (v1 + v2)' ? 'v1+v2' : 'v1'));
      if (item.exactLengthText) {
        meta.appendChild(make('span', {}, item.exactLengthText.split(' (')[0]));
      }
      meta.appendChild(make('span', {}, item.trackerCount + ' 个 tracker'));
      meta.appendChild(make('span', {}, formatTime(item.time)));
      main.appendChild(meta);

      li.appendChild(main);

      var actions = make('div', { className: 'history-actions' });
      var loadBtn = make('button', { type: 'button', className: 'btn-tiny', title: '重新载入并解析' }, '载入');
      loadBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        el.input.value = item.uri;
        decode({ recordHistory: false });
        el.input.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        toast('已载入历史链接');
      });
      actions.appendChild(loadBtn);
      actions.appendChild(copyButton(item.uri));
      li.appendChild(actions);

      // 点击整行也载入
      li.addEventListener('click', function () {
        el.input.value = item.uri;
        decode({ recordHistory: false });
        toast('已载入历史链接');
      });

      el.historyList.appendChild(li);
    });
  }

  /* ============================================================
     事件绑定
     ============================================================ */
  function bindEvents() {
    // 输入
    el.input.addEventListener('input', scheduleDecode);

    // 回车（Ctrl/Cmd+Enter 或单行粘贴后回车）立即解码
    el.input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (state.debounceTimer) clearTimeout(state.debounceTimer);
        decode();
      }
    });

    // 解码按钮
    el.btnDecode.addEventListener('click', function () {
      if (state.debounceTimer) clearTimeout(state.debounceTimer);
      decode();
    });

    // 粘贴按钮
    el.btnPaste.addEventListener('click', function () {
      window.desktopClipboard.readText().then(function (text) {
        if (!text) { toast('剪贴板为空'); return; }
        clearTimeout(state.debounceTimer);
        el.input.value = text.trim();
        decode();
      }, function () {
        toast('无法读取剪贴板，请手动粘贴');
        el.input.focus();
      });
    });

    // 清空输入
    el.btnClearInput.addEventListener('click', function () {
      el.input.value = '';
      resetResult();
      el.input.focus();
    });

    // 全部重置
    el.btnClearAll.addEventListener('click', function () {
      el.input.value = '';
      resetResult();
      setStatus('', '');
      el.input.focus();
    });

    // 自动解码开关
    el.autoDecode.addEventListener('change', function () {
      clearTimeout(state.debounceTimer);
      state.autoDecode = el.autoDecode.checked;
      var payload = {};
      payload[AUTO_DECODE_KEY] = state.autoDecode;
      storageSet(payload);
      if (state.autoDecode && el.input.value.trim()) decode();
    });

    // 全部参数展开/收起
    el.btnToggleParams.addEventListener('click', function () {
      state.paramsExpanded = !state.paramsExpanded;
      el.paramsBody.hidden = !state.paramsExpanded;
      el.btnToggleParams.textContent = state.paramsExpanded ? '收起' : '展开';
    });

    // 清空历史
    el.btnClearHistory.addEventListener('click', function () {
      if (state.history.length === 0) {
        toast('历史记录已经是空的');
        return;
      }
      state.history = [];
      renderHistory();
      if (storageSet(makeHistoryPayload())) toast('已清空历史记录');
    });
  }

  /* ============================================================
     初始化
     ============================================================ */
  function init() {
    bindEvents();

    var result = storageGet([HISTORY_KEY, AUTO_DECODE_KEY]);
    var history = result[HISTORY_KEY];
    state.history = Array.isArray(history) ? history.filter(function (item) {
      return item && typeof item.uri === 'string';
    }).slice(0, HISTORY_LIMIT) : [];
    renderHistory();
    if (typeof result[AUTO_DECODE_KEY] === 'boolean') {
      state.autoDecode = result[AUTO_DECODE_KEY];
      el.autoDecode.checked = state.autoDecode;
    }

    el.input.focus();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
