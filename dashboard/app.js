const ui = {
  scanBtn: document.getElementById("scan-btn"),
  stopBtn: document.getElementById("stop-btn"),
  retryBtn: document.getElementById("retry-btn"),
  exportCsvBtn: document.getElementById("export-csv-btn"),
  exportJsonBtn: document.getElementById("export-json-btn"),
  statusTitle: document.getElementById("status-title"),
  statusDetail: document.getElementById("status-detail"),
  spinner: document.getElementById("spinner"),
  totalCount: document.getElementById("total-count"),
  validCount: document.getElementById("valid-count"),
  brokenCount: document.getElementById("broken-count"),
  duplicateCount: document.getElementById("duplicate-count"),
  tree: document.getElementById("tree"),
  list: document.getElementById("list"),
  autoRemoveToggle: document.getElementById("auto-remove"),
  concurrencyInput: document.getElementById("concurrency"),
  timeoutInput: document.getElementById("timeout"),
  filterSelect: document.getElementById("filter"),
  whitelistBtn: document.getElementById("whitelist-btn"),
  whitelistPanel: document.getElementById("whitelist-panel"),
  whitelistInput: document.getElementById("whitelist-input"),
  whitelistAdd: document.getElementById("whitelist-add"),
  whitelistFile: document.getElementById("whitelist-file"),
  whitelistImport: document.getElementById("whitelist-import"),
  whitelistExport: document.getElementById("whitelist-export"),
  whitelistList: document.getElementById("whitelist-list"),
  whitelistRemove: document.getElementById("whitelist-remove"),
  whitelistClear: document.getElementById("whitelist-clear"),
  whitelistClose: document.getElementById("close-whitelist")
};

const state = {
  inProgress: false,
  cancelled: false,
  allBookmarks: [],
  tree: null,
  results: new Map(),
  duplicates: new Map(),
  crossFolder: new Map(),
  selectedFolder: "all",
  whitelist: new Set()
};

const DEFAULTS = {
  autoRemoveSameFolderDuplicates: true,
  requestTimeoutMs: 7000,
  concurrentChecks: 10
};

const updateStatus = (title, detail) => {
  ui.statusTitle.textContent = title;
  ui.statusDetail.textContent = detail;
};

const setScanning = (isScanning) => {
  state.inProgress = isScanning;
  ui.scanBtn.disabled = isScanning;
  ui.stopBtn.disabled = !isScanning;
  ui.retryBtn.disabled = isScanning || state.allBookmarks.length === 0;
  ui.exportCsvBtn.disabled = isScanning || state.allBookmarks.length === 0;
  ui.exportJsonBtn.disabled = isScanning || state.allBookmarks.length === 0;
  ui.spinner.classList.toggle("active", isScanning);
};

const normalizeUrl = (url) => {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== "http:" && protocol !== "https:") {
      return url.trim();
    }
    parsed.hash = "";
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.replace(/\/$/, "");
    const search = parsed.search;
    return `${protocol}//${host}${pathname}${search}`;
  } catch (error) {
    return url.trim();
  }
};

const isWhitelisted = (url) => {
  const normalized = normalizeUrl(url);
  return normalized && state.whitelist.has(normalized);
};

const applyWhitelistToResults = () => {
  if (!state.whitelist.size) return;
  state.allBookmarks.forEach((bookmark) => {
    if (isWhitelisted(bookmark.url)) {
      state.results.set(bookmark.id, "valid");
    }
  });
};

const saveWhitelist = async () => {
  await chrome.storage.local.set({
    validWhitelist: Array.from(state.whitelist)
  });
};

const renderWhitelist = () => {
  ui.whitelistList.innerHTML = "";
  const items = Array.from(state.whitelist).sort((a, b) => a.localeCompare(b));
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "白名单为空";
    ui.whitelistList.appendChild(empty);
    return;
  }
  items.forEach((url) => {
    const row = document.createElement("label");
    row.className = "whitelist-item";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = url;
    const text = document.createElement("span");
    text.textContent = url;
    row.appendChild(checkbox);
    row.appendChild(text);
    ui.whitelistList.appendChild(row);
  });
};

