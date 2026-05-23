# Review Crawler

Google Play 또는 App Store 앱 URL을 입력해 사용자 리뷰와 평점을 수집하고 CSV로 내보내는 개인용 웹앱입니다.

## 실행

```bash
npm install
npm start
```

브라우저에서 `http://localhost:3000`을 엽니다.

## 기능

- Google Play 앱 URL 자동 감지
- App Store 앱 URL 자동 감지
- 기본 기간: 최근 1년
- 시작일, 종료일 직접 수정
- 별점 1-5점 필터
- 최대 스캔 리뷰 수 설정
- Google Play 언어/국가 설정
- CSV 다운로드

## 참고

- 별도 유료 API 키가 필요 없습니다.
- Google Play는 `google-play-scraper`를 사용합니다. 기본값은 `Language=ko`, `Country=kr`입니다.
- App Store는 Apple의 공개 customer reviews RSS JSON 피드를 사용합니다.
- Apple RSS는 최근 리뷰 페이지 수가 제한되어 있어 오래된 리뷰는 모두 가져오지 못할 수 있습니다.
- 설정한 스캔 한도에 도달하면 기간 내 리뷰가 더 남아 있을 수 있습니다. 이 경우 화면에 제한 메시지가 표시됩니다.
- 스토어 페이지 구조나 공개 피드 정책이 바뀌면 수집이 실패할 수 있습니다.
