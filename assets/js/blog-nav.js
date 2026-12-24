(function () {
  const root = document.body.getAttribute("data-root") || "./";
  const catalog = window.TECH_NOTE_CATALOG || [];
  const assignments = window.TECH_NOTE_ASSIGNMENTS || [];
  const searchInput = document.getElementById("blog-search");
  const treeBox = document.getElementById("page-tree");
  const listBox = document.getElementById("blog-list");
  const homeBox = document.getElementById("home-list");
  const currentPath = location.pathname.replace(/\\/g, "/");

  const pages = [
    { title: "홈", href: "index.html", text: "홈 기술 기록과 프로토타입" },
    { title: "전체 글", href: "blog/index.html", text: "블로그 전체 글 목록" },
    { title: "POC 목록", href: "poc/index.html", text: "POC 목록 프로토타입" },
    { title: "과제 논의", href: "assignments/index.html", text: "Mattermost 과제별 논의 정리" },
  ];

  function resolve(href) {
    return root + href;
  }

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/#/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function haystack(item) {
    return normalize(
      [item.title, item.excerpt, item.category, item.type, (item.keywords || []).join(" "), item.body].join(" ")
    );
  }

  function matchesText(text, query) {
    const q = normalize(query);
    if (!q) return true;
    const source = normalize(text);
    if (source.includes(q)) return true;
    return q.split(" ").every((token) => !token || source.includes(token));
  }

  function matchesItem(item, query) {
    return matchesText(haystack(item), query);
  }

  function pagePath(path) {
    return path.replace(/\\/g, "/").replace(/\/index\.html$/, "/");
  }

  function isCurrent(href) {
    const target = new URL(resolve(href), location.href);
    return pagePath(currentPath) === pagePath(target.pathname);
  }

  function grouped(type, query) {
    return catalog
      .filter((item) => (!type || item.type === type) && matchesItem(item, query))
      .reduce((acc, item) => {
        acc[item.category] = acc[item.category] || [];
        acc[item.category].push(item);
        return acc;
      }, {});
  }

  function pageLink(href, title, extraClass) {
    const current = isCurrent(href) ? "is-active" : "";
    return `<a class="tree-link ${extraClass || ""} ${current}" href="${resolve(href)}">${title}</a>`;
  }

  function renderTree(query) {
    if (!treeBox) return;
    const q = (query || "").trim();
    const posts = grouped("글", q);
    const pocs = catalog.filter((item) => item.type === "POC" && matchesItem(item, q));
    const matchedAssignments = assignments.filter((item) =>
      matchesText([item.title, item.excerpt, item.body].join(" "), q)
    );
    const showHome = matchesText(pages[0].title + " " + pages[0].text, q);
    const showBlogIndex = !q || matchesText(pages[1].title + " " + pages[1].text, q);
    const showPocIndex = !q || matchesText(pages[2].title + " " + pages[2].text, q);
    const showAssignmentIndex = !q || matchesText(pages[3].title + " " + pages[3].text, q);
    const hasPosts = Object.keys(posts).length > 0;
    const hasAny = showHome || showBlogIndex || showPocIndex || showAssignmentIndex || hasPosts || pocs.length > 0 || matchedAssignments.length > 0;

    if (!hasAny) {
      treeBox.innerHTML = `<p class="muted search-empty">일치하는 페이지가 없습니다.</p>`;
      return;
    }

    treeBox.innerHTML = `
      ${showHome ? pageLink("index.html", "홈", "tree-top") : ""}
      ${
        showBlogIndex || hasPosts
          ? `<div class="tree-section">
              <div class="tree-label">블로그</div>
              ${showBlogIndex ? pageLink("blog/index.html", "전체 글", "tree-top") : ""}
              ${Object.keys(posts)
                .map(
                  (category) => `
                    <details class="tree-group" open>
                      <summary>${category}</summary>
                      <ul>
                        ${posts[category]
                          .map((item) => `<li>${pageLink(item.href, item.title)}</li>`)
                          .join("")}
                      </ul>
                    </details>
                  `
                )
                .join("")}
            </div>`
          : ""
      }
      ${
        showAssignmentIndex || matchedAssignments.length
          ? `<div class="tree-section">
              <div class="tree-label">과제</div>
              ${showAssignmentIndex ? pageLink("assignments/index.html", "과제 논의", "tree-top") : ""}
              <ul class="tree-plain">
                ${matchedAssignments.map((item) => `<li>${pageLink(item.href, item.title)}</li>`).join("")}
              </ul>
            </div>`
          : ""
      }
      ${
        showPocIndex || pocs.length
          ? `<div class="tree-section">
              <div class="tree-label">POC</div>
              ${showPocIndex ? pageLink("poc/index.html", "POC 목록", "tree-top") : ""}
              <ul class="tree-plain">
                ${pocs.map((item) => `<li>${pageLink(item.href, item.title)}</li>`).join("")}
              </ul>
            </div>`
          : ""
      }
    `;
  }

  function renderList(query) {
    if (!listBox) return;
    const params = new URLSearchParams(location.search);
    const category = params.get("category");
    const q = (query || params.get("q") || "").trim();
    const items = catalog.filter(
      (item) => (!category || item.category === category) && matchesItem(item, q)
    );

    listBox.innerHTML = items.length
      ? items
          .map(
            (item) => `
          <article class="card">
            <span class="badge ${item.type === "글" ? "test" : ""}">${item.type}</span>
            <div class="meta">${item.date} · ${item.category}</div>
            <h2><a href="${resolve(item.href)}">${item.title}</a></h2>
            <p>${item.excerpt}</p>
            <a href="${resolve(item.href)}">${item.type === "POC" ? "POC 열기" : "읽어보기"}</a>
          </article>
        `
          )
          .join("")
      : `<p class="muted">일치하는 글이나 POC가 없습니다.</p>`;
  }

  function renderHome() {
    if (!homeBox) return;
    homeBox.innerHTML = catalog
      .slice(0, 4)
      .map(
        (item) => `
          <article class="card">
            <span class="badge ${item.type === "글" ? "test" : ""}">${item.type}</span>
            <div class="meta">${item.date} · ${item.category}</div>
            <h2><a href="${resolve(item.href)}">${item.title}</a></h2>
            <p>${item.excerpt}</p>
            <a class="btn ${item.type === "POC" ? "secondary" : ""}" href="${resolve(item.href)}">${item.type === "POC" ? "POC 열기" : "글 읽기"}</a>
          </article>
        `
      )
      .join("");
  }

  function applySearch(query) {
    renderTree(query);
    renderList(query);
  }

  renderHome();
  applySearch(searchInput ? searchInput.value : "");

  if (searchInput) {
    const initial = new URLSearchParams(location.search).get("q") || "";
    if (initial) searchInput.value = initial.replace(/^#/, "");
    applySearch(searchInput.value);
    searchInput.addEventListener("input", () => applySearch(searchInput.value));
  }
})();