const getBookmarkPath = (node, map) => {
  const segments = [];
  let current = node.parentId ? map.get(node.parentId) : null;
  while (current) {
    if (current.title) {
      segments.unshift(current.title);
    }
    current = current.parentId ? map.get(current.parentId) : null;
  }
  return segments.join(" / ") || "根目录";
};

const flattenBookmarks = (nodes, map, result = []) => {
  nodes.forEach((node) => {
    map.set(node.id, node);
    if (node.url) {
      result.push(node);
    }
    if (node.children) {
      flattenBookmarks(node.children, map, result);
    }
  });
  return result;
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const checkUrl = async (url, timeoutMs, method = "HEAD") => {
  if (!url || !url.startsWith("http")) {
    return "unknown";
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, {
      method,
      mode: "no-cors",
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!response || response.type === "opaque") {
      return "unknown";
    }
    return response.ok ? "valid" : "broken";
  } catch (error) {
    return "broken";
  }
};

const runPool = async (items, worker, concurrency) => {
  const results = [];
  let index = 0;

  const runners = Array.from({ length: concurrency }, async () => {
    while (index < items.length && !state.cancelled) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
      await wait(0);
    }
  });

  await Promise.all(runners);
  return results;
};

const ensureNode = (parent, title) => {
  const existing = parent.children.find((child) => child.title === title);
  if (existing) return existing;
  const node = {
    title,
    children: [],
    bookmarks: [],
    count: 0,
    open: false
  };
  parent.children.push(node);
  return node;
};

const buildTree = (bookmarks) => {
  const root = {
    title: "all",
    children: [],
    bookmarks: [],
    count: 0,
    open: true,
    depth: 0,
    parentDepth: -1
  };
  bookmarks.forEach((bookmark) => {
    const parts = bookmark.path.split(" / ");
    let current = root;
    current.count += 1;
    parts.forEach((part) => {
      const parent = current;
      current = ensureNode(current, part);
      if (current.depth == null) {
        current.parentDepth = parent.depth ?? 0;
        current.depth = current.parentDepth + 1;
        current.open = current.depth <= 1;
      }
      current.count += 1;
    });
    current.bookmarks.push(bookmark);
  });
  return root;
};

const renderTreeNode = (node, container, depth) => {
  node.children.forEach((child) => {
    const row = document.createElement("div");
    row.className = "tree-item";
    row.style.marginLeft = `${depth * 10}px`;
    row.classList.toggle("active", state.selectedFolder === child.titlePath);

    const caret = document.createElement("span");
    caret.textContent = child.children.length ? (child.open ? "▾" : "▸") : "•";
    caret.style.marginRight = "6px";
    caret.style.cursor = "pointer";
    caret.addEventListener("click", (event) => {
      event.stopPropagation();
      child.open = !child.open;
      renderTree();
    });
    row.appendChild(caret);

    const label = document.createElement("span");
    label.textContent = child.title;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = child.count;
    row.appendChild(label);
    row.appendChild(count);
    row.addEventListener("click", () => {
      state.selectedFolder = child.titlePath;
      renderTree();
      renderList();
    });
    container.appendChild(row);

    if (child.children.length) {
      const children = document.createElement("div");
      children.className = `tree-children ${child.open ? "open" : ""}`;
      container.appendChild(children);
      renderTreeNode(child, children, depth + 1);
    }
  });
};

const assignPaths = (node, path) => {
  node.children.forEach((child) => {
    const nextPath = path ? `${path} / ${child.title}` : child.title;
    child.titlePath = nextPath;
    assignPaths(child, nextPath);
  });
};

const renderTree = () => {
  ui.tree.innerHTML = "";
  const allItem = document.createElement("div");
  allItem.className = "tree-item";
  allItem.textContent = `全部书签 (${state.allBookmarks.length})`;
  allItem.classList.toggle("active", state.selectedFolder === "all");
  allItem.addEventListener("click", () => {
    state.selectedFolder = "all";
    renderTree();
    renderList();
  });
  ui.tree.appendChild(allItem);

  if (!state.tree) return;
  assignPaths(state.tree, "");
  renderTreeNode(state.tree, ui.tree, 1);
};

