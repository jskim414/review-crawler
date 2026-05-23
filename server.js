const express = require("express");
const path = require("path");
const gplayModule = require("google-play-scraper");
const gplay = gplayModule.default || gplayModule;

const app = express();
const port = process.env.PORT || 3000;
const defaultScanLimit = 50000;
const hardScanLimit = 100000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function addYears(date, years) {
  const next = new Date(date);
  next.setFullYear(next.getFullYear() + years);
  return next;
}

function parseDate(value, fallback) {
  if (!value) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date: ${value}`);
  }
  return date;
}

function parseRatings(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return [1, 2, 3, 4, 5];
  }

  const ratings = [...new Set(value.map((rating) => Number(rating)))].sort();
  const invalid = ratings.find((rating) => !Number.isInteger(rating) || rating < 1 || rating > 5);
  if (invalid) {
    throw new Error("Ratings must be integers from 1 to 5.");
  }

  return ratings;
}

function parseLanguages(value, fallback) {
  const rawLanguages = Array.isArray(value) && value.length > 0 ? value : [fallback || "ko"];
  return [...new Set(rawLanguages.map((language) => String(language).trim()).filter(Boolean))];
}

function detectPlatform(rawUrl, explicitPlatform) {
  if (explicitPlatform && explicitPlatform !== "auto") return explicitPlatform;

  const host = new URL(rawUrl).hostname.toLowerCase();
  if (host.includes("play.google.com")) return "google-play";
  if (host.includes("apps.apple.com") || host.includes("itunes.apple.com")) return "app-store";

  throw new Error("Unsupported URL. Use a Google Play or App Store app URL.");
}

function parseGooglePlayAppId(rawUrl) {
  const url = new URL(rawUrl);
  const appId = url.searchParams.get("id");
  if (!appId) throw new Error("Could not find Google Play app id in URL.");
  return appId;
}

function parseAppStoreAppId(rawUrl) {
  const url = new URL(rawUrl);
  const pathMatch = url.pathname.match(/\/id(\d+)/);
  const queryId = url.searchParams.get("id");
  const appId = pathMatch?.[1] || queryId;
  if (!appId) throw new Error("Could not find App Store numeric app id in URL.");
  return appId;
}

function normalizeGooglePlayReview(review, appId) {
  return {
    platform: "Google Play",
    appId,
    language: "",
    reviewId: review.id || "",
    author: review.userName || "",
    rating: review.score || "",
    title: review.title || "",
    text: review.text || "",
    date: review.date ? new Date(review.date).toISOString() : "",
    version: review.version || "",
    helpfulCount: review.thumbsUp || 0,
    url: review.url || "",
    developerReply: review.replyText || "",
    developerReplyDate: review.replyDate ? new Date(review.replyDate).toISOString() : ""
  };
}

function label(value) {
  return value?.label ?? "";
}

function normalizeAppStoreReview(entry, appId) {
  return {
    platform: "App Store",
    appId,
    language: "",
    reviewId: label(entry.id),
    author: label(entry.author?.name),
    rating: Number(label(entry["im:rating"])) || "",
    title: label(entry.title),
    text: label(entry.content),
    date: label(entry.updated) ? new Date(label(entry.updated)).toISOString() : "",
    version: label(entry["im:version"]),
    helpfulCount: "",
    url: entry.link?.attributes?.href || "",
    developerReply: "",
    developerReplyDate: ""
  };
}

function detectReviewLanguage(text) {
  const value = String(text || "");
  if (/[가-힣]/.test(value)) return "ko";
  if (/[\u3040-\u30ff]/.test(value)) return "ja";
  if (/[\u3400-\u9fff]/.test(value)) return "zh";
  if (/[A-Za-z]/.test(value)) return "en";
  return "unknown";
}

function reviewIsInScope(review, fromDate, toDate, ratings, languages = null) {
  const reviewDate = new Date(review.date);
  const languageAllowed = !languages || languages.includes(review.language);
  return (
    !Number.isNaN(reviewDate.getTime()) &&
    reviewDate >= fromDate &&
    reviewDate <= toDate &&
    ratings.includes(Number(review.rating)) &&
    languageAllowed
  );
}

async function crawlGooglePlayLanguage({ appId, fromDate, toDate, ratings, scanLimit, country, lang }) {
  let token;
  const reviews = [];
  let scanned = 0;
  let reachedOlderThanRange = false;
  let sourceLimit = null;

  do {
    const response = await gplay.reviews({
      appId,
      country,
      lang,
      sort: gplay.sort.NEWEST,
      num: 200,
      paginate: true,
      nextPaginationToken: token
    });

    const batch = response.data || [];
    token = response.nextPaginationToken;
    if (batch.length === 0) break;

    for (const rawReview of batch) {
      scanned += 1;
      const review = normalizeGooglePlayReview(rawReview, appId);
      review.language = lang;
      const reviewDate = new Date(review.date);

      if (!Number.isNaN(reviewDate.getTime()) && reviewDate < fromDate) {
        reachedOlderThanRange = true;
      }

      if (reviewIsInScope(review, fromDate, toDate, ratings)) {
        reviews.push(review);
      }

      if (scanned >= scanLimit) {
        sourceLimit = `Stopped after scanning ${scanLimit.toLocaleString()} reviews. Increase the scan limit to search deeper.`;
        break;
      }
    }
  } while (token && scanned < scanLimit && !reachedOlderThanRange);

  return { reviews, scanned, sourceLimit };
}

async function crawlGooglePlay({ appId, fromDate, toDate, ratings, scanLimit, country, languages }) {
  const reviewMap = new Map();
  let scanned = 0;
  const sourceLimits = [];

  for (const lang of languages) {
    const result = await crawlGooglePlayLanguage({
      appId,
      fromDate,
      toDate,
      ratings,
      scanLimit,
      country,
      lang
    });

    scanned += result.scanned;
    for (const review of result.reviews) {
      reviewMap.set(review.reviewId || `${review.language}:${review.author}:${review.date}:${review.text}`, review);
    }
    if (result.sourceLimit) {
      sourceLimits.push(`${lang}: ${result.sourceLimit}`);
    }
  }

  const reviews = [...reviewMap.values()].sort((a, b) => new Date(b.date) - new Date(a.date));
  return {
    reviews,
    scanned,
    sourceLimit: sourceLimits.length > 0 ? sourceLimits.join(" ") : null
  };
}

async function crawlAppStore({ appId, fromDate, toDate, ratings, scanLimit, country, languages }) {
  const reviews = [];
  let scanned = 0;
  let reachedOlderThanRange = false;
  let sourceLimit = null;

  for (let page = 1; page <= 10 && scanned < scanLimit && !reachedOlderThanRange; page += 1) {
    const feedUrl = `https://itunes.apple.com/${country}/rss/customerreviews/page=${page}/id=${appId}/sortBy=mostRecent/json`;
    const response = await fetch(feedUrl, {
      headers: {
        "Accept": "application/json",
        "User-Agent": "review-crawler/1.0"
      }
    });

    if (response.status === 404 && page > 1) break;
    if (!response.ok) {
      throw new Error(`Apple reviews feed returned ${response.status}. Check the App Store URL and country.`);
    }

    const payload = await response.json();
    const entries = payload.feed?.entry || [];
    const batch = Array.isArray(entries) ? entries.filter((entry) => entry["im:rating"]) : [];

    if (batch.length === 0) break;

    for (const rawReview of batch) {
      scanned += 1;
      const review = normalizeAppStoreReview(rawReview, appId);
      review.language = detectReviewLanguage(`${review.title} ${review.text}`);
      const reviewDate = new Date(review.date);

      if (!Number.isNaN(reviewDate.getTime()) && reviewDate < fromDate) {
        reachedOlderThanRange = true;
      }

      if (reviewIsInScope(review, fromDate, toDate, ratings, languages)) {
        reviews.push(review);
      }

      if (scanned >= scanLimit) {
        sourceLimit = `Stopped after scanning ${scanLimit.toLocaleString()} reviews. Increase the scan limit to search deeper.`;
        break;
      }
    }

    if (page === 10 && !sourceLimit) {
      sourceLimit = "Apple review RSS exposes a limited number of recent review pages. Language filtering is applied after fetching visible feed reviews.";
    }
  }

  return { reviews, scanned, sourceLimit };
}

