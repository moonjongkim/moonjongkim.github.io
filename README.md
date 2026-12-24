# Penbell Tech Note

GitHub Pages로 운영하는 기술 블로그와 팀 POC 공간입니다.

- 공개 주소: https://moonjongkim.github.io
- 저장소: https://github.com/moonjongkim/moonjongkim.github.io
- 검색 노출: `robots.txt`와 각 페이지의 `noindex`로 검색엔진 수집을 막습니다. 주소를 아는 사람은 사이트를 열 수 있습니다.

## 구성

| 경로 | 역할 |
| --- | --- |
| `index.html` | 홈. 왼쪽 사이드바와 최근 글·POC를 보여 줍니다. |
| `blog/` | 기술 블로그 목록과 글 |
| `poc/` | 팀원에게 공유하는 프로토타입 |
| `assignments/` | Mattermost `(과제) 신규 과제 검토` 채널을 과제별로 정리한 페이지 |
| `assets/` | 공통 스타일과 스크립트 |

## 노션에서 글 작성

블로그 글은 노션에서 작성하고, GitHub Actions가 약 10분마다 가져와 이 사이트에 반영합니다.

1. [Notion 통합](https://www.notion.so/my-integrations)에서 내부 통합을 만들고 토큰을 복사합니다.
2. 노션에 블로그용 페이지를 만들고, 그 아래 하위 페이지로 글을 작성합니다. 또는 데이터베이스를 만들어도 됩니다.
3. 해당 페이지/데이터베이스에서 `연결`로 방금 만든 통합 `penbell`을 추가합니다.
4. GitHub 저장소 `Settings → Secrets and variables → Actions`에 아래 값을 넣습니다.
   - `NOTION_TOKEN`: 통합 토큰
   - `NOTION_PAGE_ID`: 블로그 상위 페이지 ID
   - 데이터베이스를 쓰면 `NOTION_PAGE_ID` 대신 `NOTION_DATABASE_ID`
5. GitHub `Actions`에서 `Sync Notion`을 한 번 실행합니다.

데이터베이스를 쓸 때는 `상태`가 `게시`인 글만 옮깁니다. `카테고리`, `요약`, `날짜` 속성이 있으면 목록과 검색에 사용합니다. 페이지 ID는 노션 주소의 32자리 값입니다.

샘플 글을 숨기려면 `notion-sync.json`의 `includeSamples`를 `false`로 바꿉니다.

## 글 추가

노션 연동 전이나 급할 때는 기존처럼 HTML로도 추가할 수 있습니다.

1. `blog/posts/`에 HTML 파일을 만듭니다. 기존 글을 복사해 본문만 바꾸고, `<meta name="robots" content="noindex, nofollow, noarchive" />`는 유지합니다.
2. `data/static-catalog.json`에 제목, 카테고리, 키워드, 본문 요약, 경로를 추가합니다.
3. `node scripts/sync-notion.mjs`를 실행하거나 `assets/js/catalog.js`를 직접 갱신합니다.
4. `main`에 푸시하면 GitHub Pages가 자동 배포합니다.

## Mattermost 과제 논의 정리

`(과제) 신규 과제 검토` 채널 글은 Mattermost API v4로 가져옵니다. 기준 문서는 https://docs.mattermost.com/api 입니다.

- `GET /api/v4/channels/{channel_id}/posts`
- `GET /api/v4/posts/{post_id}/thread`
- `POST /api/v4/users/ids`
- `POST /api/v4/teams/{team_id}/channels/search`

GitHub Actions 시크릿 `MATTERMOST_TOKEN`에 봇 토큰을 넣으면 약 10분마다 `assignments/` 페이지를 갱신합니다.

## POC 추가

1. `poc/<이름>/index.html`을 만듭니다. 검색 차단을 위해 `noindex` 메타 태그를 넣습니다.
2. `poc/index.html`과 홈 카드에 항목을 추가합니다.
3. 관련 기술 글이 있으면 글에서 POC 페이지로 연결합니다.
4. 팀원에게 `https://moonjongkim.github.io/poc/<이름>/` 주소를 공유합니다.

## 로컬 확인

```powershell
python -m http.server 8080
```

브라우저에서 http://localhost:8080 을 엽니다.