const getStatusTag = (bookmark) => {
  const result = state.results.get(bookmark.id);
  const duplicates = state.duplicates.get(bookmark.id);
  if (duplicates) return { label: "重复", className: "duplicate" };
  if (isWhitelisted(bookmark.url)) return { label: "已白名单", className: "valid" };
  if (result === "broken") return { label: "失效", className: "broken" };
  if (result === "valid") return { label: "有效", className: "valid" };
  if (result === "unknown") return { label: "可疑", className: "unknown" };
  return { label: "未扫描", className: "unknown" };
};

const shouldShowByFilter = (bookmark) => {
  const filter = ui.filterSelect.value;
  const result = state.results.get(bookmark.id);
  const duplicate = state.duplicates.get(bookmark.id);
  if (filter === "all") return true;
  if (filter === "valid") return result === "valid";
  if (filter === "broken") return result === "broken";
  if (filter === "unknown") return result === "unknown";
  if (filter === "duplicate") return Boolean(duplicate);
  return true;
};

const renderList = () => {
  ui.list.innerHTML = "";
  const selected = state.selectedFolder;
  const bookmarks =
    selected === "all"
      ? state.allBookmarks
      : state.allBookmarks.filter((item) => item.path === selected);
  const filtered = bookmarks.filter(shouldShowByFilter);
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "当前筛选无内容";
    ui.list.appendChild(empty);
    return;
  }
  const statusOrder = {
    失效: 0,
    可疑: 1,
    重复: 2,
    有效: 3,
    未扫描: 4
  };
  const grouped = new Map();
  filtered.forEach((bookmark) => {
    const tag = getStatusTag(bookmark).label;
    const key = `${bookmark.path}::${tag}`;
    if (!grouped.has(key)) {
      grouped.set(key, { path: bookmark.path, status: tag, items: [] });
    }
    grouped.get(key).items.push(bookmark);
  });

  Array.from(grouped.values())
    .sort((a, b) => {
      if (a.path !== b.path) return a.path.localeCompare(b.path, "zh");
      return (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99);
    })
    .forEach((group) => {
    const header = document.createElement("div");
    header.className = "bookmark-card group-header";
    const row = document.createElement("div");
    row.className = "bookmark-row";
    const title = document.createElement("div");
    title.className = "bookmark-title";
    title.textContent = `${group.path} · ${group.status}`;
    const count = document.createElement("span");
    count.className = "bookmark-meta";
    count.textContent = `${group.items.length} 条`;
    row.appendChild(title);
    row.appendChild(count);
    header.appendChild(row);
    ui.list.appendChild(header);

    group.items.forEach((bookmark) => {
      const card = document.createElement("div");
      const tag = getStatusTag(bookmark);
      card.className = `bookmark-card ${tag.className}`;
      const row = document.createElement("div");
      row.className = "bookmark-row";
      const tagEl = document.createElement("span");
      tagEl.className = `tag ${tag.className}`;
      tagEl.textContent = tag.label;
      row.appendChild(tagEl);

      const name = document.createElement("span");
      name.className = "bookmark-title";
      name.textContent = bookmark.title || bookmark.url;
      row.appendChild(name);
      card.appendChild(row);

      const url = document.createElement("div");
      url.className = "bookmark-meta";
      url.textContent = bookmark.url;
      card.appendChild(url);

      const path = document.createElement("div");
      path.className = "bookmark-path";
      path.textContent = bookmark.path;
      card.appendChild(path);

      const actions = document.createElement("div");
      actions.className = "bookmark-actions";
      const openBtn = document.createElement("button");
      openBtn.textContent = "打开";
      openBtn.addEventListener("click", () => {
        chrome.tabs.create({ url: bookmark.url });
      });
      actions.appendChild(openBtn);

      const whitelistBtn = document.createElement("button");
      const whitelisted = isWhitelisted(bookmark.url);
      whitelistBtn.textContent = whitelisted ? "已标记有效" : "标记有效";
      whitelistBtn.disabled = whitelisted;
      whitelistBtn.addEventListener("click", async () => {
        const normalized = normalizeUrl(bookmark.url);
        if (!normalized) return;
        state.whitelist.add(normalized);
        await chrome.storage.local.set({
          validWhitelist: Array.from(state.whitelist)
        });
        applyWhitelistToResults();
        renderGroupsAndStats();
      });
      actions.appendChild(whitelistBtn);

      const removeBtn = document.createElement("button");
      removeBtn.textContent = "删除";
      removeBtn.className = "destructive";
      removeBtn.addEventListener("click", async () => {
        await chrome.bookmarks.remove(bookmark.id);
        state.allBookmarks = state.allBookmarks.filter(
          (item) => item.id !== bookmark.id
        );
        state.results.delete(bookmark.id);
        state.duplicates.delete(bookmark.id);
        renderGroupsAndStats();
      });
      actions.appendChild(removeBtn);

      card.appendChild(actions);
      ui.list.appendChild(card);
    });
  });
};

