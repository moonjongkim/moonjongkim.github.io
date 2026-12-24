import { blocksToHtml, postHtml } from "./sync-notion.mjs";

const blocks = [
  { type: "heading_2", heading_2: { rich_text: [{ plain_text: "목표", annotations: {} }] } },
  { type: "paragraph", paragraph: { rich_text: [{ plain_text: "노션에서 작성한 글이 블로그로 옮겨집니다.", annotations: {} }] } },
  { type: "bulleted_list_item", bulleted_list_item: { rich_text: [{ plain_text: "목록 항목", annotations: { bold: true } }] } },
  { type: "code", code: { rich_text: [{ plain_text: "console.log('sync')" }] } },
];

const html = await blocksToHtml(blocks, "test", { count: 0 });
if (!html.includes("<h2>목표</h2>") || !html.includes("<strong>목록 항목</strong>") || !html.includes("console.log")) {
  throw new Error("노션 블록 변환 결과가 기대와 다릅니다.");
}

const page = postHtml({
  title: "노션 동기화 테스트",
  category: "노트",
  date: "2026-12-24",
  html,
});
if (!page.includes("노션 동기화 테스트") || !page.includes("noindex")) {
  throw new Error("생성된 글 HTML이 기대와 다릅니다.");
}

console.log("notion html conversion ok");
