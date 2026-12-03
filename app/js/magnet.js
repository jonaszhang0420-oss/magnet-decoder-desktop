/**
 * magnet.js — 磁力链接（Magnet URI）解析核心
 *
 * 纯前端实现，不依赖任何网络或第三方库。
 * 遵循 BEP-9（Magnet URI Extension）与 BEP-53（xt 命名空间）。
 *
 * 支持的 xt 命名空间：
 *   urn:btih:<40 位十六进制>   —— BitTorrent v1 info-hash
 *   urn:btih:<32 位 Base32>    —— BitTorrent v1 info-hash（Base32 编码）
 *   urn:btmh:<1220...>         —— BitTorrent v2 multihash（sha2-256）
 *
 * 常用参数：
 *   dn  显示名称（Display Name）
 *   xl  精确长度（Exact Length，字节）
 *   tr  追踪器（Tracker）
 *   ws  网页种子（Web Seed）
 *   so  选择项（Select Only，索引或索引区间）
 *   xs  精确源（Exact Source）
 *   as  可接受源（Acceptable Source）
 *   kt  关键词（Keywords）
 *   ix  索引（Index，针对种子集合）
 *   mt  清单类型（Manifest Topic）
 *   ws  网页种子
 */
(function (global) {
  'use strict';

  /** Base32 字母表（RFC 4648） */
  var BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  /** 常见字段的中文说明，用于结果面板展示 */
  var FIELD_LABELS = {
    dn: '显示名称',
    xl: '精确大小',
    tr: '追踪器',
    ws: '网页种子',
    so: '仅选择项',
    xs: '精确源',
    as: '可接受源',
    kt: '关键词',
    ix: '索引',
    mt: '清单类型'
  };

  /**
   * 把 Base32 字符串还原为十六进制。
   *
   * 注意：JavaScript 的位运算强制使用 32 位有符号整数，若把多个 5 位组
   * 连续左移累积到超过 32 位，高位会被静默丢弃（曾导致 40 位 hash 只
   * 还原出 35 位）。这里改为「每次只保留不足 5 位的余量」，让累积值
   * 始终小于 2^8，从而完全不触碰 32 位边界。
   *
   * @param {string} input 32 位 Base32 字符串
   * @returns {string|null} 40 位小写十六进制；输入非法时返回 null
   */
  function base32ToHex(input) {
    if (typeof input !== 'string') return null;
    var str = input.toUpperCase().replace(/=+$/, '');
    if (!/^[A-Z2-7]+$/.test(str)) return null;

    var bits = 0;   // 当前累积的比特数（始终 < 5）
    var value = 0;  // 当前累积的比特值（始终 < 2^8）
    var hex = '';

    for (var i = 0; i < str.length; i += 1) {
      var idx = BASE32_ALPHABET.indexOf(str.charAt(i));
      if (idx < 0) return null;

      // 把 5 位并入累积值；因 bits < 5，结果最多 9 位，绝对安全
      value = (value << 5) | idx;
      bits += 5;

      // 每凑满 4 位就输出一个十六进制字符
      while (bits >= 4) {
        bits -= 4;
        hex += ((value >> bits) & 0xf).toString(16);
        // 丢弃已输出的高位，只保留剩余 bits 位
        value &= (1 << bits) - 1;
      }
    }
    return hex;
  }

  /**
   * 把十六进制 info-hash 转成 Base32（用于展示另一种写法）。
   *
   * 与 base32ToHex 同理：每输出一个 5 位字符就丢弃已用掉的高位，
   * 累积值始终不超过 8 位，避免 32 位整数溢出。
   *
   * @param {string} hex 40 位十六进制
   * @returns {string|null}
   */
  function hexToBase32(hex) {
    if (typeof hex !== 'string' || !/^[0-9a-fA-F]{40}$/.test(hex)) return null;

    var bits = 0;   // 累积比特数（始终 < 5）
    var value = 0;  // 累积值（始终 < 2^8）
    var out = '';

    for (var i = 0; i < hex.length; i += 1) {
      value = (value << 4) | parseInt(hex.charAt(i), 16);
      bits += 4;

      while (bits >= 5) {
        bits -= 5;
        out += BASE32_ALPHABET.charAt((value >> bits) & 0x1f);
        value &= (1 << bits) - 1;
      }
    }

    // 补齐末尾不足 5 位的余量（左移补零）
    if (bits > 0) {
      out += BASE32_ALPHABET.charAt((value << (5 - bits)) & 0x1f);
    }
    return out;
  }

  /**
   * 安全解码 URI 组件。形如 %E4%B8%AD 的内容会被还原成中文；
   * 解码失败时回退为原文，避免整个解析流程中断。
   * @param {string} raw
   * @returns {string}
   */
  function safeDecode(raw) {
    if (typeof raw !== 'string') return '';
    var text = raw.replace(/\+/g, ' ');
    try {
      return decodeURIComponent(text);
    } catch (err) {
      return text;
    }
  }

  /**
   * 解析查询字符串，保留重复键（例如多个 tr）。
   * @param {string} query 形如 a=1&b=2 的字符串
   * @returns {Object<string, string[]>}
   */
  function parseQuery(query) {
    var result = Object.create(null);
    if (!query) return result;

    var pairs = query.split('&');
    for (var i = 0; i < pairs.length; i += 1) {
      var pair = pairs[i];
      if (!pair) continue;
      var eq = pair.indexOf('=');
      var rawKey = eq === -1 ? pair : pair.slice(0, eq);
      var rawValue = eq === -1 ? '' : pair.slice(eq + 1);
      var key = safeDecode(rawKey).toLowerCase();
      if (!key) continue;
      if (!result[key]) result[key] = [];
      result[key].push(safeDecode(rawValue));
    }
    return result;
  }

  /**
   * 归一化用户输入：
   * - 去掉首尾空白与零宽字符
   * - 去掉包裹的引号、尖括号
   * - 允许用户只粘贴 40 位 hash / 32 位 base32，自动补 magnet 前缀
   * - 允许用户粘贴带 magnet: 但缺少 ?xt 前缀的残缺链接
   * @param {string} input
   * @returns {{ uri: string, repaired: boolean }}
   */
  function normalizeInput(input) {
    var text = String(input == null ? '' : input)
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim();

    // 去掉成对的引号、书名号、尖括号
    text = text.replace(/^["'“”‘’<《]+/, '').replace(/["'“”‘’>》]+$/, '').trim();

    if (!text) return { uri: '', repaired: false };

    var repaired = false;

    // 纯 hash：40 位十六进制 或 32 位 Base32
    if (/^[0-9a-fA-F]{40}$/.test(text)) {
      return { uri: 'magnet:?xt=urn:btih:' + text.toLowerCase(), repaired: true };
    }
    if (/^[A-Za-z2-7]{32}$/.test(text)) {
      return { uri: 'magnet:?xt=urn:btih:' + text.toUpperCase(), repaired: true };
    }

    // 只补全由查询参数组成且包含 BitTorrent xt 的输入。
    var query = text.replace(/^\?/, '');
    if (/^[\w.-]+=/.test(query)) {
      var topics = parseQuery(query).xt || [];
      if (topics.some(function (topic) { return /^urn:(btih|btmh):/i.test(topic); })) {
        text = 'magnet:?' + query;
        repaired = true;
      }
    }

    // magnet: 后直接跟 xt=（缺少 ?）
    if (/^magnet:(?!\?)/i.test(text)) {
      text = 'magnet:?' + text.slice('magnet:'.length).replace(/^\?*/, '');
      repaired = true;
    }

    return { uri: text, repaired: repaired };
  }

  /**
   * 把字节数格式化为易读文本。
   * @param {number} bytes
   * @returns {string}
   */
  function formatBytes(bytes) {
    var num = Number(bytes);
    if (!isFinite(num) || num < 0) return '';
    if (num < 1024) return num + ' B';

    var units = ['KB', 'MB', 'GB', 'TB', 'PB'];
    var value = num;
    var unitIndex = -1;
    do {
      value /= 1024;
      unitIndex += 1;
    } while (value >= 1024 && unitIndex < units.length - 1);

    var digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
    return value.toFixed(digits) + ' ' + units[unitIndex] + ' (' + num.toLocaleString('en-US') + ' 字节)';
  }

  /**
   * 判断 tracker 使用的传输协议。
   * @param {string} url
   * @returns {string} 协议名，例如 http / https / udp
   */
  function trackerProtocol(url) {
    var match = /^([a-z][a-z0-9+.-]*):/i.exec(String(url || ''));
    return match ? match[1].toLowerCase() : '未知';
  }

  /**
   * 主解析函数。
   * @param {string} input 用户输入的磁力链接或裸 hash
   * @returns {{ ok: boolean, error?: string, data?: object }}
   */
  function parseMagnet(input) {
    var normalized = normalizeInput(input);
    var uri = normalized.uri;

    if (!uri) {
      return { ok: false, error: '请输入磁力链接，例如 magnet:?xt=urn:btih:...' };
    }
    if (!/^magnet:/i.test(uri)) {
      return {
        ok: false,
        error: '这不是磁力链接。链接需要以 magnet:? 开头，或直接粘贴 40 位 info hash。'
      };
    }

    var queryStart = uri.indexOf('?');
    var query = queryStart === -1 ? '' : uri.slice(queryStart + 1);
    var params = parseQuery(query);

    // ---- xt：可能有多条，逐条识别命名空间 ----
    var xtList = params.xt || [];
    var btih = null;   // 十六进制 v1 hash
    var btmh = null;   // v2 multihash 原文
    var xtRawList = [];

    for (var i = 0; i < xtList.length; i += 1) {
      var xt = String(xtList[i] || '').trim();
      xtRawList.push(xt);

      var v1 = /^urn:btih:([0-9a-zA-Z]+)$/i.exec(xt);
      if (v1 && !btih) {
        var token = v1[1];
        if (/^[0-9a-fA-F]{40}$/.test(token)) {
          btih = token.toLowerCase();
        } else if (/^[A-Za-z2-7]{32}$/.test(token)) {
          var converted = base32ToHex(token);
          if (converted && converted.length === 40) btih = converted;
        }
      }

      var v2 = /^urn:btmh:(1220[0-9a-f]{64})$/i.exec(xt);
      if (v2 && !btmh) {
        btmh = v2[1].toLowerCase();
      }
    }

    if (!btih && !btmh) {
      if (xtRawList.length === 0) {
        return {
          ok: false,
          error: '链接里没有 xt 参数（urn:btih 信息哈希），可能不是完整的磁力链接。'
        };
      }
      return {
        ok: false,
        error: '无法识别哈希。v1 需要 40 位十六进制或 32 位 Base32，v2 需要 1220 加 64 位十六进制。'
      };
    }

    // ---- 其余字段 ----
    var name = (params.dn && params.dn[0]) || '';
    var trackers = (params.tr || []).filter(Boolean);
    var webSeeds = (params.ws || []).filter(Boolean);
    var exactSources = (params.xs || []).filter(Boolean);
    var acceptableSources = (params.as || []).filter(Boolean);
    var keywords = (params.kt || []).filter(Boolean);
    var selectOnly = (params.so || []).filter(Boolean);
    var indexes = (params.ix || []).filter(Boolean);
    var manifestType = (params.mt && params.mt[0]) || '';

    var exactLengthRaw = (params.xl && params.xl[0]) || '';
    var exactLength = /^\d+$/.test(exactLengthRaw) ? Number(exactLengthRaw) : null;

    // v2 的 btmh 形式为 1220 + 64 位十六进制（multihash sha2-256）
    var v2HashHex = btmh ? btmh.slice(4) : '';

    var data = {
      uri: uri,
      repaired: normalized.repaired,
      infoHash: btih || '',
      infoHashUpper: btih ? btih.toUpperCase() : '',
      base32: btih ? hexToBase32(btih) : '',
      v2Multihash: btmh || '',
      v2Hash: v2HashHex,
      version: btih ? (btmh ? 'hybrid (v1 + v2)' : 'v1') : 'v2',
      name: name,
      exactLength: exactLength,
      exactLengthText: exactLength === null ? '' : formatBytes(exactLength),
      trackers: trackers.map(function (url) {
        return { url: url, protocol: trackerProtocol(url) };
      }),
      webSeeds: webSeeds,
      exactSources: exactSources,
      acceptableSources: acceptableSources,
      keywords: keywords,
      selectOnly: selectOnly,
      indexes: indexes,
      manifestType: manifestType,
      xtRaw: xtRawList,
      // 原始参数全集，按字段名分组，供「全部参数」区展示
      rawParams: params
    };

    return { ok: true, data: data };
  }

  var api = {
    parseMagnet: parseMagnet,
    normalizeInput: normalizeInput,
    base32ToHex: base32ToHex,
    hexToBase32: hexToBase32,
    formatBytes: formatBytes,
    trackerProtocol: trackerProtocol,
    FIELD_LABELS: FIELD_LABELS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.MagnetLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
