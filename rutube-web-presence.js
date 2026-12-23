registerParser({
  id: "vicdavis_rutube.ru_Lio",
  domain: "rutube.ru",
  authors: ["Vic Davis"],
  authorsLinks: ["https://github.com/VicDavis"],
  title: "RUTUBE",
  version: "1.0.0",
  description: "",
  lastUpdated: "1798063563961",
  mode: "watch",
  watchAutoDetect: "disable",
  category: ["video"],
  urlPatterns: [/.*/],
  fn: async function () {
    let title = "";
    let artist = "";
    let image = "";
    let source = "";
    let link = "";
    let timePassed = null;
    let duration = null;
    let buttons = [{ link: "", text: "" }, { link: "", text: "", }];
    let isPlaying = false;

    (function () {
      const PAUSE_HOLD_MS = 1200000; // 20 минут (без показа на экране)
      const STRIP_REGEX = /\s*(?:\(.*$|\x5b.*$|\x7b.*$|(?:-|–|—|\|)\s*(?:смотреть|онлайн|rutube|бесплатно).*$)/i;

      const st = (window.__rutubeWpState = window.__rutubeWpState || {
        lastId: "",
        pausedAt: null,
        lastTime: null,
        lastMoveAt: Date.now(),
        lastNativePaused: false,
        thumbs: {},
        fetching: {},
        titles: {},
      });

      function capitalizeFirst(str) {
        const s = String(str || "").trim();
        if (!s) return "";
        return s.charAt(0).toUpperCase() + s.slice(1);
      }

      function cleanMeta(raw) {
        const normalized = String(raw || "").replace(/\s+/g, " ").trim();
        const parenMatch = normalized.match(/\(([^()]{1,48})\)/);
        const parenInfo = parenMatch ? capitalizeFirst(parenMatch[1]) : "";
        const cleaned = normalized
          .replace(STRIP_REGEX, "")
          .replace(/[\s\-–—|:]+$/, "")
          .trim();
        return {
          cleanTitle: cleaned || normalized,
          parenInfo: parenInfo,
        };
      }

      function getAllVideos() {
        const found = [];
        const seen = new Set();
        const push = (el) => {
          if (el && el.tagName === "VIDEO" && !seen.has(el)) {
            seen.add(el);
            found.push(el);
          }
        };
        document.querySelectorAll("video").forEach(push);
        const walkShadow = (root) => {
          if (!root || !root.querySelectorAll) return;
          root.querySelectorAll("*").forEach((el) => {
            if (el.shadowRoot) {
              el.shadowRoot.querySelectorAll("video").forEach(push);
              walkShadow(el.shadowRoot);
            }
          });
        };
        walkShadow(document);
        return found;
      }

      function pickMainVideo() {
        const videos = getAllVideos();
        if (!videos.length) return null;
        if (videos.length === 1) return videos[0];

        let best = null;
        let bestScore = -1;
        for (const v of videos) {
          const rect = v.getBoundingClientRect();
          const area = Math.max(0, rect.width) * Math.max(0, rect.height);
          const hasDuration = Number.isFinite(v.duration) && v.duration > 0;
          const visible = rect.width >= 100 && rect.height >= 100;
          const score =
            (visible ? 1e9 : 0) +
            (hasDuration ? 1e8 : 0) +
            (v.currentSrc ? 1e7 : 0) +
            Math.min(area, 1e7);
          if (score > bestScore) {
            bestScore = score;
            best = v;
          }
        }
        return best;
      }

      const idMatch = location.pathname.match(/^\/video\/([0-9a-fA-F]{32})\/?$/);
      const video = pickMainVideo();
      if (!idMatch || !video) {
        st.pausedAt = null;
        st.lastTime = null;
        st.lastNativePaused = false;
        isPlaying = false;
        if (typeof clearActivity === "function") clearActivity();
        return;
      }

      const videoId = idMatch[1].toLowerCase();
      if (st.lastId !== videoId) {
        st.lastId = videoId;
        st.pausedAt = null;
        st.lastTime = null;
        st.lastMoveAt = Date.now();
        st.lastNativePaused = false;
      }

      // Подгружаем свежий постер и название через same-origin API RUTUBE
      if (!st.thumbs[videoId] && !st.fetching[videoId]) {
        st.fetching[videoId] = true;
        fetch("https://rutube.ru/api/video/" + videoId + "/")
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            if (data.thumbnail_url) st.thumbs[videoId] = data.thumbnail_url;
            if (data.title) st.titles[videoId] = data.title;
          })
          .catch(() => {})
          .finally(() => {
            st.fetching[videoId] = false;
          });
      }

      const rawTitle = st.titles[videoId] || document.title || "";
      const { cleanTitle, parenInfo } = cleanMeta(rawTitle);
      const ogMeta = document.querySelector('meta[property="og:image"]');
      const ogImage = ogMeta && ogMeta.content ? ogMeta.content : "";

      const canonicalUrl = "https://rutube.ru/video/" + videoId + "/";
      const now = Date.now();
      const curTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const nativePaused = Boolean(video.paused || video.ended);

      if (st.lastNativePaused && !nativePaused) {
        st.lastMoveAt = now;
      }
      st.lastNativePaused = nativePaused;

      if (st.lastTime === null || Math.abs(curTime - st.lastTime) > 0.15) {
        st.lastTime = curTime;
        st.lastMoveAt = now;
      }

      const stalledWhileReady =
        !video.seeking && video.readyState >= 3 && now - st.lastMoveAt > 6000;
      const paused = nativePaused || stalledWhileReady;

      source = "RUTUBE";
      link = canonicalUrl;
      image = st.thumbs[videoId] || ogImage || "";
      buttons = [];

      if (!paused) {
        st.pausedAt = null;
        isPlaying = true;
        title = cleanTitle;
        artist = parenInfo || "Фильм";
        timePassed = Number.isFinite(video.currentTime) ? Math.floor(video.currentTime) : null;
        duration = Number.isFinite(video.duration) && video.duration > 0 ? Math.floor(video.duration) : null;
      } else {
        if (st.pausedAt === null) st.pausedAt = Date.now();
        const remainingMs = PAUSE_HOLD_MS - (Date.now() - st.pausedAt);

        if (remainingMs > 0) {
          isPlaying = true;
          title = cleanTitle;
          artist = "На паузе";
          timePassed = null;
          duration = null;
        } else {
          isPlaying = false;
          timePassed = null;
          duration = null;
          if (typeof clearActivity === "function") clearActivity();
          return;
        }
      }
    })();
  },
});