const renderStats = () => {
  const total = state.allBookmarks.length;
  const valid = Array.from(state.results.values()).filter(
    (value) => value === "valid"
  ).length;
  const broken = Array.from(state.results.values()).filter(
    (value) => value === "broken"
  ).length;
  const unknown = Array.from(state.results.values()).filter(
    (value) => value === "unknown"
  ).length;
  const duplicates = state.duplicates.size;
  ui.totalCount.textContent = total;
  ui.validCount.textContent = valid;
  ui.brokenCount.textContent = broken;
  ui.duplicateCount.textContent = duplicates;
  const unknownEl = document.getElementById("unknown-count");
  if (unknownEl) {
    unknownEl.textContent = unknown;
  }
};

const renderGroupsAndStats = () => {
  state.tree = buildTree(state.allBookmarks);
  applyWhitelistToResults();
  renderStats();
  renderTree();
  renderList();
  ui.retryBtn.disabled = state.allBookmarks.length === 0;
  ui.exportCsvBtn.disabled = state.allBookmarks.length === 0;
  ui.exportJsonBtn.disabled = state.allBookmarks.length === 0;
};

const buildDuplicateMap = () => {
  const urlGroups = new Map();
  state.allBookmarks.forEach((bookmark) => {
    const normalized = normalizeUrl(bookmark.url);
    if (!urlGroups.has(normalized)) {
      urlGroups.set(normalized, []);
    }
    urlGroups.get(normalized).push(bookmark);
  });

  state.duplicates.clear();
  state.crossFolder.clear();
  urlGroups.forEach((group, normalized) => {
    if (group.length < 2) return;
    const paths = group.map((item) => item.path);
    const uniquePaths = Array.from(new Set(paths));
    if (uniquePaths.length === 1) {
      const keep = group[0];
      group.slice(1).forEach((item) => {
        state.duplicates.set(item.id, {
          keepId: keep.id,
          message: `同目录重复：保留「${keep.title || keep.url}」`
        });
      });
    } else {
      state.crossFolder.set(normalized, uniquePaths);
      group.forEach((item) => {
        state.duplicates.set(item.id, {
          keepId: null,
          message: "跨目录重复"
        });
      });
    }
  });
};

const removeSameFolderDuplicates = async () => {
  const targets = Array.from(state.duplicates.entries())
    .filter(([, info]) => info.keepId)
    .map(([id]) => id);
  if (!targets.length) return;
  await Promise.all(targets.map((id) => chrome.bookmarks.remove(id)));
  state.allBookmarks = state.allBookmarks.filter(
    (item) => !targets.includes(item.id)
  );
  targets.forEach((id) => state.duplicates.delete(id));
};

