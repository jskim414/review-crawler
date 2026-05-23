const form = document.querySelector("#crawlerForm");
const statusText = document.querySelector("#statusText");
const summaryText = document.querySelector("#summaryText");
const reviewsBody = document.querySelector("#reviewsBody");
const downloadButton = document.querySelector("#downloadButton");
const crawlButton = document.querySelector("#crawlButton");
const urlInput = document.querySelector("#url");
const platformInput = document.querySelector("#platform");
const countryInput = document.querySelector("#country");
const scanLimitInput = document.querySelector("#scanLimit");
const fromInput = document.querySelector("#from");
const toInput = document.querySelector("#to");

let currentReviews = [];

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function setDefaultDates() {
  const today = new Date();
  const lastYear = new Date(today);
  lastYear.setFullYear(today.getFullYear() - 1);
  toInput.value = toDateInputValue(today);
  fromInput.value = toDateInputValue(lastYear);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ko-KR");
}

function renderReviews(reviews) {
  if (reviews.length === 0) {
    reviewsBody.innerHTML = '<tr><td colspan="8" class="empty">No reviews matched the current filters.</td></tr>';
    return;
  }

  reviewsBody.innerHTML = reviews
    .map(
      (review) => `
        <tr>
          <td>${escapeHtml(review.platform)}</td>
          <td>${escapeHtml(review.language)}</td>
          <td>${escapeHtml(formatDate(review.date))}</td>
          <td>${escapeHtml(review.rating)}</td>
          <td>${escapeHtml(review.title)}</td>
          <td class="reviewText">${escapeHtml(review.text)}</td>
          <td>${escapeHtml(review.version)}</td>
          <td>${escapeHtml(review.author)}</td>
        </tr>
      `
    )
    .join("");
}

function getSelectedRatings() {
  return [...form.querySelectorAll('input[name="rating"]:checked')].map((input) => Number(input.value));
}

function getSelectedLanguages() {
  return [...form.querySelectorAll('input[name="language"]:checked')].map((input) => input.value);
}

function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function buildCsv(reviews) {
  const columns = [
    "platform",
    "appId",
    "language",
    "reviewId",
    "author",
    "rating",
    "title",
    "text",
    "date",
    "version",
    "helpfulCount",
    "url",
    "developerReply",
    "developerReplyDate"
  ];

  const rows = reviews.map((review) => columns.map((column) => csvEscape(review[column])).join(","));
  return `\ufeff${columns.join(",")}\r\n${rows.join("\r\n")}`;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const ratings = getSelectedRatings();
  const languages = getSelectedLanguages();
  if (ratings.length === 0) {
    statusText.textContent = "Select at least one rating.";
    return;
  }
  if (languages.length === 0) {
    statusText.textContent = "Select at least one language.";
    return;
  }

  crawlButton.disabled = true;
  downloadButton.disabled = true;
  statusText.textContent = "Collecting";
  summaryText.textContent = "Scanning";
  currentReviews = [];
  renderReviews(currentReviews);

  const payload = {
    url: urlInput.value.trim(),
    platform: platformInput.value,
    country: countryInput.value.trim().toLowerCase() || "kr",
    from: fromInput.value,
    to: toInput.value,
    scanLimit: Number(scanLimitInput.value),
    ratings,
    languages
  };

  try {
    const response = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Failed to collect reviews.");
    }

    currentReviews = data.reviews || [];
    renderReviews(currentReviews);
    statusText.textContent = data.sourceLimit ? `Done with limit: ${data.sourceLimit}` : "Done";
    summaryText.textContent = `${currentReviews.length.toLocaleString()} matched / ${Number(data.scanned || 0).toLocaleString()} scanned`;
    downloadButton.disabled = currentReviews.length === 0;
  } catch (error) {
    statusText.textContent = error.message;
    summaryText.textContent = "0 reviews";
  } finally {
    crawlButton.disabled = false;
  }
});

downloadButton.addEventListener("click", () => {
  const blob = new Blob([buildCsv(currentReviews)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `reviews-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
});

setDefaultDates();
