import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = process.env.MATTERMOST_TOKEN || "";
const CACHE = "20261224c";

const RULES = [
  { id: "growth-engine", title: "중기부 성장엔진·코아시스템 MES", keys: ["성장엔진", "5극3특", "코아시스템", "KSIC", "MES-AI", "MES고도화"] },
  { id: "nipa-ai-agent", title: "2026 NIPA AI Agent 융합확산", keys: ["NIPA", "AI Agent융합", "AI Agent"] },
  { id: "iitp-agentic", title: "IITP 에이전틱 AI", keys: ["IITP", "에이전틱", "능동행동"] },
  { id: "iitp-ai-ready", title: "2027 IITP 데이터분과 AI Ready", keys: ["AI Ready", "데이터분과"] },
  { id: "keit-implicit", title: "KEIT 제조 암묵지 AI", keys: ["암묵지"] },
  { id: "keit-ship", title: "KEIT 조선·선박 과제", keys: ["조선", "선박"] },
  { id: "keit-machine", title: "KEIT 기계장비", keys: ["기계장비", "와이어링", "AI보안"] },
  { id: "keit-knowledge", title: "KEIT 지식서비스", keys: ["지식서비스", "에듀테크", "기업의사결정"] },
  { id: "tipa-multi-agent", title: "TIPA 중소제조 Multi AI Agent", keys: ["TIPA", "Multi AI Agent"] },
  { id: "k-museum", title: "문체부 K-뮤지엄", keys: ["K-뮤지엄", "K뮤지엄", "문체부"] },
  { id: "kocca", title: "콘진원 공고 검토", keys: ["콘진원", "kocca"] },
  { id: "mss-hazard", title: "중기부 위험·유해공정 실증", keys: ["위험·유해", "유해공정"] },
  { id: "ai-factory", title: "풀스택 AI팩토리·제조 AI", keys: ["AI팩토리", "파운데이션 모델", "산업 AI"] },
  { id: "mobigen", title: "모비젠 협력 과제", keys: ["모비젠"] },
  { id: "rfp-catalog", title: "공고·RFP 정리", keys: ["RFP", "공고", "카탈로그", "사전공시"] },
];

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

async function loadConfig() {
  return JSON.parse(await readFile(path.join(ROOT, "mattermost-sync.json"), "utf8"));
}

async function mm(baseUrl, pathname, options = {}) {
  const response = await fetch(`${baseUrl}/api/v4${pathname}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Mattermost API ${response.status} ${pathname}: ${detail}`);
  }
  return response.json();
}

async function findChannel(baseUrl, teamId, config) {
  if (config.channelId) {
    return mm(baseUrl, `/channels/${config.channelId}`);
  }
  const channels = await mm(baseUrl, `/teams/${teamId}/channels/search`, {
    method: "POST",
    body: JSON.stringify({ term: config.channelDisplayName }),
  });
  const channel = (channels || []).find((item) => item.display_name === config.channelDisplayName);
  if (!channel) throw new Error("채널을 찾지 못했습니다.");
  return channel;
}

async function listChannelPosts(baseUrl, channelId) {
  const posts = [];
  for (let page = 0; page < 50; page += 1) {
    const data = await mm(baseUrl, `/channels/${channelId}/posts?page=${page}&per_page=200`);
    const ids = data.order || [];
    for (const id of ids) {
      const post = data.posts[id];
      if (post && !post.delete_at) posts.push(post);
    }
    if (ids.length < 200) break;
  }
  return posts;
}

async function loadUsers(baseUrl, userIds) {
  const unique = [...new Set(userIds.filter(Boolean))];
  const users = {};
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const list = await mm(baseUrl, "/users/ids", {
      method: "POST",
      body: JSON.stringify(chunk),
    });
    for (const user of list) {
      users[user.id] = user.first_name || user.nickname || user.username;
    }
  }
  return users;
}

function matchRule(text) {
  const source = String(text || "");
  let best = null;
  let score = 0;
  for (const rule of RULES) {
    const hits = rule.keys.reduce((sum, key) => sum + (source.includes(key) ? 1 : 0), 0);
    if (hits > score) {
      best = rule;
      score = hits;
    }
  }
  return best;
}