const checkUrlAccurate = async (url, timeoutMs) => {
  if (isWhitelisted(url)) {
    return "valid";
  }
  const attempts = [
    { method: "HEAD", timeout: timeoutMs },
    { method: "GET", timeout: timeoutMs + 2000 }
  ];
  const retryCount = 2;
  let lastResult = "broken";

  for (let i = 0; i < attempts.length; i += 1) {
    lastResult = await checkUrl(url, attempts[i].timeout, attempts[i].method);
    if (lastResult === "valid") return "valid";
    await wait(200);
  }

  for (let retry = 0; retry < retryCount; retry += 1) {
    const backoff = 300 * Math.pow(2, retry);
    await wait(backoff);
    lastResult = await checkUrl(url, timeoutMs + 2000, "GET");
    if (lastResult === "valid") return "valid";
  }

  return lastResult === "unknown" ? "unknown" : "broken";
};

const scanBookmarks = async () => {
  state.cancelled = false;
  state.results.clear();
  updateStatus("扫描中...", "正在加载书签信息");
  setScanning(true);

  const tree = await chrome.bookmarks.getTree();
  const nodeMap = new Map();
  const raw = flattenBookmarks(tree, nodeMap, []);
  state.allBookmarks = raw.map((node) => ({
    id: node.id,
    title: node.title,
    url: node.url,
    path: getBookmarkPath(node, nodeMap)
  }));
  buildDuplicateMap();
  applyWhitelistToResults();
  renderGroupsAndStats();

  const concurrency = Number(ui.concurrencyInput.value) || DEFAULTS.concurrentChecks;
  const timeoutMs = Number(ui.timeoutInput.value) || DEFAULTS.requestTimeoutMs;

  updateStatus("扫描中...", "开始并发检测链接状态");

  await runPool(state.allBookmarks, async (bookmark, index) => {
    if (state.cancelled) return null;
    const result = await checkUrlAccurate(bookmark.url, timeoutMs);
    state.results.set(bookmark.id, result);
    if (index % 10 === 0) {
      updateStatus(
        "扫描中...",
        `已检查 ${index + 1} / ${state.allBookmarks.length}`
      );
    }
    if (index % 20 === 0) {
      renderStats();
      renderList();
    }
    return result;
  }, concurrency);

  if (ui.autoRemoveToggle.checked) {
    await removeSameFolderDuplicates();
  }

  if (!state.cancelled) {
    updateStatus("扫描完成", "已生成清理建议与状态标识。");
  } else {
    updateStatus("已停止", "扫描已暂停。");
  }
  setScanning(false);
  renderGroupsAndStats();
};

