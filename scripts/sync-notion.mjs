import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NOTION_VERSION = "2022-06-28";
const TOKEN = process.env.NOTION_TOKEN || "";

function notionId(value) {
  return String(value || "").replace(/-/g, "").trim();
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function plainText(rich = []) {
  return rich.map((item) => item.plain_text || "").join("");
}

function richHtml(rich = []) {
  return rich
    .map((item) => {
      let text = escapeHtml(item.plain_text || "");
      const ann = item.annotations || {};
      if (ann.code) text = `<code>${text}</code>`;
      if (ann.bold) text = `<strong>${text}</strong>`;
      if (ann.italic) text = `<em>${text}</em>`;
      if (ann.strikethrough) text = `<s>${text}</s>`;
      if (ann.underline) text = `<u>${text}</u>`;
      if (item.href) text = `<a href="${escapeHtml(item.href)}">${text}</a>`;
      return text;
    })
    .join("");
}

async function notionResponse(pathname, options = {}) {
  return fetch(`https://api.notion.com/v1${pathname}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
}

async function notion(pathname, options = {}) {
  const response = await notionResponse(pathname, options);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Notion API ${response.status}: ${detail}`);
  }
  return response.json();
}

async function notionOrNull(pathname, options = {}) {
  const response = await notionResponse(pathname, options);
  if (response.status === 404) return null;
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Notion API ${response.status}: ${detail}`);
  }
  return response.json();
}

async function listChildren(blockId) {
  const items = [];
  let cursor = "";
  do {
    const query = new URLSearchParams({ page_size: "100" });
    if (cursor) query.set("start_cursor", cursor);
    const data = await notion(`/blocks/${blockId}/children?${query}`);
    items.push(...(data.results || []));
    cursor = data.has_more ? data.next_cursor : "";
  } while (cursor);
  return items;
}

function propValue(properties, name) {
  const prop = properties?.[name];
  if (!prop) return "";
  if (prop.type === "title") return plainText(prop.title);
  if (prop.type === "rich_text") return plainText(prop.rich_text);
  if (prop.type === "select") return prop.select?.name || "";
  if (prop.type === "status") return prop.status?.name || "";
  if (prop.type === "multi_select") return (prop.multi_select || []).map((item) => item.name).join(" ");
  if (prop.type === "date") return prop.date?.start || "";
  if (prop.type === "checkbox") return prop.checkbox ? "true" : "";
  return "";
}

function pageTitle(page) {
  const properties = page.properties || {};
  const titleProp = Object.values(properties).find((prop) => prop.type === "title");
  return plainText(titleProp?.title) || page.child_page?.title || "제목 없음";
}

async function downloadImage(url, dest) {
  const response = await fetch(url);
  if (!response.ok) return "";
  const buffer = Buffer.from(await response.arrayBuffer());
  await writeFile(dest, buffer);
  return dest;
}

export async function blocksToHtml(blocks, pageId, imageIndex) {
  const parts = [];
  let listType = "";

  const closeList = () => {
    if (listType) {
      parts.push(listType === "ol" ? "</ol>" : "</ul>");
      listType = "";
    }
  };

  for (const block of blocks) {
    const type = block.type;
    const data = block[type] || {};

    if (type === "bulleted_list_item" || type === "numbered_list_item" || type === "to_do") {
      const nextType = type === "numbered_list_item" ? "ol" : "ul";
      if (listType !== nextType) {
        closeList();
        parts.push(nextType === "ol" ? "<ol>" : "<ul>");
        listType = nextType;
      }
      const checked = type === "to_do" ? (data.checked ? "☑ " : "☐ ") : "";
      parts.push(`<li>${checked}${richHtml(data.rich_text)}</li>`);
      continue;
    }

    closeList();

    if (type === "paragraph") {
      const html = richHtml(data.rich_text);
      if (html) parts.push(`<p>${html}</p>`);
    } else if (type === "heading_1") {
      parts.push(`<h2>${richHtml(data.rich_text)}</h2>`);
    } else if (type === "heading_2") {
      parts.push(`<h2>${richHtml(data.rich_text)}</h2>`);
    } else if (type === "heading_3") {
      parts.push(`<h3>${richHtml(data.rich_text)}</h3>`);
    } else if (type === "quote") {
      parts.push(`<blockquote>${richHtml(data.rich_text)}</blockquote>`);
    } else if (type === "callout") {
      parts.push(`<p class="note">${richHtml(data.rich_text)}</p>`);
    } else if (type === "code") {
      parts.push(`<pre><code>${escapeHtml(plainText(data.rich_text))}</code></pre>`);
    } else if (type === "divider") {
      parts.push("<hr />");
    } else if (type === "image") {
      const src = data.type === "external" ? data.external?.url : data.file?.url;
      if (src) {
        imageIndex.count += 1;
        const ext = path.extname(new URL(src).pathname) || ".png";
        const fileName = `${pageId}-${imageIndex.count}${ext.split("?")[0]}`;
        const dest = path.join(ROOT, "assets", "img", "notion", fileName);
        await mkdir(path.dirname(dest), { recursive: true });
        const saved = await downloadImage(src, dest);
        if (saved) {
          parts.push(`<p><img src="../../assets/img/notion/${fileName}" alt="${escapeHtml(plainText(data.caption) || "노션 이미지")}" /></p>`);
        }
      }
    } else if (type === "bookmark" || type === "embed" || type === "link_preview") {
      const url = data.url || "";
      if (url) parts.push(`<p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`);
    } else if (type === "table") {
      const rows = block.has_children ? await listChildren(block.id) : [];
      const body = rows
        .map((row, index) => {
          const cells = (row.table_row?.cells || [])
            .map((cell) => `<${index === 0 && data.has_column_header ? "th" : "td"}>${richHtml(cell)}</${index === 0 && data.has_column_header ? "th" : "td"}>`)
            .join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      parts.push(`<table>${body}</table>`);
    }

    if (block.has_children && type !== "table" && type !== "child_page" && type !== "child_database") {
      const nested = await listChildren(block.id);
      parts.push(await blocksToHtml(nested, pageId, imageIndex));
    }
  }

  closeList();
  return parts.join("\n");
}

export function postHtml(post) {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <title>${escapeHtml(post.title)} · Penbell Tech Note</title>
  <script>
    (function () {
      var saved = localStorage.getItem("penbell-tech-note-theme");
      var theme = saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      document.documentElement.setAttribute("data-theme", theme);
      var sidebar = localStorage.getItem("penbell-tech-note-sidebar");
      document.documentElement.setAttribute("data-sidebar", sidebar === "closed" ? "closed" : "open");
    })();
  </script>
  <link rel="stylesheet" href="../../assets/css/site.css?v=20261224c" />
</head>
<body data-root="../../">
  <div class="app-frame">
    <aside class="app-side" id="app-side">
      <div class="side-top">
        <a class="side-brand" href="../../index.html">
          <strong>Penbell Tech Note</strong>
          <span>기술 기록과 프로토타입</span>
        </a>
        <button class="sidebar-toggle" type="button" data-sidebar-toggle="close" aria-controls="app-side">접기</button>
      </div>
      <label class="side-search">
        <span>검색</span>
        <input id="blog-search" type="search" placeholder="페이지, 문서 내용 검색" autocomplete="off" />
      </label>
      <nav id="page-tree" aria-label="페이지 목록"></nav>
    </aside>

    <div class="app-main">
      <button class="sidebar-reopen" type="button" data-sidebar-toggle="open" aria-controls="app-side" hidden>메뉴 열기</button>
      <header class="site-header">
        <div class="wrap">
          <a class="brand" href="../../index.html">
            <strong>Penbell Tech Note</strong>
            <span>기술 기록과 프로토타입</span>
          </a>
          <div class="header-actions">
            <nav>
              <a href="../../index.html">홈</a>
              <a href="../index.html" aria-current="page">블로그</a>
              <a href="../../assignments/index.html">과제</a>
              <a href="../../poc/index.html">POC</a>
            </nav>
            <button class="theme-toggle" type="button" data-theme-toggle>다크 모드</button>
          </div>
        </div>
      </header>

      <main class="wrap blog-main">
        <article class="post">
          <span class="badge">Notion</span>
          <p class="meta">${escapeHtml(post.date)} · ${escapeHtml(post.category)}</p>
          <h1>${escapeHtml(post.title)}</h1>
          ${post.html}
        </article>
      </main>

      <footer class="site-footer">
        <p class="footer-motto">우주만큼 바다만큼 모래만큼</p>
      </footer>
    </div>
  </div>
  <script src="../../assets/js/site.js?v=20261224c"></script>
  <script src="../../assets/js/catalog.js?v=20261224c"></script>
  <script src="../../assets/js/assignments-data.js?v=20261224c"></script>
  <script src="../../assets/js/blog-nav.js?v=20261224c"></script>
</body>
</html>
`;
}