function groupPosts(posts) {
  const byId = new Map(posts.map((post) => [post.id, post]));
  const roots = posts
    .filter((post) => !post.root_id)
    .sort((a, b) => a.create_at - b.create_at);
  const assigned = new Map();
  let current = null;
  let currentAt = 0;

  for (const root of roots) {
    const thread = posts
      .filter((post) => post.id === root.id || post.root_id === root.id)
      .sort((a, b) => a.create_at - b.create_at);
    const text = thread.map((post) => post.message || "").join("\n");
    const matched = matchRule(text);
    if (matched) {
      current = matched;
      currentAt = root.create_at;
      assigned.set(root.id, matched);
      continue;
    }
    if (current && root.create_at - currentAt <= 8 * 60 * 60 * 1000) {
      assigned.set(root.id, current);
      currentAt = root.create_at;
      continue;
    }
    assigned.set(root.id, { id: "general", title: "공통 검토·기타 논의" });
  }

  const groups = new Map();
  for (const post of posts) {
    const rootId = post.root_id || post.id;
    const rule = assigned.get(rootId) || { id: "general", title: "공통 검토·기타 논의" };
    if (!groups.has(rule.id)) {
      groups.set(rule.id, { id: rule.id, title: rule.title, posts: [] });
    }
    groups.get(rule.id).posts.push(post);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      posts: group.posts.sort((a, b) => a.create_at - b.create_at),
    }))
    .sort((a, b) => {
      const aTime = a.posts.at(-1)?.create_at || 0;
      const bTime = b.posts.at(-1)?.create_at || 0;
      return bTime - aTime;
    });
}

function summarize(group, users) {
  const texts = group.posts.map((post) => cleanText(post.message)).filter(Boolean);
  const people = [...new Set(group.posts.map((post) => users[post.user_id] || "알 수 없음"))];
  const links = [...new Set(texts.flatMap((text) => text.match(/https?:\/\/[^\s)]+/g) || []))].slice(0, 8);
  const highlights = texts.filter((text) => text.length >= 24).slice(-6);
  return {
    people,
    links,
    highlights,
    excerpt: highlights[0] || texts[0] || "논의 내용이 아직 짧습니다.",
    start: slugDate(group.posts[0].create_at),
    end: slugDate(group.posts.at(-1).create_at),
  };
}