app.post("/api/reviews", async (req, res) => {
  try {
    const {
      url,
      platform: explicitPlatform,
      from,
      to,
      scanLimit: requestedScanLimit,
      maxReviews: legacyMaxReviews,
      country = "kr",
      lang = "ko",
      languages: requestedLanguages
    } = req.body;
    if (!url) throw new Error("App URL is required.");

    const toDate = parseDate(to, new Date());
    toDate.setHours(23, 59, 59, 999);
    const fromDate = parseDate(from, addYears(toDate, -1));
    fromDate.setHours(0, 0, 0, 0);

    if (fromDate > toDate) {
      throw new Error("Start date must be earlier than end date.");
    }

    const ratings = parseRatings(req.body.ratings);
    const languages = parseLanguages(requestedLanguages, lang);
    const scanLimit = Math.min(
      Math.max(Number(requestedScanLimit || legacyMaxReviews) || defaultScanLimit, 1),
      hardScanLimit
    );
    const platform = detectPlatform(url, explicitPlatform);

    const result =
      platform === "google-play"
        ? await crawlGooglePlay({
            appId: parseGooglePlayAppId(url),
            fromDate,
            toDate,
            ratings,
            scanLimit,
            country,
            languages
          })
        : await crawlAppStore({
            appId: parseAppStoreAppId(url),
            fromDate,
            toDate,
            ratings,
            scanLimit,
            country,
            languages
          });

    res.json({
      ...result,
      filters: {
        platform,
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        ratings,
        scanLimit,
        country,
        languages
      }
    });
  } catch (error) {
    res.status(400).json({ error: error.message || "Failed to crawl reviews." });
  }
});

app.listen(port, () => {
  console.log(`Review crawler running at http://localhost:${port}`);
});