const exportCsv = () => {
  const rows = state.allBookmarks.map((bookmark) => ({
    title: bookmark.title,
    url: bookmark.url,
    path: bookmark.path,
    status: state.results.get(bookmark.id) || "unknown",
    duplicate: state.duplicates.get(bookmark.id)?.message || "",
    whitelisted: isWhitelisted(bookmark.url) ? "yes" : ""
  }));
  const header = ["title", "url", "path", "status", "duplicate", "whitelisted"];
  const csv = [header.join(",")]
    .concat(
      rows.map((row) =>
        header
          .map((key) =>
            `"${String(row[key] ?? "").replace(/"/g, '""')}"`
          )
          .join(",")
      )
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bookmark-cleaner-${Date.now()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const exportJson = () => {
  const data = state.allBookmarks.map((bookmark) => ({
    id: bookmark.id,
    title: bookmark.title,
    url: bookmark.url,
    path: bookmark.path,
    status: state.results.get(bookmark.id) || "unknown",
    duplicate: state.duplicates.get(bookmark.id)?.message || "",
    whitelisted: isWhitelisted(bookmark.url)
  }));
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8;"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bookmark-cleaner-${Date.now()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const retryBroken = async () => {
  const timeoutMs = Number(ui.timeoutInput.value) || DEFAULTS.requestTimeoutMs;
  const concurrency = Number(ui.concurrencyInput.value) || DEFAULTS.concurrentChecks;
  const broken = state.allBookmarks.filter(
    (bookmark) => state.results.get(bookmark.id) === "broken"
  );
  if (!broken.length) return;
  updateStatus("重试中...", `正在重试 ${broken.length} 条失效链接`);
  setScanning(true);
  await runPool(broken, async (bookmark) => {
    if (state.cancelled) return null;
    const result = await checkUrlAccurate(bookmark.url, timeoutMs);
    state.results.set(bookmark.id, result);
    return result;
  }, concurrency);
  setScanning(false);
  updateStatus("重试完成", "已更新失效链接状态");
  renderGroupsAndStats();
};

ui.scanBtn.addEventListener("click", scanBookmarks);
ui.stopBtn.addEventListener("click", () => {
  state.cancelled = true;
});
ui.retryBtn.addEventListener("click", retryBroken);
ui.exportCsvBtn.addEventListener("click", exportCsv);
ui.exportJsonBtn.addEventListener("click", exportJson);
ui.filterSelect.addEventListener("change", renderList);

const initSettings = async () => {
  const settings = await chrome.storage.local.get([
    ...Object.keys(DEFAULTS),
    "validWhitelist"
  ]);
  const merged = { ...DEFAULTS, ...settings };
  ui.autoRemoveToggle.checked = Boolean(
    merged.autoRemoveSameFolderDuplicates
  );
  ui.concurrencyInput.value = merged.concurrentChecks;
  ui.timeoutInput.value = merged.requestTimeoutMs;
  state.whitelist = new Set(settings.validWhitelist || []);
  renderWhitelist();

  ui.autoRemoveToggle.addEventListener("change", (event) => {
    chrome.storage.local.set({
      autoRemoveSameFolderDuplicates: event.target.checked
    });
  });
  ui.concurrencyInput.addEventListener("change", (event) => {
    chrome.storage.local.set({
      concurrentChecks: Number(event.target.value) || DEFAULTS.concurrentChecks
    });
  });
  ui.timeoutInput.addEventListener("change", (event) => {
    chrome.storage.local.set({
      requestTimeoutMs: Number(event.target.value) || DEFAULTS.requestTimeoutMs
    });
  });
};

const toggleWhitelistPanel = (open) => {
  ui.whitelistPanel.classList.toggle("active", open);
};

ui.whitelistBtn.addEventListener("click", () => {
  toggleWhitelistPanel(!ui.whitelistPanel.classList.contains("active"));
  renderWhitelist();
});

ui.whitelistClose.addEventListener("click", () => {
  toggleWhitelistPanel(false);
});

ui.whitelistAdd.addEventListener("click", async () => {
  const value = ui.whitelistInput.value.trim();
  const normalized = normalizeUrl(value);
  if (!normalized) return;
  state.whitelist.add(normalized);
  ui.whitelistInput.value = "";
  await saveWhitelist();
  applyWhitelistToResults();
  renderWhitelist();
  renderGroupsAndStats();
});

ui.whitelistImport.addEventListener("click", async () => {
  const file = ui.whitelistFile.files[0];
  if (!file) return;
  const text = await file.text();
  let data = [];
  try {
    data = JSON.parse(text);
  } catch (error) {
    return;
  }
  if (!Array.isArray(data)) return;
  data
    .map((entry) => (typeof entry === "string" ? entry : entry.url))
    .filter(Boolean)
    .map((entry) => normalizeUrl(entry))
    .filter(Boolean)
    .forEach((entry) => state.whitelist.add(entry));
  await saveWhitelist();
  renderWhitelist();
  renderGroupsAndStats();
});

ui.whitelistExport.addEventListener("click", () => {
  const data = Array.from(state.whitelist).sort((a, b) => a.localeCompare(b));
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8;"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `bookmark-cleaner-whitelist-${Date.now()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

ui.whitelistRemove.addEventListener("click", async () => {
  const checked = ui.whitelistList.querySelectorAll(
    "input[type='checkbox']:checked"
  );
  if (!checked.length) return;
  checked.forEach((item) => state.whitelist.delete(item.value));
  await saveWhitelist();
  renderWhitelist();
  renderGroupsAndStats();
});

ui.whitelistClear.addEventListener("click", async () => {
  state.whitelist.clear();
  await saveWhitelist();
  renderWhitelist();
  renderGroupsAndStats();
});

initSettings();
renderGroupsAndStats();