function pageShell({ title, root, current, body }) {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <title>${escapeHtml(title)} · Penbell Tech Note</title>
  <script>
    (function () {
      var saved = localStorage.getItem("penbell-tech-note-theme");
      var theme = saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
      document.documentElement.setAttribute("data-theme", theme);
      var sidebar = localStorage.getItem("penbell-tech-note-sidebar");
      document.documentElement.setAttribute("data-sidebar", sidebar === "closed" ? "closed" : "open");
    })();
  </script>
  <link rel="stylesheet" href="${root}assets/css/site.css?v=${CACHE}" />
</head>
<body data-root="${root}">
  <div class="app-frame">
    <aside class="app-side" id="app-side">
      <div class="side-top">
        <a class="side-brand" href="${root}index.html">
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
          <a class="brand" href="${root}index.html">
            <strong>Penbell Tech Note</strong>
            <span>기술 기록과 프로토타입</span>
          </a>
          <div class="header-actions">
            <nav>
              <a href="${root}index.html">홈</a>
              <a href="${root}blog/index.html">블로그</a>
              <a href="${root}assignments/index.html"${current === "assignments" ? ' aria-current="page"' : ""}>과제</a>
              <a href="${root}poc/index.html">POC</a>
            </nav>
            <button class="theme-toggle" type="button" data-theme-toggle>다크 모드</button>
          </div>
        </div>
      </header>
      ${body}
      <footer class="site-footer">
        <p class="footer-motto">우주만큼 바다만큼 모래만큼</p>
      </footer>
    </div>
  </div>
  <script src="${root}assets/js/site.js?v=${CACHE}"></script>
  <script src="${root}assets/js/catalog.js?v=${CACHE}"></script>
  <script src="${root}assets/js/assignments-data.js?v=${CACHE}"></script>
  <script src="${root}assets/js/blog-nav.js?v=${CACHE}"></script>
</body>
</html>
`;
}

function indexHtml(groups) {
  const cards = groups
    .map((group) => {
      const summary = group.summary;
      return `<article class="card">
        <span class="badge">과제</span>
        <div class="meta">${summary.start} ~ ${summary.end} · 글 ${group.posts.length}개</div>
        <h2><a href="./${group.id}.html">${escapeHtml(group.title)}</a></h2>
        <p>${escapeHtml(summary.excerpt)}</p>
        <a href="./${group.id}.html">논의 보기</a>
      </article>`;
    })
    .join("\n");

  return pageShell({
    title: "과제 논의 정리",
    root: "../",
    current: "assignments",
    body: `<main class="wrap">
      <section class="page-head">
        <span class="kicker">Mattermost</span>
        <h1>과제별 논의 정리</h1>
        <p class="lead">(과제) 신규 과제 검토 채널 글을 과제 단위로 모아 정리합니다.</p>
      </section>
      <section class="grid">${cards}</section>
    </main>`,
  });
}

function detailHtml(group, users) {
  const summary = group.summary;
  const items = group.posts
    .map((post) => {
      const files = (post.metadata?.files || []).map((file) => file.name).filter(Boolean);
      const reply = post.root_id ? " reply" : "";
      return `<article class="thread-item${reply}">
        <div class="meta">${escapeHtml(slugDate(post.create_at))} · ${escapeHtml(users[post.user_id] || "알 수 없음")}${post.root_id ? " · 답글" : ""}</div>
        <p>${escapeHtml(post.message || (files.length ? "(첨부 파일)" : "(내용 없음)")).replace(/\n/g, "<br />")}</p>
        ${files.length ? `<p class="muted">첨부: ${escapeHtml(files.join(", "))}</p>` : ""}
      </article>`;
    })
    .join("\n");

  return pageShell({
    title: group.title,
    root: "../",
    current: "assignments",
    body: `<main class="wrap blog-main">
      <article class="post">
        <span class="badge">과제</span>
        <p class="meta">${summary.start} ~ ${summary.end} · ${escapeHtml(summary.people.join(", "))}</p>
        <h1>${escapeHtml(group.title)}</h1>
        <h2>논의 요약</h2>
        <ul>${summary.highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        ${summary.links.length ? `<h2>공유된 링크</h2><ul>${summary.links.map((link) => `<li><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></li>`).join("")}</ul>` : ""}
        <h2>대화 기록</h2>
        <div class="thread-list">${items}</div>
      </article>
    </main>`,
  });
}

async function writeOutputs(groups, users) {
  const dir = path.join(ROOT, "assignments");
  await mkdir(dir, { recursive: true });
  const keep = new Set(["index.html"]);
  const catalog = [];
  for (const group of groups) {
    group.summary = summarize(group, users);
  }
  await writeFile(path.join(dir, "index.html"), indexHtml(groups), "utf8");

  for (const group of groups) {
    const fileName = `${group.id}.html`;
    keep.add(fileName);
    await writeFile(path.join(dir, fileName), detailHtml(group, users), "utf8");
    catalog.push({
      id: group.id,
      title: group.title,
      href: `assignments/${fileName}`,
      excerpt: group.summary.excerpt,
      date: group.summary.end,
      count: group.posts.length,
      body: group.posts.map((post) => cleanText(post.message)).join(" ").slice(0, 1200),
    });
  }

  for (const name of await readdir(dir)) {
    if (name.endsWith(".html") && !keep.has(name)) {
      await rm(path.join(dir, name));
    }
  }

  await writeFile(
    path.join(ROOT, "assets", "js", "assignments-data.js"),
    `window.TECH_NOTE_ASSIGNMENTS = ${JSON.stringify(catalog, null, 2)};\n`,
    "utf8"
  );
}

async function sync() {
  if (!TOKEN) {
    console.log("Mattermost 토큰이 없어 동기화를 건너뜁니다.");
    return;
  }
  const config = await loadConfig();
  const me = await mm(config.baseUrl, "/users/me");
  const teams = await mm(config.baseUrl, "/users/me/teams");
  const team = teams.find((item) => item.name === config.teamName) || teams[0];
  if (!team) throw new Error("Mattermost 팀을 찾지 못했습니다.");
  const channel = await findChannel(config.baseUrl, team.id, config);
  const posts = await listChannelPosts(config.baseUrl, channel.id);
  const users = await loadUsers(config.baseUrl, posts.map((post) => post.user_id));
  const groups = groupPosts(posts);
  await writeOutputs(groups, users);
  console.log(`Mattermost 글 ${posts.length}개를 과제 ${groups.length}개로 정리했습니다. (${me.username})`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  sync().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