function catalogJs(items) {
  return `window.TECH_NOTE_CATALOG = ${JSON.stringify(items, null, 2)};\n`;
}

async function loadConfig() {
  return JSON.parse(await readFile(path.join(ROOT, "notion-sync.json"), "utf8"));
}

async function loadStaticCatalog(includeSamples) {
  const items = JSON.parse(await readFile(path.join(ROOT, "data", "static-catalog.json"), "utf8"));
  return includeSamples ? items : items.filter((item) => item.type === "POC");
}

async function collectDatabasePages(databaseId, config) {
  const pages = [];
  let cursor = "";
  do {
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    const data = await notion(`/databases/${databaseId}/query`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    pages.push(...(data.results || []));
    cursor = data.has_more ? data.next_cursor : "";
  } while (cursor);

  return pages.filter((page) => {
    const status = propValue(page.properties, config.publishProperty);
    return !status || status === config.publishValue;
  });
}

async function collectChildPages(pageId, config) {
  const children = await listChildren(pageId);
  const pages = [];
  for (const child of children) {
    if (child.type === "child_page") {
      pages.push(await notion(`/pages/${child.id}`));
    }
    if (child.type === "child_database") {
      pages.push(...(await collectDatabasePages(child.id, config)));
    }
  }
  return pages;
}

async function searchAccessible() {
  const items = [];
  let cursor = "";
  do {
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    const data = await notion("/search", {
      method: "POST",
      body: JSON.stringify(body),
    });
    items.push(...(data.results || []));
    cursor = data.has_more ? data.next_cursor : "";
  } while (cursor);
  return items;
}

async function loadSourcePages(pageId, databaseId, config) {
  const ids = [...new Set([databaseId, pageId].filter(Boolean))];
  for (const id of ids) {
    const database = await notionOrNull(`/databases/${id}`);
    if (database) return collectDatabasePages(id, config);
    const page = await notionOrNull(`/pages/${id}`);
    if (page) return collectChildPages(id, config);
  }

  const accessible = await searchAccessible();
  const databases = accessible.filter((item) => item.object === "database");
  if (databases.length) {
    const pages = [];
    for (const database of databases) {
      pages.push(...(await collectDatabasePages(database.id, config)));
    }
    return pages;
  }

  const pages = accessible.filter((item) => item.object === "page");
  if (pages.length) return pages;

  throw new Error(
    "노션 통합 penbell이 이 페이지를 볼 수 없습니다. 노션에서 해당 페이지를 열고 연결 메뉴로 penbell 통합을 추가한 뒤 다시 실행하세요."
  );
}

async function sync() {
  const config = await loadConfig();
  const pageId = notionId(process.env.NOTION_PAGE_ID || config.pageId);
  const databaseId = notionId(process.env.NOTION_DATABASE_ID || config.databaseId);

  if (!TOKEN || (!pageId && !databaseId)) {
    console.log("노션 토큰 또는 페이지/데이터베이스 ID가 없어 동기화를 건너뜁니다.");
    return;
  }

  const sourcePages = await loadSourcePages(pageId, databaseId, config);

  const postsDir = path.join(ROOT, "blog", "posts");
  await mkdir(postsDir, { recursive: true });
  const existing = (await readdir(postsDir)).filter((name) => name.startsWith("notion-") && name.endsWith(".html"));
  const keep = new Set();
  const notionItems = [];

  for (const page of sourcePages) {
    const id = notionId(page.id);
    const title = pageTitle(page);
    const category =
      propValue(page.properties, config.categoryProperty) ||
      propValue(page.properties, "태그") ||
      "노트";
    const excerpt = propValue(page.properties, config.excerptProperty);
    const date = (propValue(page.properties, "날짜") || page.last_edited_time || "").slice(0, 10);
    const blocks = await listChildren(page.id);
    const html = await blocksToHtml(blocks, id, { count: 0 });
    const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const fileName = `notion-${id}.html`;
    const href = `blog/posts/${fileName}`;
    keep.add(fileName);

    await writeFile(
      path.join(postsDir, fileName),
      postHtml({ title, category, date, html }),
      "utf8"
    );

    notionItems.push({
      id: `notion-${id}`,
      type: "글",
      title,
      excerpt: excerpt || text.slice(0, 90),
      category,
      keywords: [category, "노션"],
      body: text.slice(0, 1200),
      href,
      date,
    });
  }

  for (const name of existing) {
    if (!keep.has(name)) await rm(path.join(postsDir, name));
  }

  const staticItems = await loadStaticCatalog(config.includeSamples !== false);
  const catalog = [...notionItems, ...staticItems].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  await writeFile(path.join(ROOT, "assets", "js", "catalog.js"), catalogJs(catalog), "utf8");
  console.log(`노션 글 ${notionItems.length}개를 동기화했습니다.`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  sync().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
